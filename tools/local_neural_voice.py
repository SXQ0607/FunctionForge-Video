# -*- coding: utf-8 -*-
"""FF 本地离线神经口语配音（基于阿里 Qwen3-TTS-0.6B-CustomVoice，RTX 4060 本地 GPU 推理）。

用途：替代在线 edge-tts「播音腔/照本宣科」旁白，用中文 `instruct` 口语导演指令 + 口语化文案生成自然旁白。
本模块本身只依赖 Python 标准库与 ffmpeg，模型推理由独立 venv 子进程（tools/qwen3_tts_worker.py）完成，
因此 FF 主环境不需要安装 torch。完全离线、零云端 API 费用、支持生成逐句时间轴 narration_timing.json 供字幕对齐。
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import wave

_HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_MODEL_DIR = r"D:\models\tts\Qwen3-TTS-0.6B-CustomVoice"
DEFAULT_WORKER_PY = r"D:\models\qwen3_tts_env\Scripts\python.exe"
DEFAULT_WORKER_SCRIPT = os.path.join(_HERE, "qwen3_tts_worker.py")
DEFAULT_FFMPEG = r"D:\个人本地部署库\DuMate\resources\extra-resource\opencode\bin\ffmpeg.exe"
CREATE_NO_WINDOW = 0x08000000

# 风格预设：instruct 内明确加入「语速适中、每分钟约 250~270 字、不要拖长音」防止松弛指令把语速拉得过慢。
STYLES = {
    "craft_story": {
        "label": "懂行老友边喝茶边聊器物",
        "speaker": "Uncle_Fu",
        "instruct": (
            "你是一个懂老物件的朋友，正坐在桌边跟熟人自然聊天讲解器物。语气亲切随和、有真实人的情绪起伏，"
            "该强调的地方自然加重，句尾放松收住，绝不要播音腔、不要字正腔圆念课文。"
            "语速保持正常聊天节奏，每分钟约250到270字，句中停顿简短干脆（约0.2到0.4秒），千万不要故意放慢语速，不要拖长字音。"
        ),
    },
    "casual_chat": {
        "label": "京腔老友随口侃器物",
        "speaker": "Dylan",
        "instruct": (
            "像懂行的老朋友边喝茶边跟你随口聊天侃器物，自然口语、带点亲切生活感，不要端着不要拿腔拿调，不要像念新闻稿。"
            "语速保持正常聊天速度，每分钟约250到270字，该停就停但停顿简短干脆，千万不要慢吞吞地拖长字音。"
        ),
    },
    "curious_highlight": {
        "label": "发现亮点的自然惊喜感",
        "speaker": "Dylan",
        "instruct": (
            "带着发现好东西的小惊喜跟熟人分享，语气自然生动有抑扬顿挫，像平时说话一样自然流畅。"
            "语速适中不要赶也不要拖，每分钟约260字左右，字音干净利落、不要拖长音也不拖尾，不要播音腔，不要念课文。"
        ),
    },
    "warm_share": {
        "label": "温柔随意分享小发现",
        "speaker": "Serena",
        "instruct": (
            "像跟好朋友分享一个刚发现的小亮点，温柔亲切但说话日常随意，有自然的语气起伏，绝对不要播音腔不要照本宣科。"
            "语速自然适中，每分钟约250字，停顿干脆不拖泥带水，句尾不要刻意拉长。"
        ),
    },
}

_SPOKEN_HINTS = ("你看", "咱们", "吧", "呢", "哈", "哎", "来，")


def estimate_duration_sec(text: str, chars_per_sec: float = 4.5) -> float:
    """按中文字符数 + 标点短停顿估算正常语速下的朗读时长（秒）。"""
    cjk = len(re.findall(r"[\u4e00-\u9fff]", text))
    punct = len(re.findall(r"[，。；、？！—,.!?;:]", text))
    cps = chars_per_sec if chars_per_sec > 0 else 4.5
    est = cjk / cps + punct * 0.16
    return round(max(1.2, est), 2)


def polish_spoken_text(text: str) -> str:
    """保守的轻量口语化润色：不改数字与专有名词，仅在书面短句上轻加自然口语引导词。"""
    s = (text or "").strip()
    if not s:
        return s
    # 已经带明显口语标记则原样保留，避免每句都叠「来，」显得啰嗦
    if any(h in s for h in _SPOKEN_HINTS):
        return s
    replacements = [
        ("先看", "咱们先看"),
        ("只有", "就只有"),
        ("随着", "随着光线一动，"),
    ]
    # 避免重复插入
    s = s.replace("先看", "先看", 1)
    out = s
    if out.startswith("先看"):
        out = "来，咱们" + out
    elif out.startswith("光挪") or out.startswith("把光"):
        out = "你" + out if out.startswith("把") else "你看" + out
    else:
        # 书面叙述句首轻加「你看」让语气从念稿转向对话（保守一次即可）
        out = "你看，" + out
    # 收尾自然化（仅当原句是短句且没有句尾语气词时加一个轻语气词不合适？保持原标点不动，不改专业词）
    return out


def build_segments(lines, style: str = "craft_story", speaker: str | None = None, polish: bool = True) -> list:
    if isinstance(lines, str):
        raw_lines = [ln.strip() for ln in re.split(r"[\r\n]+", lines) if ln.strip()]
    else:
        raw_lines = [str(x).strip() for x in lines if str(x).strip()]
    if not raw_lines:
        raise ValueError("旁白文案不能为空")
    st = STYLES.get(style)
    if st is None:
        raise ValueError(f"未知风格 style={style}，可选：{list(STYLES.keys())}")
    spk = speaker or st["speaker"]
    segs = []
    for ln in raw_lines:
        t = polish_spoken_text(ln) if polish else ln
        segs.append({
            "text": t,
            "speaker": spk,
            "instruct": st["instruct"],
            "expected_duration_sec": estimate_duration_sec(t),
        })
    return segs


def synthesize_narration(lines, out_dir, style="craft_story", speaker=None, polish=True, gap_sec=0.3,
                         model_dir=DEFAULT_MODEL_DIR, worker_py=DEFAULT_WORKER_PY, ffmpeg=DEFAULT_FFMPEG, timeout_sec=900):
    """在本地 GPU 上批量合成旁白并拼成 narration.wav，同时产出字幕对齐用 narration_timing.json。"""
    out_dir = os.path.abspath(out_dir)
    seg_dir = os.path.join(out_dir, "voice_segments")
    os.makedirs(seg_dir, exist_ok=True)

    segs = build_segments(lines, style=style, speaker=speaker, polish=polish)
    job_items = []
    for i, s in enumerate(segs):
        job_items.append({
            "text": s["text"],
            "speaker": s["speaker"],
            "instruct": s["instruct"],
            "wav": os.path.join(seg_dir, f"seg_{i:02d}.wav"),
        })

    job = {"model_dir": model_dir, "segments": job_items}
    job_path = os.path.join(out_dir, "voice_job.json")
    with open(job_path, "w", encoding="utf-8") as f:
        json.dump(job, f, ensure_ascii=False, indent=2)

    proc = subprocess.run(
        [worker_py, DEFAULT_WORKER_SCRIPT, "--job", job_path],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
        creationflags=CREATE_NO_WINDOW, timeout=timeout_sec,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"本地 TTS worker 失败 rc={proc.returncode}: {proc.stderr[-800:]}")

    with open(job_path + ".result.json", "r", encoding="utf-8") as f:
        res = json.load(f)

    sr = res["sr"]
    gap_wav = os.path.join(out_dir, "_gap_silence.wav")
    subprocess.run([
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", f"anullsrc=r={sr}:cl=mono:d={gap_sec:.3f}",
        "-c:a", "pcm_s16le", gap_wav,
    ], check=True, capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=60)

    inputs = []
    timing = []
    cur_t = 0.0
    rsegs = res["segments"]
    for i, r in enumerate(rsegs):
        inputs.extend(["-i", r["wav"]])
        dur = float(r["duration_sec"])
        timing.append({"index": i, "text": r["text"], "start": round(cur_t, 3), "end": round(cur_t + dur, 3), "dur": round(dur, 3)})
        cur_t += dur
        if i < len(rsegs) - 1:
            inputs.extend(["-i", gap_wav])
            cur_t += gap_sec

    out_wav = os.path.join(out_dir, "narration.wav")
    n_in = len(inputs) // 2
    fc = "".join(f"[{i}:a]" for i in range(n_in)) + f"concat=n={n_in}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[out]"
    subprocess.run([
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        *inputs, "-filter_complex", fc, "-map", "[out]",
        "-ar", str(sr), "-ac", "1", "-c:a", "pcm_s16le", out_wav,
    ], check=True, capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=120)

    timing_path = os.path.join(out_dir, "narration_timing.json")
    with open(timing_path, "w", encoding="utf-8") as f:
        json.dump({"style": style, "speaker": speaker or STYLES[style]["speaker"], "total_duration_sec": round(cur_t, 3), "cues": timing}, f, ensure_ascii=False, indent=2)

    return {"wav_path": out_wav, "timing_path": timing_path, "cues": timing, "total_duration_sec": round(cur_t, 3), "raw_segments": rsegs}



def align_chars_to_words(text: str, start: float, duration: float) -> list:
    """将整句时长按汉字均匀分配（标点挂在前字末尾），供 FF hud 字幕 karaoke 消费。"""
    if duration <= 0:
        duration = 0.5
    n_cjk = max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", text)))
    step = duration / n_cjk
    words = []
    cur = float(start)
    for ch in text:
        if re.match(r"[\u4e00-\u9fffA-Za-z0-9]", ch):
            words.append({"ch": ch, "t": round(cur, 3), "span": round(step * 0.92, 3)})
            cur += step
        else:
            words.append({"ch": ch, "t": round(cur - (step * 0.08 if words else 0), 3), "span": 0.08 if ch in "，。、；：？！" else 0.04})
    return words


def _probe_duration_sec(wav_path: str, ffmpeg: str = None) -> float:
    """用 Python 标准库 wave 直接读 PCM WAV 时长（不依赖外部 ffprobe 二进制）。"""
    with wave.open(wav_path, "rb") as wf:
        return wf.getnframes() / float(wf.getframerate())


def _fit_wav_to_window(src_wav: str, dst_wav: str, max_dur: float, ffmpeg: str) -> tuple:
    """把音频用 ffmpeg atempo 无损变速不变调压进 max_dur 窗口（绝不截断音频）。"""
    cur = _probe_duration_sec(src_wav, ffmpeg)
    if cur <= max_dur:
        subprocess.run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", src_wav, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", dst_wav],
                       check=True, capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=60)
        return max_dur, 1.0
    ratio = cur / max_dur  # >1.0 means speed up playback
    # ffmpeg atempo supports [0.5, 100] in modern versions; chain in 2.0 chunks for safety
    parts = []
    r = ratio
    while r > 2.0:
        parts.append("atempo=2.0")
        r /= 2.0
    parts.append(f"atempo={r:.4f}")
    subprocess.run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", src_wav, "-af", ",".join(parts), "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", dst_wav],
                   check=True, capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=60)
    return _probe_duration_sec(dst_wav, ffmpeg), ratio


def apply_feedback_adjustment(spec_or_style, feedback_text: str) -> dict:
    """听懂老板大白话反馈（例如「太拖了说快点」「还是太正经」「用女声」），调整语速/语气参数。"""
    st_name = spec_or_style if isinstance(spec_or_style, str) else "craft_story"
    st = dict(STYLES.get(st_name, STYLES["craft_story"]))
    fb = feedback_text or ""
    extra = []
    rate_override = None
    if any(k in fb for k in ("快点", "太快", "太拖", "慢吞吞", "太慢", "说快点")) and any(k in fb for k in ("快", "拖", "慢")):
        if "慢" in fb and "太快" not in fb and "慢吞吞" not in fb and "太慢" not in fb:
            pass
        else:
            extra.append("语速再快一点、干净利索，每分钟约300字，不要拖长任何字音。")
            rate_override = 5.2
    if any(k in fb for k in ("太慢", "太慢了", "说快点")):
        extra.append("语速快一些，每分钟约310字，简洁利落。")
        rate_override = 5.4
    if any(k in fb for k in ("太正经", "太正式", "播音腔", "照本宣科", "念课文", "像机器人")):
        extra.append("把腔调彻底放下来，就像私下跟朋友唠嗑随口说话，不要端着的播音腔。")
    if any(k in fb for k in ("女声", "女声版")):
        st["speaker"] = "Serena"
        extra.append("女声温柔亲切但自然随意。")
    if extra:
        st["instruct"] = st["instruct"] + " " + " ".join(extra)
    st["style"] = st_name
    st["chars_per_sec_override"] = rate_override
    st["reason"] = ("根据反馈调整：" + feedback_text) if extra else "保持当前风格不变"
    return st


def film_mode(root: str, manifest_arg: str = "", style: str = None, speaker: str = None, polish: bool = True, ffmpeg: str = DEFAULT_FFMPEG) -> int:
    """与 tools/tts_voiceover.py 完全兼容的流水线 --root 契约：
    读 <filmDir>/film.manifest.json 的 timeline.cues，写 audio/narration.wav (48kHz mono) 与 assets/narration.json。
    """
    manifest_arg = manifest_arg or ""
    if manifest_arg and os.path.isdir(manifest_arg):
        film_dir = os.path.abspath(manifest_arg)
    elif manifest_arg and os.path.isfile(manifest_arg):
        film_dir = os.path.dirname(os.path.abspath(manifest_arg))
    else:
        root_abs = os.path.abspath(root)
        if os.path.isfile(os.path.join(root_abs, "film.manifest.json")):
            film_dir = root_abs
        else:
            raise RuntimeError(f"在 --root {root} 下找不到 film.manifest.json，请显式传 --manifest <path>")

    manifest_path = os.path.join(film_dir, "film.manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    cues = (manifest.get("timeline") or {}).get("cues") or []
    if not cues:
        raise RuntimeError(f"{manifest_path} 缺少 timeline.cues 字幕数组")

    aud_cfg = manifest.get("audio") or {}
    use_style = style or aud_cfg.get("ttsStyle") or "craft_story"
    use_speaker = speaker or aud_cfg.get("ttsSpeaker") or None
    do_polish = bool(aud_cfg.get("ttsPolish", polish)) if "ttsPolish" in aud_cfg else polish

    audio_dir = os.path.join(film_dir, "audio")
    parts_dir = os.path.join(audio_dir, "parts_qwen3")
    assets_dir = os.path.join(film_dir, "assets")
    os.makedirs(parts_dir, exist_ok=True)
    os.makedirs(assets_dir, exist_ok=True)

    st = STYLES[use_style]
    spk = use_speaker or st["speaker"]

    # Build one batch job for all cues (plus fallback attempts handled per segment if over window)
    job_items = []
    seg_meta = []
    for i, cue in enumerate(cues):
        raw_t = cue["text"]
        at = float(cue["at"])
        until = float(cue.get("until", at + estimate_duration_sec(raw_t) + 0.8))
        window = max(0.5, until - at)
        # 字幕时间窗宽裕时才加口语引导前缀，窗口紧时保持原字数避免挤爆时间窗
        can_add_words = window >= (estimate_duration_sec(raw_t) + 1.0)
        txt = polish_spoken_text(raw_t) if (do_polish and can_add_words) else raw_t
        wav_p = os.path.join(parts_dir, f"line_{i:02d}.wav")
        job_items.append({"text": txt, "speaker": spk, "instruct": st["instruct"], "wav": wav_p})
        seg_meta.append({"index": i, "text": txt, "orig_text": raw_t, "at": at, "until": until, "window": window, "wav": wav_p, "fit_wav": os.path.join(parts_dir, f"line_{i:02d}_fit.wav")})

    job = {"model_dir": DEFAULT_MODEL_DIR, "segments": job_items}
    job_path = os.path.join(parts_dir, "qwen3_job.json")
    with open(job_path, "w", encoding="utf-8") as f:
        json.dump(job, f, ensure_ascii=False, indent=2)

    proc = subprocess.run([DEFAULT_WORKER_PY, DEFAULT_WORKER_SCRIPT, "--job", job_path],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=CREATE_NO_WINDOW, timeout=1800)
    if proc.returncode != 0:
        raise RuntimeError(f"Qwen3-TTS worker failed rc={proc.returncode}: {proc.stderr[-800:]}")

    with open(job_path + ".result.json", encoding="utf-8") as f:
        res = json.load(f)

    MIN_TAIL = 0.35
    # 二次精修：对超窗明显（atempo ratio > 1.35）的句子退回不加前缀的原文文案并附「语速稍明快」指令补合成一次
    refit_targets = []
    refit_items = []
    for meta, rseg in zip(seg_meta, res["segments"]):
        max_dur = max(0.3, meta["window"] - MIN_TAIL)
        raw_dur = float(rseg["duration_sec"])
        if raw_dur / max_dur > 1.35 and meta["text"] != meta["orig_text"]:
            refit_wav = meta["wav"].replace(".wav", "_refit.wav")
            refit_items.append({
                "text": meta["orig_text"],
                "speaker": spk,
                "instruct": st["instruct"] + " 这一句语速稍微明快利落一点，干净说完。",
                "wav": refit_wav,
            })
            refit_targets.append((meta, refit_wav))
    refit_map = {}
    if refit_items:
        rjob = {"model_dir": DEFAULT_MODEL_DIR, "segments": refit_items}
        rjob_path = os.path.join(parts_dir, "qwen3_job_refit.json")
        with open(rjob_path, "w", encoding="utf-8") as f:
            json.dump(rjob, f, ensure_ascii=False, indent=2)
        pr2 = subprocess.run([DEFAULT_WORKER_PY, DEFAULT_WORKER_SCRIPT, "--job", rjob_path],
                             capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=CREATE_NO_WINDOW, timeout=900)
        if pr2.returncode == 0 and os.path.isfile(rjob_path + ".result.json"):
            with open(rjob_path + ".result.json", encoding="utf-8") as f:
                rres = json.load(f)
            for (meta, _), rseg2 in zip(refit_targets, rres["segments"]):
                refit_map[meta["index"]] = (rseg2["wav"], meta["orig_text"])

    lines = []
    for meta, rseg in zip(seg_meta, res["segments"]):
        max_dur = max(0.3, meta["window"] - MIN_TAIL)
        raw_wav = meta["wav"]
        cur_text = meta["text"]
        if meta["index"] in refit_map:
            cand_wav, cand_text = refit_map[meta["index"]]
            # 只有当重说版本确实更贴合窗口（需要的压缩倍率更小）时才采用
            cur_raw_dur = _probe_duration_sec(raw_wav)
            new_raw_dur = _probe_duration_sec(cand_wav)
            if new_raw_dur / max_dur < cur_raw_dur / max_dur:
                raw_wav = cand_wav
                cur_text = cand_text
        fit_dur, atempo_ratio = _fit_wav_to_window(raw_wav, meta["fit_wav"], max_dur, ffmpeg)
        window = meta["window"]
        start = meta["at"] + max(0.05, (window - fit_dur) / 2.0)
        end = start + fit_dur
        lines.append({
            "text": cur_text,
            "start": round(start, 3),
            "end": round(end, 3),
            "duration": round(fit_dur, 3),
            "rate": f"atempo:{atempo_ratio:.3f}",
            "words": align_chars_to_words(cur_text, start, fit_dur),
            "_wav": meta["fit_wav"],
        })

    payload = {
        "voice": spk,
        "source": "qwen3-tts-local (offline neural custom-voice; char-interpolated word timings)",
        "style": use_style,
        "baseRate": st["label"],
        "lines": [{k: v for k, v in ln.items() if not k.startswith("_")} for ln in lines],
    }
    out_json = os.path.join(assets_dir, "narration.json")
    with open(out_json, "w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")

    command = [ffmpeg, "-y", "-loglevel", "error", "-hide_banner"]
    for ln in lines:
        command += ["-i", ln["_wav"]]
    graph = []
    for idx, ln in enumerate(lines):
        delay = int(round(ln["start"] * 1000))
        graph.append(f"[{idx}]adelay={delay}|{delay},volume=1.0[a{idx}]")
    graph.append("".join(f"[a{i}]" for i in range(len(lines))) + f"amix=inputs={len(lines)}:duration=longest:normalize=0[n]")
    out_wav = os.path.join(audio_dir, "narration.wav")
    command += ["-filter_complex", ";".join(graph), "-map", "[n]", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", out_wav]
    subprocess.run(command, check=True, capture_output=True, creationflags=CREATE_NO_WINDOW, timeout=180)

    print(f"local_neural_voice film_mode OK: style={use_style} speaker={spk} lines={len(lines)} -> {out_wav}")
    return 0

def selftest() -> bool:
    s1 = estimate_duration_sec("来，咱们先看整体哈。你看它的肚子是往下坠的。", 4.5)
    assert 4.0 <= s1 <= 7.0, s1
    # 40 字纯中文在正常语速下预估应在 9 秒左右而非 17 秒
    forty = "你看这个瓶子的肚子往下坠得越狠就越显得沉稳有劲" * 2
    forty = forty[:40]
    est40 = estimate_duration_sec(forty, 4.5)
    assert 8.0 <= est40 <= 10.5, est40

    p1 = polish_spoken_text("先看整体。它的肚子往下坠。")
    assert "咱们先看整体" in p1, p1
    p2 = polish_spoken_text("你看它的肚子往下坠，是不是挺特别呢？")
    assert p2 == "你看它的肚子往下坠，是不是挺特别呢？", p2  # 已口语不叠前缀

    for k, st in STYLES.items():
        assert "每分钟" in st["instruct"] and ("拖长" in st["instruct"] or "拉长" in st["instruct"] or "拖尾" in st["instruct"] or "慢吞吞" in st["instruct"]), k
        assert st["speaker"] in ("Uncle_Fu", "Dylan", "Serena")

    segs = build_segments(["先看整体。", "它的肚子往下坠。"], style="craft_story")
    assert len(segs) == 2 and segs[0]["speaker"] == "Uncle_Fu"
    assert "expected_duration_sec" in segs[0]
    return True


def main():
    ap = argparse.ArgumentParser(description="FF 本地离线神经口语配音（Qwen3-TTS CustomVoice）")
    ap.add_argument("--selftest", action="store_true", help="仅跑纯逻辑自测（不加载模型）")
    ap.add_argument("--text", action="append", default=[], help="旁白文案（可多次传入代表多句）")
    ap.add_argument("--lines-file", help="每行一句旁白的文本文件")
    ap.add_argument("--out-dir", help="输出目录（生成 narration.wav 与 narration_timing.json）")
    ap.add_argument("--style", default="craft_story", choices=list(STYLES.keys()))
    ap.add_argument("--speaker", default=None)
    ap.add_argument("--raw-text", action="store_true", help="关闭口语化轻改写，完全按原文朗读")
    ap.add_argument("--gap", type=float, default=0.3)
    ap.add_argument("--root", default="", help="影片目录（stageVoice 调用契约：python local_neural_voice.py --root <filmDir>）")
    ap.add_argument("--manifest", default="", help="film.manifest.json 路径（配合 --root）")
    args = ap.parse_args()

    if args.selftest:
        selftest()
        print("SELFTEST OK: local_neural_voice pure logic & style templates passed.")
        return

    if args.root and not args.text and not args.lines_file:
        rc = film_mode(args.root, args.manifest, style=args.style if args.style != "craft_story" else None,
                       speaker=args.speaker, polish=not args.raw_text)
        return 0 if rc == 0 else 1

    lines = list(args.text or [])
    if args.lines_file:
        with open(args.lines_file, encoding="utf-8") as f:
            lines.extend(ln.strip() for ln in f if ln.strip())
    if not lines or not args.out_dir:
        ap.error("非 --selftest 模式必须提供 --text（或 --lines-file）和 --out-dir")

    res = synthesize_narration(lines, args.out_dir, style=args.style, speaker=args.speaker, polish=not args.raw_text, gap_sec=args.gap)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
