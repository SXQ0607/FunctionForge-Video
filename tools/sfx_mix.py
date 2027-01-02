# -*- coding: utf-8 -*-
"""sfx_mix.py — FF 多轨混音 / 音效 / 配音对齐模块（WB 2027-01-02 新建）。

解决三件旧账：
  1. `manifest.shots[].sfx` 字段一直存在但全仓 0 条、engine 无消费者 → 没有音效层。
  2. 旧的 `make_audio.py` 只有「一条 lavfi 底噪 + 人声」两路硬混，没有侧链闪避（人一说话
     底噪/音效不降）、没有响度达标（loudnorm）、没有逐句落点检查。
  3. 配音对齐（narration.json 的每句 start 相对 manifest.timeline.cues[].at 的漂移）
     从来没被量化过。

本模块做的事（纯标准库 + 本机 ffmpeg，零外部采样零版权）：
  - 读 `film.manifest.json`（shots[].dur 按序累计成镜头时间轴；timeline.cues 作参考）
  - 读 `assets/narration.json`（tts_voiceover.py 产出：lines[].start/end/words）
  - 读 `shots[].sfx`（字符串 "name@0.4" 或对象 {"name","at","gain","abs"}）与
    可选 `audio.sfx`（整片绝对秒）。SFX 由 ffmpeg lavfi 程序化合成（见 SFX_LIB）。
  - 多轨混音：voice + bed(低频底)+ sfx bus；**sidechaincompress 侧链闪避**（人声一起
    底噪/音效自动压低）；loudnorm 两遍到 `--target-i`（默认 -16 LUFS / TP -1.5）
  - 写 `audio/mix_report.json`：声音对齐（每句 lag / overrun）、SFX 落点、响度前后、告警
  - `--video <mp4>` 时把 final.wav mux 回去（视频流 copy，AAC 160k）；`--out-video` 可另存
  - 失败一律非零退出、绝不留半截假装成功的产物。

CLI（ss 是标准接口，stages/豆包直接调）：
  python tools/sfx_mix.py --root codefilm/labor_shot_lab --video path/to/film.mp4
  python tools/sfx_mix.py --manifest codefilm/labor_shot_lab/film.manifest.json --dry-run
  python tools/sfx_mix.py --selftest
"""
from __future__ import annotations

import argparse
import glob
import json
import math
import os
import re
import shutil
import subprocess
import sys

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        try:
            _s.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)

SR = 48000
DEFAULT_TARGET_I = -16.0
DEFAULT_TARGET_TP = -1.5
DEFAULT_TARGET_LRA = 11.0
DEFAULT_SFX_GAIN = 0.55
LAG_WARN_SEC = 0.50
OVERRUN_WARN_SEC = 0.20
VOICE_VOLUME = 1.15
BED_VOLUME = 0.42

# ---------------------------------------------------------------------------
# 程序化 SFX 库（ffmpeg lavfi 表达式；零采样、零版权；名字即 manifest 里写的）
#   input:  给 `ffmpeg -f lavfi -i <input>` 的完整源参数
#   filter: 接在源后面的标准滤镜链（可空）
# ---------------------------------------------------------------------------
SFX_LIB = {
    "whoosh_soft": {
        "desc": "柔和掠过声（转场/推拉镜头）",
        "input": "anoisesrc=color=pink:duration=0.9:sample_rate=48000:amplitude=0.55",
        "filter": "highpass=f=250,lowpass=f=2600,afade=t=in:st=0:d=0.32,afade=t=out:st=0.34:d=0.56",
    },
    "ceramic_tap": {
        "desc": "瓷器轻叩一声（短促清脆）",
        "input": "aevalsrc=0.9*sin(2*PI*2350*t)*exp(-t*38)+0.35*sin(2*PI*3300*t)*exp(-t*55):s=48000:d=0.22",
        "filter": "volume=0.9",
    },
    "ceramic_ring": {
        "desc": "瓷器余韵（杯盏轻振 1.4s）",
        "input": ("aevalsrc=0.7*sin(2*PI*1560*t)*exp(-t*7)+0.4*sin(2*PI*2340*t)*exp(-t*9)"
                  "+0.2*sin(2*PI*3900*t)*exp(-t*13):s=48000:d=1.4"),
        "filter": "volume=0.8",
    },
    "ink_crackle": {
        "desc": "哥窑开片细响（周期性爆点）",
        "input": "aevalsrc='(0.55*sin(2*PI*3300*t)+0.35*sin(2*PI*5100*t))*exp(-mod(t,0.11)*55)':s=48000:d=0.55",
        "filter": "volume=0.7",
    },
    "bronze_bell": {
        "desc": "青铜钟一声（泛音列衰减 1.8s）",
        "input": ("aevalsrc=0.5*sin(2*PI*196*t)*exp(-t*3)+0.3*sin(2*PI*392*t)*exp(-t*4.4)"
                  "+0.2*sin(2*PI*587*t)*exp(-t*6)+0.12*sin(2*PI*784*t)*exp(-t*8):s=48000:d=1.8"),
        "filter": "volume=0.85",
    },
    "low_thump": {
        "desc": "低频落点/重物落地",
        "input": "aevalsrc=0.9*sin(2*PI*(90-50*t)*t)*exp(-t*14):s=48000:d=0.5",
        "filter": "volume=0.9",
    },
    "brush": {
        "desc": "轻扫（纸/布/刷）",
        "input": "anoisesrc=color=pink:duration=0.3:sample_rate=48000:amplitude=0.35",
        "filter": "highpass=f=900,lowpass=f=4200,afade=t=in:st=0:d=0.05,afade=t=out:st=0.08:d=0.22",
    },
    "reverse_swell": {
        "desc": "反向渐强（揭晓前吸气）",
        "input": "anoisesrc=color=pink:duration=1.1:sample_rate=48000:amplitude=0.4",
        "filter": "highpass=f=300,lowpass=f=2600,afade=t=in:st=0:d=1.02,afade=t=out:st=1.02:d=0.08",
    },
}
SFX_NAMES = tuple(SFX_LIB.keys())

_BED_TONE_EXPR = (
    "aevalsrc='0.06*sin(2*PI*55*t)*(1+0.35*sin(2*PI*0.10*t))"
    "+0.04*sin(2*PI*82.41*t)*(1+0.3*sin(2*PI*0.15*t))"
    "+0.02*sin(2*PI*220*t)+0.012*sin(2*PI*329.63*t)':s=48000:d={dur:.3f}"
)
_BED_NOISE_SRC = "anoisesrc=color=brown:duration={dur:.3f}:sample_rate=48000:amplitude=0.6"
_AU_FMT = "aformat=sample_fmts=fltp:sample_rates=%d:channel_layouts=stereo" % SR


# ---------------------------------------------------------------------------
# 基础工具
# ---------------------------------------------------------------------------
def find_ffmpeg() -> str:
    """本机 ffmpeg：env FFMPEG_BIN → PATH → imageio_ffmpeg wheel。"""
    env = os.environ.get("FFMPEG_BIN", "").strip()
    if env and os.path.isfile(env):
        return env
    found = shutil.which("ffmpeg")
    if found:
        return found
    pats = [
        os.path.join(os.environ.get("APPDATA", ""), "Python", "Python*", "site-packages",
                     "imageio_ffmpeg", "binaries", "ffmpeg*.exe"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "Python", "Python*", "site-packages",
                     "imageio_ffmpeg", "binaries", "ffmpeg*.exe"),
        os.path.join(os.environ.get("APPDATA", ""), "Python", "Python*", "site-packages",
                     "imageio_ffmpeg", "binaries", "ffmpeg-win-x86_64-*.exe"),
    ]
    for pat in pats:
        hits = glob.glob(pat)
        if hits:
            return hits[0]
    raise SystemExit("ffmpeg not found (set FFMPEG_BIN or install imageio-ffmpeg)")


def _r(x, n=3):
    try:
        return round(float(x), n)
    except Exception:
        return 0.0


def load_manifest(path_or_dir: str) -> dict:
    p = os.path.abspath(path_or_dir)
    if os.path.isdir(p):
        p = os.path.join(p, "film.manifest.json")
    with open(p, "r", encoding="utf-8") as fh:
        return json.load(fh)


def film_dir_of(manifest_path_or_dir: str) -> str:
    p = os.path.abspath(manifest_path_or_dir)
    return p if os.path.isdir(p) else os.path.dirname(p)


# ---------------------------------------------------------------------------
# 时间轴 / 计划
# ---------------------------------------------------------------------------
def shot_timeline(manifest: dict) -> list[dict]:
    """镜头时间轴：优先 shots[].dur 顺序累计；旧片用 {start,end}（无 dur）时按 start/end 兼容。

    兼容规则（WB 2027-01-02 按豆包实测 qinghua_detail_film 反馈补）：
      - 有 dur（>0）→ 按顺序从上一镜结束处累计（现有片约定）
      - 无 dur 但有 start/end → start 为绝对起点，dur = end - start
      - 只有 start 无 end → start 为绝对起点，dur=0
    """
    out, t = [], 0.0
    for i, s in enumerate(manifest.get("shots") or []):
        raw_dur = s.get("dur")
        start_raw = s.get("start")
        end_raw = s.get("end")
        if raw_dur not in (None, "") and float(raw_dur) > 0:
            start, dur = t, float(raw_dur)
        elif start_raw is not None and end_raw is not None:
            start = float(start_raw)
            dur = max(0.0, float(end_raw) - start)
        elif start_raw is not None:
            start, dur = float(start_raw), 0.0
        else:
            start, dur = t, 0.0
        out.append({"index": i, "id": s.get("id") or ("s%d" % (i + 1)), "name": s.get("name") or "",
                    "start": round(start, 3), "dur": round(dur, 3), "end": round(start + dur, 3)})
        t = max(t, start + dur)
    return out


def sfx_duration(name: str) -> float:
    lib = SFX_LIB.get(name)
    if not lib:
        return 0.0
    src = lib["input"]
    m = re.search(r"(?:duration=|:d=)([0-9.]+)", src)
    return float(m.group(1)) if m else 0.0


def _wav_duration(path: str) -> float:
    """Stdlib WAV duration (no ffmpeg needed)."""
    try:
        import wave
        with wave.open(path, "rb") as w:
            fr = w.getframerate() or 0
            if fr:
                return round(w.getnframes() / float(fr), 3)
    except Exception:
        pass
    return 0.0


def _load_sfx_bank() -> tuple[dict, list[str]]:
    """Optional high-fidelity SFX bank: env FF_SFX_BANK -> json {name: wav_abs_path}.

    Only existing wav files are accepted; missing entries fall back to the built-in
    lavfi synth, with a warning naming the missing key. When the env var is unset
    the behaviour is identical to the built-in synth.
    """
    warnings: list[str] = []
    bank: dict = {}
    path = (os.environ.get("FF_SFX_BANK") or "").strip()
    if not path:
        return bank, warnings
    if not os.path.isfile(path):
        warnings.append("sfx_bank_missing_map:%s" % os.path.basename(path))
        return bank, warnings
    try:
        with open(path, "r", encoding="utf-8") as fh:
            raw = json.load(fh)
    except Exception as e:
        warnings.append("sfx_bank_bad_json:%s" % type(e).__name__)
        return bank, warnings
    if not isinstance(raw, dict):
        warnings.append("sfx_bank_not_object")
        return bank, warnings
    for k, v in raw.items():
        name = str(k).strip().lower()
        if not name:
            continue
        if isinstance(v, str) and v.strip():
            raw_list = [v.strip()]
        elif isinstance(v, list):
            raw_list = [str(x).strip() for x in v if isinstance(x, str) and str(x).strip()]
        else:
            continue
        valid = [p for p in raw_list if os.path.isfile(p)]
        if not valid:
            warnings.append("sfx_bank_missing_file:%s" % name)
            continue
        if len(valid) == 1:
            bank[name] = {"wav": valid[0], "dur": _wav_duration(valid[0])}
        else:
            # variant list: keep order as authored, rotate per occurrence in build_plan
            bank[name] = {"wav": valid[0], "dur": _wav_duration(valid[0]),
                          "wavs": valid, "durs": [_wav_duration(p) for p in valid]}
    return bank, warnings


def parse_sfx_entry(raw, shot: dict | None, duration: float) -> dict:
    """把一条 sfx 声明解析成绝对落点事件（不判名字是否存在，由 caller 标 ok）。"""
    shot = shot or {"id": "", "name": "", "start": 0.0}
    if isinstance(raw, str):
        text = raw.strip()
        at_rel, abs_flag = 0.0, False
        if "@" in text:
            name, _, off = text.partition("@")
            name = name.strip()
            try:
                at_rel = float(off.strip())
            except ValueError:
                at_rel = 0.0
        else:
            name = text
        gain = DEFAULT_SFX_GAIN
    elif isinstance(raw, dict):
        name = str(raw.get("name") or raw.get("sfx") or raw.get("id") or "").strip()
        at_rel = float(raw.get("at", raw.get("t", 0.0)) or 0.0)
        gain = float(raw.get("gain", DEFAULT_SFX_GAIN) or DEFAULT_SFX_GAIN)
        abs_flag = bool(raw.get("abs", False))
    else:
        name, gain, abs_flag, at_rel = str(raw), DEFAULT_SFX_GAIN, False, 0.0
    name = name.strip().lower()
    at_abs = (at_rel if abs_flag else float(shot.get("start", 0.0)) + at_rel)
    return {
        "name": name,
        "shot": shot.get("id", ""),
        "shot_name": shot.get("name", ""),
        "at": round(at_abs, 3),
        "gain": round(gain, 3),
        "dur": sfx_duration(name),
        "ok": name in SFX_LIB,
        "unknown": name if name not in SFX_LIB else "",
        "out_of_range": (at_abs < 0.0 or (duration and at_abs > duration)),
    }


def collect_sfx_events(manifest: dict, timeline: list[dict], duration: float) -> list[dict]:
    events, warnings = [], []
    by_id = {s["id"]: s for s in timeline}
    for i, raw_shot in enumerate(manifest.get("shots") or []):
        tinfo = timeline[i] if i < len(timeline) else {"id": "", "name": "", "start": 0.0}
        for raw in (raw_shot.get("sfx") or []):
            ev = parse_sfx_entry(raw, tinfo, duration)
            if not ev["ok"]:
                warnings.append("unknown_sfx:%s (shot %s)" % (ev["name"], tinfo.get("id", "")))
                continue
            if ev["out_of_range"]:
                warnings.append("sfx_out_of_range:%s@%.2fs" % (ev["name"], ev["at"]))
            events.append(ev)
    # 可选整片级绝对落点：audio.sfx
    audio = manifest.get("audio") or {}
    for raw in (audio.get("sfx") or []):
        ev = parse_sfx_entry(raw, None, duration)
        if not ev["ok"]:
            warnings.append("unknown_sfx:%s (audio.sfx)" % ev["name"])
            continue
        if ev["out_of_range"]:
            warnings.append("sfx_out_of_range:%s@%.2fs" % (ev["name"], ev["at"]))
        events.append(ev)
    events.sort(key=lambda e: (e["at"], e["name"]))
    return events, warnings


def alignment_report(manifest: dict, narration: dict | None) -> dict:
    """逐句：narration lines[].start vs timeline.cues[].at 的 lag / overrun。"""
    cues = ((manifest.get("timeline") or {}).get("cues")) or []
    lines = (narration or {}).get("lines") or []
    items, warnings = [], []
    for i, ln in enumerate(lines):
        cue = cues[i] if i < len(cues) else {}
        start = float(ln.get("start") or 0.0)
        end = float(ln.get("end") or 0.0)
        cue_at = float(cue.get("at", start))
        cue_until = float(cue.get("until", end))
        lag = round(start - cue_at, 3)
        overrun = round(end - cue_until, 3)
        if lag > LAG_WARN_SEC:
            warnings.append("voice_lag:%.2fs cue#%d %s" % (lag, i, (ln.get("text") or "")[:16]))
        if overrun > OVERRUN_WARN_SEC:
            warnings.append("voice_overrun:%.2fs cue#%d" % (overrun, i))
        items.append({"index": i, "text": (ln.get("text") or "")[:40], "cue_at": round(cue_at, 3),
                      "line_start": round(start, 3), "line_end": round(end, 3),
                      "lag": lag, "overrun": overrun})
    return {"items": items, "count": len(items),
            "max_lag": max([it["lag"] for it in items], default=0.0),
            "max_overrun": max([it["overrun"] for it in items], default=0.0),
            "warnings": warnings}


def build_plan(manifest: dict, film_dir: str) -> dict:
    """只读规划：不跑 ffmpeg。返回 plan dict（含 warnings）。"""
    duration = float(manifest.get("duration") or 0.0)
    timeline = shot_timeline(manifest)
    sum_dur = sum(s["dur"] for s in timeline)
    warnings = []
    if duration <= 0:
        duration = sum_dur
        warnings.append("manifest duration missing; using shots sum %.2f" % sum_dur)
    if sum_dur and abs(sum_dur - duration) > 0.05:
        warnings.append("shots_dur_sum %.2f != manifest.duration %.2f" % (sum_dur, duration))
    events, sfx_warns = collect_sfx_events(manifest, timeline, duration)
    warnings += sfx_warns
    bank, bank_warns = _load_sfx_bank()
    warnings += bank_warns
    # Nano FOLEY rule: never repeat the identical PCM for the same event kind in one film.
    # events are already sorted by (at, name); rotate list-valued bank entries per key occurrence:
    # occurrence k (0-based) of key X gets valid_list[k % len(valid_list)]. Deterministic on rerun.
    _bank_occ: dict = {}
    for ev in events:
        entry = bank.get(ev["name"])
        if entry:
            wavs = entry.get("wavs") or [entry["wav"]]
            k = _bank_occ.get(ev["name"], 0)
            _bank_occ[ev["name"]] = k + 1
            idx = k % len(wavs)
            wav = wavs[idx]
            ev["bank_wav"] = wav
            ev["bank_variant"] = idx
            dur = entry["dur"] if len(wavs) == 1 else _wav_duration(wav)
            if dur > 0:
                ev["dur"] = round(dur, 3)
    if events:
        last = events[0]
        for ev in events[1:]:
            if ev["at"] < last["at"] + 0.05 and ev["name"] == last["name"]:
                warnings.append("sfx_overlap:%s@%.2fs" % (ev["name"], ev["at"]))
            last = ev

    narration_path = os.path.join(film_dir, "assets", "narration.json")
    narration = None
    if os.path.isfile(narration_path):
        try:
            with open(narration_path, "r", encoding="utf-8") as fh:
                narration = json.load(fh)
        except Exception as e:
            warnings.append("narration_json_bad:%s" % type(e).__name__)
    align = alignment_report(manifest, narration)
    warnings += align["warnings"]

    voice_wav = os.path.join(film_dir, "audio", "narration.wav")
    has_voice = os.path.isfile(voice_wav)
    if not has_voice:
        warnings.append("no_narration_wav (voice track will be silent)")

    return {
        "manifest": manifest,
        "film_dir": film_dir,
        "duration": round(duration, 3),
        "timeline": timeline,
        "sfx": events,
        "alignment": align,
        "has_voice_wav": has_voice,
        "voice_wav": voice_wav,
        "sfx_bank": (os.environ.get("FF_SFX_BANK") or "").strip(),
        "narration_json": narration_path if narration is not None else "",
        "warnings": warnings,
    }


# ---------------------------------------------------------------------------
# 混音图（关键逻辑，纯函数方便 selftest）
# ---------------------------------------------------------------------------
def build_mix_args(plan: dict, ffmpeg: str, target_i: float, target_tp: float,
                   target_lra: float) -> tuple[list[str], str]:
    """返回 (ffmpeg 输入参数, filter_complex 字符串)。输入顺序固定：
      0 voice(wav or anullsrc) | 1 bed_tone | 2 bed_noise | 3.. sfx
    输出标签 [mix]。"""
    dur = float(plan["duration"])
    events = plan["sfx"]
    inputs = []
    if plan["has_voice_wav"]:
        inputs += ["-i", plan["voice_wav"]]
    else:
        inputs += ["-f", "lavfi", "-i", "anullsrc=r=%d:cl=mono:d=%.3f" % (SR, dur)]
    inputs += ["-f", "lavfi", "-i", _BED_TONE_EXPR.format(dur=dur)]
    inputs += ["-f", "lavfi", "-i", _BED_NOISE_SRC.format(dur=dur)]
    for ev in events:
        if ev.get("bank_wav") and os.path.isfile(ev["bank_wav"]):
            inputs += ["-i", ev["bank_wav"]]
        else:
            inputs += ["-f", "lavfi", "-i", SFX_LIB[ev["name"]]["input"]]

    parts = []
    fade_out = max(0.0, dur - 1.5)
    parts.append("[0:a]%s,highpass=f=90,lowpass=f=9500,volume=%.3f,apad=whole_dur=%.3f,"
                 "atrim=0:%.3f,asplit=3[vo0][vo1][vo2]"
                 % (_AU_FMT, VOICE_VOLUME, dur, dur))
    parts.append("[1:a]%s,volume=1.0[bt]" % _AU_FMT)
    parts.append("[2:a]%s,volume=1.0,lowpass=f=620,highpass=f=70,afade=t=in:st=0:d=2.5,afade=t=out:st=%.2f:d=3[bn]"
                 % (_AU_FMT, max(0.0, dur - 3.0)))
    parts.append("[bt][bn]amix=inputs=2:duration=longest:normalize=0,volume=%.3f,"
                 "afade=t=in:st=0:d=1.5,afade=t=out:st=%.2f:d=1.5[bedx]" % (BED_VOLUME, fade_out))
    parts.append("[bedx][vo1]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=350:makeup=1[bedd]")

    if events:
        labels = []
        for i, ev in enumerate(events):
            idx = 3 + i
            ms = int(round(max(0.0, ev["at"]) * 1000))
            if ev.get("bank_wav") and os.path.isfile(ev["bank_wav"]):
                parts.append("[%d:a]%s,volume=%.3f,adelay=%d|%d[sx%d]"
                             % (idx, _AU_FMT, ev["gain"], ms, ms, i))
            else:
                filt = SFX_LIB[ev["name"]].get("filter") or "anull"
                parts.append("[%d:a]%s,%s,volume=%.3f,adelay=%d|%d[sx%d]"
                             % (idx, _AU_FMT, filt, ev["gain"], ms, ms, i))
            labels.append("[sx%d]" % i)
        parts.append("%samix=inputs=%d:duration=longest:normalize=0[sfx0]"
                     % ("".join(labels), len(events)))
        parts.append("[sfx0][vo2]sidechaincompress=threshold=0.028:ratio=5:attack=15:release=260:makeup=1[sfxd]")
        parts.append("[vo0][bedd][sfxd]amix=inputs=3:duration=longest:normalize=0,"
                     "atrim=0:%.3f,asetpts=N/SR/TB[mix]" % dur)
    else:
        parts.append("[vo0][bedd]amix=inputs=2:duration=longest:normalize=0,"
                     "atrim=0:%.3f,asetpts=N/SR/TB[mix]" % dur)
    _ = (target_i, target_tp, target_lra)
    return inputs, ";".join(parts)


def parse_loudnorm_json(stderr_text: str) -> dict:
    """从 loudnorm 的 stderr 里抠出 `{... "input_i" ...}` JSON 块。"""
    blocks = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", stderr_text, flags=re.S)
    if not blocks:
        return {}
    try:
        d = json.loads(blocks[-1])
    except Exception:
        return {}
    out = {}
    for k, v in d.items():
        try:
            if isinstance(v, str) and v.strip().lower() in ("-inf", "inf", "nan"):
                out[k] = None
            else:
                out[k] = float(v) if v not in ("", None) else None
        except Exception:
            out[k] = v
    return out


def probe_media_duration(ffmpeg: str, path: str) -> float:
    """从 `ffmpeg -i` stderr 解析 Duration: HH:MM:SS.xx（本机无 ffprobe 也能用）。"""
    try:
        r = subprocess.run([ffmpeg, "-hide_banner", "-i", path], capture_output=True, timeout=30)
        text = r.stderr.decode("utf-8", "replace")
        m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
        if m:
            return round(int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)), 3)
    except Exception:
        pass
    return 0.0


# ---------------------------------------------------------------------------
# 渲染
# ---------------------------------------------------------------------------
def _run(cmd: list[str], timeout: int | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, timeout=timeout)


def render_mix(plan: dict, ffmpeg: str, target_i: float, target_tp: float,
               target_lra: float, out_dir: str) -> dict:
    """合成 pre.wav → 测响度 → loudnorm 两遍 → final.wav。失败抛 RuntimeError。"""
    dur = float(plan["duration"])
    os.makedirs(out_dir, exist_ok=True)
    pre_wav = os.path.join(out_dir, "mix_pre.wav")
    final_wav = os.path.join(out_dir, "final.wav")

    inputs, graph = build_mix_args(plan, ffmpeg, target_i, target_tp, target_lra)
    cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error"] + inputs + [
        "-filter_complex", graph, "-map", "[mix]",
        "-ac", "2", "-ar", str(SR), "-c:a", "pcm_s16le", pre_wav]
    r = _run(cmd, timeout=600)
    if r.returncode or not os.path.isfile(pre_wav):
        raise RuntimeError("mix_pre failed: " + r.stderr.decode("utf-8", "replace")[-500:])

    # 1) measure
    meas_cmd = [ffmpeg, "-hide_banner", "-nostats", "-i", pre_wav, "-af",
                "loudnorm=I=%s:TP=%s:LRA=%s:print_format=json" % (target_i, target_tp, target_lra),
                "-f", "null", "-"]
    mr = _run(meas_cmd, timeout=300)
    m = parse_loudnorm_json(mr.stderr.decode("utf-8", "replace"))
    loud = {"target_i": target_i, "target_tp": target_tp, "target_lra": target_lra,
            "input_i": m.get("input_i"), "input_tp": m.get("input_tp"),
            "input_lra": m.get("input_lra"), "input_thresh": m.get("input_thresh"),
            "target_offset": m.get("target_offset")}

    if m and m.get("input_i") is not None and m.get("input_tp") is not None and m.get("input_thresh") is not None:
        m_i = m.get("input_i"); m_tp = m.get("input_tp"); m_lra = m.get("input_lra") or 0.0
        m_thr = m.get("input_thresh"); t_off = m.get("target_offset") or 0.0
        af = ("loudnorm=I=%s:TP=%s:LRA=%s:measured_I=%s:measured_TP=%s:measured_LRA=%s:"
              "measured_thresh=%s:offset=%s:linear=true:print_format=json"
              % (target_i, target_tp, target_lra, m_i, m_tp, m_lra, m_thr, t_off))
        ap_cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", pre_wav, "-af", af,
                  "-ac", "2", "-ar", str(SR), "-c:a", "pcm_s16le", final_wav]
        ar = _run(ap_cmd, timeout=300)
        if ar.returncode or not os.path.isfile(final_wav):
            # 兜底：动态单遍 loudnorm（linear 条件不满足时也会自动退回动态，这里再保险一次）
            fb = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", pre_wav, "-af",
                  "loudnorm=I=%s:TP=%s:LRA=%s" % (target_i, target_tp, target_lra),
                  "-ac", "2", "-ar", str(SR), "-c:a", "pcm_s16le", final_wav]
            fr = _run(fb, timeout=300)
            if fr.returncode or not os.path.isfile(final_wav):
                raise RuntimeError("loudnorm apply failed: "
                                   + (ar.stderr or fr.stderr).decode("utf-8", "replace")[-400:])
            loud["applied"] = "single_pass_fallback"
        else:
            loud["applied"] = "two_pass_linear"
    else:
        # 无声/测不出：直接复制，报告如实记
        shutil.copyfile(pre_wav, final_wav)
        loud["applied"] = "skipped_silent_or_unmeasurable"

    # third pass: measure the written final.wav (trust the file, not the params)
    if os.path.isfile(final_wav):
        chk = _run([ffmpeg, "-hide_banner", "-nostats", "-i", final_wav, "-af",
                    "loudnorm=I=%s:TP=%s:LRA=%s:print_format=json" % (target_i, target_tp, target_lra),
                    "-f", "null", "-"], timeout=300)
        cm = parse_loudnorm_json(chk.stderr.decode("utf-8", "replace"))
        loud["output_i"] = cm.get("input_i")
        loud["output_tp"] = cm.get("input_tp")
        loud["output_lra"] = cm.get("input_lra")
    loud["pre_sec"] = probe_media_duration(ffmpeg, pre_wav)
    loud["final_sec"] = probe_media_duration(ffmpeg, final_wav)
    return {"pre_wav": pre_wav, "final_wav": final_wav, "loudness": loud}


def mux_video(ffmpeg: str, video: str, wav: str, out_video: str, duration: float) -> str:
    tmp = out_video + ".muxing.mp4"
    cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
           "-i", video, "-i", wav, "-map", "0:v:0", "-map", "1:a:0",
           "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
           "-t", "%.3f" % duration, "-movflags", "+faststart", tmp]
    r = _run(cmd, timeout=600)
    if r.returncode or not os.path.isfile(tmp):
        raise RuntimeError("mux failed: " + r.stderr.decode("utf-8", "replace")[-400:])
    os.replace(tmp, out_video)
    return out_video


# ---------------------------------------------------------------------------
# 自检（--selftest，纯逻辑，不依赖 ffmpeg 也不落盘）
# ---------------------------------------------------------------------------
def selftest() -> int:
    checks = []

    def ok(name, cond, detail=""):
        checks.append((name, bool(cond), detail))
        if not cond:
            raise AssertionError("%s: %s" % (name, detail))

    # 1) 镜头时间轴累计
    m = {"duration": 16.2, "shots": [
        {"id": "s1", "dur": 3.2}, {"id": "s2", "dur": 3.2}, {"id": "s3", "dur": 3.2},
        {"id": "s4", "dur": 3.4}, {"id": "s5", "dur": 3.2}],
        "timeline": {"cues": [{"at": 0.1, "until": 3.1}, {"at": 3.3, "until": 6.3}]}}
    tl = shot_timeline(m)
    ok("timeline_starts", [x["start"] for x in tl] == [0.0, 3.2, 6.4, 9.6, 13.0], str(tl))
    ok("timeline_total", abs(sum(x["dur"] for x in tl) - 16.2) < 1e-6)
    # old films use {start,end} without dur (qinghua_detail_film)
    m_se = {"duration": 10.0, "shots": [{"id": "a", "start": 0.0, "end": 4.0},
                                         {"id": "b", "start": 4.0, "end": 10.0},
                                         {"id": "c", "dur": 2.5}]}
    tl_se = shot_timeline(m_se)
    ok("timeline_start_end", [x["start"] for x in tl_se] == [0.0, 4.0, 10.0]
       and [x["dur"] for x in tl_se] == [4.0, 6.0, 2.5], str(tl_se))

    # 2) sfx 解析：字符串带 @ / 不带 @ / 对象 / abs / 未知
    ev = parse_sfx_entry("ceramic_tap@0.4", tl[1], 16.2)
    ok("str_at_offset", ev["ok"] and abs(ev["at"] - 3.6) < 1e-6 and ev["name"] == "ceramic_tap", str(ev))
    ev2 = parse_sfx_entry("bronze_bell", tl[2], 16.2)
    ok("str_default_offset", abs(ev2["at"] - 6.4) < 1e-6 and ev2["ok"])
    ev3 = parse_sfx_entry({"name": "ink_crackle", "at": 1.2, "gain": 0.3}, tl[3], 16.2)
    ok("dict_abs_flag_default_false", ev3["ok"] and abs(ev3["at"] - 10.8) < 1e-6 and abs(ev3["gain"] - 0.3) < 1e-6)
    ev4 = parse_sfx_entry({"name": "whoosh_soft", "at": 2.0, "abs": True}, tl[0], 16.2)
    ok("dict_abs_true", abs(ev4["at"] - 2.0) < 1e-6)
    ev5 = parse_sfx_entry("nonexistent_fx", tl[0], 16.2)
    ok("unknown_name_flag", (not ev5["ok"]) and ev5["unknown"] == "nonexistent_fx")

    # 3) collect：未知进 warning 不进 events；越界进 warning
    m2 = {"duration": 10.0, "shots": [
        {"id": "a", "dur": 5.0, "sfx": ["ceramic_tap@1.0", "nope"]},
        {"id": "b", "dur": 5.0, "sfx": [{"name": "low_thump", "at": 9.0}]}]}
    t2 = shot_timeline(m2)
    evs, warns = collect_sfx_events(m2, t2, 10.0)
    ok("collect_skips_unknown", [e["name"] for e in evs] == ["ceramic_tap", "low_thump"], str(evs))
    ok("collect_warns_unknown", any("unknown_sfx" in w for w in warns), str(warns))
    ok("collect_warns_range", any("out_of_range" in w for w in warns), str(warns))

    # 4) 对齐报告：lag/overrun 计算与告警阈值
    nar = {"lines": [{"text": "甲", "start": 0.3, "end": 2.9},
                     {"text": "乙", "start": 6.0, "end": 6.5}]}
    al = alignment_report(m, nar)
    ok("align_lag", abs(al["items"][0]["lag"] - 0.2) < 1e-6 and abs(al["items"][1]["lag"] - 2.7) < 1e-6)
    ok("align_warns_lag", any("voice_lag" in w for w in al["warnings"]), str(al["warnings"]))
    ok("align_max_lag", abs(al["max_lag"] - 2.7) < 1e-6)

    # 5) 混音图：有 sfx 时含 sidechaincompress / adelay / amix 三输入 + atrim 到 duration
    plan_fake = {"duration": 16.2, "has_voice_wav": True, "voice_wav": "x.wav",
                 "sfx": [{"name": "ceramic_tap", "at": 3.6, "gain": 0.55},
                         {"name": "whoosh_soft", "at": 12.0, "gain": 0.4}]}
    inputs, graph = build_mix_args(plan_fake, "ffmpeg", -16, -1.5, 11)
    ok("graph_sidechain", graph.count("sidechaincompress") == 2, graph[:200])
    ok("graph_adelay_ms", "adelay=3600|3600" in graph and "adelay=12000|12000" in graph, graph)
    ok("graph_atrim", "atrim=0:16.200" in graph)
    ok("inputs_have_voice_and_sfx", inputs.count("-i") == 5, str(inputs))  # wav + bed tone + bed noise + 2 sfx

    # 无 sfx 时：不出现 adelay，final amix 2 路
    plan_nosfx = {"duration": 8.0, "has_voice_wav": False, "voice_wav": "", "sfx": []}
    i2, g2 = build_mix_args(plan_nosfx, "ffmpeg", -16, -1.5, 11)
    ok("graph_no_sfx_has_2in_amix", "[vo0][bedd]amix=inputs=2" in g2 and "adelay=" not in g2, g2)
    ok("inputs_anullsrc_when_no_voice", "anullsrc" in " ".join(i2))

    # 6) loudnorm JSON 解析
    sample = 'noise\n{\n\t"input_i" : "-19.53",\n\t"input_tp" : "-3.12",\n\t"input_lra" : "4.1",\n\t"input_thresh" : "-29.8",\n\t"output_i" : "-16.0",\n\t"target_offset" : "0.5"\n}\n[done]'
    mj = parse_loudnorm_json(sample)
    ok("loudnorm_parse", abs(mj["input_i"] + 19.53) < 1e-6 and abs(mj["target_offset"] - 0.5) < 1e-6, str(mj))
    ok("loudnorm_parse_neg_inf", parse_loudnorm_json('{\"input_i\":\"-inf\"}').get("input_i") is None)

    # 7) SFX_LIB 完备性：每个名字都有 input，且有 d= 时长
    for nm, lib in SFX_LIB.items():
        ok("lib_" + nm, bool(lib.get("input")) and sfx_duration(nm) > 0, str(lib.get("input"))[:60])

    # 8) optional FF_SFX_BANK override: prefer existing bank wav, warn missing, fallback lavfi
    import tempfile as _tf
    import wave as _wave
    _d = _tf.mkdtemp(prefix="sfxmix_selftest_")
    _wav = os.path.join(_d, "ceramic_tap.wav")
    with _wave.open(_wav, "wb") as _w:
        _w.setnchannels(1); _w.setsampwidth(2); _w.setframerate(48000)
        _w.writeframes(b"\x00\x00" * 48000)  # 1.0 s
    _map = os.path.join(_d, "bank.json")
    with open(_map, "w", encoding="utf-8") as _fh:
        json.dump({"ceramic_tap": _wav, "ghost_fx": os.path.join(_d, "nope.wav")}, _fh)
    _old = os.environ.get("FF_SFX_BANK")
    os.environ["FF_SFX_BANK"] = _map
    try:
        _bank, _bw = _load_sfx_bank()
        ok("bank_loads_existing_wav", "ceramic_tap" in _bank and abs(_bank["ceramic_tap"]["dur"] - 1.0) < 0.02, str(_bank))
        ok("bank_warns_missing_file", any("sfx_bank_missing_file:ghost_fx" in w for w in _bw), str(_bw))
        _pb = {"duration": 8.0, "has_voice_wav": False, "voice_wav": "",
               "sfx": [{"name": "ceramic_tap", "at": 1.0, "gain": 0.5,
                        "bank_wav": _bank["ceramic_tap"]["wav"]}]}
        _ib, _gb = build_mix_args(_pb, "ffmpeg", -16, -1.5, 11)
        ok("bank_input_uses_wav_file", _wav in _ib, str(_ib))
        ok("bank_no_lavfi_ceramic_expr", "2350" not in " ".join(_ib), " ".join(_ib)[:120])
        ok("bank_still_delays", "adelay=1000|1000" in _gb, _gb[-120:])
        # missing env map file -> warning, no crash
        os.environ["FF_SFX_BANK"] = os.path.join(_d, "missing.json")
        _b2, _w2 = _load_sfx_bank()
        ok("bank_missing_map_warns", len(_b2) == 0 and any("sfx_bank_missing_map" in w for w in _w2), str(_w2))
        # non-bank plan untouched (lavfi)
        _pn = {"duration": 8.0, "has_voice_wav": False, "voice_wav": "",
               "sfx": [{"name": "ceramic_tap", "at": 1.0, "gain": 0.5}]}
        _in, _gn = build_mix_args(_pn, "ffmpeg", -16, -1.5, 11)
        ok("non_bank_keeps_lavfi", "2350" in " ".join(_in), " ".join(_in)[:120])
    finally:
        if _old is None:
            os.environ.pop("FF_SFX_BANK", None)
        else:
            os.environ["FF_SFX_BANK"] = _old

    # 9) FF_SFX_BANK variant lists: per-key occurrence rotation (Nano FOLEY anti-repeat)
    _vd = _tf.mkdtemp(prefix="sfxmix_variants_")
    _vwav = []
    for _i, _sec in enumerate((0.4, 0.5, 0.6)):
        _p = os.path.join(_vd, "tap_v%d.wav" % (_i + 1))
        with _wave.open(_p, "wb") as _w:
            _w.setnchannels(1); _w.setsampwidth(2); _w.setframerate(48000)
            _w.writeframes(b"\x00\x00" * int(48000 * _sec))
        _vwav.append(_p)
    _vmap = os.path.join(_vd, "variants.json")
    with open(_vmap, "w", encoding="utf-8") as _fh:
        json.dump({
            "ceramic_tap": [_vwav[0], os.path.join(_vd, "nope.wav"), _vwav[1], _vwav[2]],
            "low_thump": [_vwav[1], _vwav[2]],
            "ghost_list": [os.path.join(_vd, "a.wav"), os.path.join(_vd, "b.wav")],
            "single_key": _vwav[0],
        }, _fh)
    os.environ["FF_SFX_BANK"] = _vmap
    try:
        _vb, _vw = _load_sfx_bank()
        ok("variant_list_filters_missing", _vb["ceramic_tap"]["wavs"] == [_vwav[0], _vwav[1], _vwav[2]], str(_vb.get("ceramic_tap")))
        ok("variant_all_missing_warns", "ghost_list" not in _vb and any("sfx_bank_missing_file:ghost_list" in w for w in _vw), str(_vw))
        ok("variant_single_str_compat", _vb["single_key"]["wav"] == _vwav[0] and len(_vb["single_key"].get("wavs", [])) == 0)
        _vman = {"duration": 10.0, "shots": [
            {"id": "s1", "dur": 5.0, "sfx": ["ceramic_tap@0.2", "ceramic_tap@1.0", "low_thump@2.0", "ceramic_tap@3.0"]},
            {"id": "s2", "dur": 5.0, "sfx": ["ceramic_tap@0.5", "low_thump@1.0"]}]}
        _vp1 = build_plan(_vman, _vd)
        _vp2 = build_plan(_vman, _vd)
        _taps = [e for e in _vp1["sfx"] if e["name"] == "ceramic_tap"]
        _thumps = [e for e in _vp1["sfx"] if e["name"] == "low_thump"]
        ok("variant_rotation_k0_k1_k2", [e["bank_wav"] for e in _taps] == [_vwav[0], _vwav[1], _vwav[2], _vwav[0]],
           str([os.path.basename(e.get("bank_wav", "")) for e in _taps]))
        ok("variant_rotation_independent_per_key", [e["bank_wav"] for e in _thumps] == [_vwav[1], _vwav[2]]
           and [e["bank_wav"] for e in _vp2["sfx"] if e["name"] == "low_thump"] == [_vwav[1], _vwav[2]],
           str([os.path.basename(e.get("bank_wav", "")) for e in _thumps]))
        ok("variant_rerun_is_deterministic",
           [e.get("bank_wav") for e in _vp1["sfx"]] == [e.get("bank_wav") for e in _vp2["sfx"]])
        ok("variant_dur_follows_selected_wav",
           abs(_taps[0]["dur"] - 0.4) < 0.01 and abs(_taps[1]["dur"] - 0.5) < 0.01 and abs(_taps[2]["dur"] - 0.6) < 0.02,
           str([e["dur"] for e in _taps]))
        # build_mix_args must honour the per-event rotated wav (no re-lookup by key)
        _vi, _vg = build_mix_args(_vp1, "ffmpeg", -16, -1.5, 11)
        ok("variant_mix_args_uses_rotated_wavs",
           _vwav[0] in _vi and _vwav[1] in _vi and _vwav[2] in _vi, str(_vi)[:260])
    finally:
        if _old is None:
            os.environ.pop("FF_SFX_BANK", None)
        else:
            os.environ["FF_SFX_BANK"] = _old

    print("sfx_mix selftest: %d checks passed" % len(checks))
    return 0


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def cmd_main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="FF multi-track SFX/bed/voice mixer with alignment report")
    ap.add_argument("--manifest", default="", help="film.manifest.json path")
    ap.add_argument("--root", default="", help="film directory (contains film.manifest.json)")
    ap.add_argument("--video", default="", help="silent/encoded mp4 to mux into (optional)")
    ap.add_argument("--out-video", default="", help="muxed mp4 path (default: overwrite --video)")
    ap.add_argument("--out-wav", default="", help="final wav path (default <film>/audio/final.wav)")
    ap.add_argument("--report", default="", help="report json path (default <film>/audio/mix_report.json)")
    ap.add_argument("--target-i", type=float, default=DEFAULT_TARGET_I)
    ap.add_argument("--target-tp", type=float, default=DEFAULT_TARGET_TP)
    ap.add_argument("--target-lra", type=float, default=DEFAULT_TARGET_LRA)
    ap.add_argument("--dry-run", action="store_true", help="plan only, no ffmpeg")
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--strict", action="store_true", help="warnings become non-zero exit")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    src = args.manifest or args.root
    if not src:
        ap.error("need --manifest or --root")
    manifest = load_manifest(src)
    film_dir = film_dir_of(src)
    plan = build_plan(manifest, film_dir)

    summary = {
        "ok": True, "dry_run": bool(args.dry_run),
        "film": {"title": manifest.get("title", ""), "duration": plan["duration"],
                 "shots": len(plan["timeline"])},
        "tracks": {
            "voice": {"has_wav": plan["has_voice_wav"], "lines": plan["alignment"]["count"]},
            "bed": {"volume": BED_VOLUME, "ducked_by": "sidechaincompress(voice)"},
            "sfx": {"count": len(plan["sfx"]),
                    "bank": plan.get("sfx_bank", ""),
                    "items": [{"name": e["name"], "at": e["at"], "gain": e["gain"], "shot": e["shot"],
                               "dur": e.get("dur", 0.0),
                               "source": "bank" if e.get("bank_wav") else "lavfi",
                               "variant": e.get("bank_variant"),
                               "wav": (os.path.basename(e["bank_wav"]) if e.get("bank_wav") else "")}
                              for e in plan["sfx"]]},
        },
        "alignment": {"max_lag": plan["alignment"]["max_lag"],
                      "max_overrun": plan["alignment"]["max_overrun"],
                      "lines": plan["alignment"]["items"]},
        "warnings": plan["warnings"],
    }

    if args.dry_run:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    try:
        ffmpeg = find_ffmpeg()
        res = render_mix(plan, ffmpeg, args.target_i, args.target_tp, args.target_lra,
                         os.path.join(film_dir, "audio"))
    except Exception as e:
        summary["ok"] = False
        summary["error"] = "%s: %s" % (type(e).__name__, str(e)[:500])
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 1

    out_wav = os.path.abspath(args.out_wav) if args.out_wav else res["final_wav"]
    if args.out_wav and os.path.abspath(args.out_wav) != os.path.abspath(res["final_wav"]):
        shutil.copyfile(res["final_wav"], out_wav)
    summary["loudness"] = res["loudness"]
    summary["artifacts"] = {"pre_wav": res["pre_wav"], "final_wav": out_wav}

    if args.video:
        try:
            out_video = os.path.abspath(args.out_video) if args.out_video else os.path.abspath(args.video)
            mux_video(ffmpeg, os.path.abspath(args.video), res["final_wav"], out_video, plan["duration"])
            summary["artifacts"]["mp4"] = out_video
        except Exception as e:
            summary["ok"] = False
            summary["error"] = "%s: %s" % (type(e).__name__, str(e)[:400])
            print(json.dumps(summary, ensure_ascii=False, indent=2))
            return 1

    report_path = os.path.abspath(args.report) if args.report else os.path.join(film_dir, "audio", "mix_report.json")
    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    with open(report_path, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    summary["artifacts"]["report"] = report_path
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    if args.strict and summary["warnings"]:
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(cmd_main())
