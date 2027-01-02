"""Neural voiceover for a film: edge-tts + real word-boundary timings.

Drop-in replacement for the old System.Speech script (make_narration.py stays
untouched). A manifest points at this file with

    "audio": { "voice": "tools/tts_voiceover.py" }

and the voice stage calls it as `python tools/tts_voiceover.py --root <filmDir>`.
It reads the film's own caption cues from `film.manifest.json` (single source
of truth), synthesises every line with Microsoft Edge's free neural voices
(`edge-tts`), and keeps the service's real `WordBoundary` offsets so the
subtitle karaoke follows the actual voice instead of a per-character average.

If a line runs past its caption window the line is re-synthesised at a faster
rate — it is never truncated. Any network failure exits non-zero and writes
nothing fake.

One-shot mode (used for voice samples):

    python tools/tts_voiceover.py --text "..." --out sample.mp3         --voice zh-CN-XiaoxiaoNeural --rate +0%

Usage (film mode):
    python tools/tts_voiceover.py --root codefilm/labor_shot_lab
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import shutil
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
REEXEC_GUARD = "FF_TTS_VOICEOVER_REEXEC"

# Ensure UTF-8 stdout/stderr on Windows so callers (node/python pipelines) never read GBK mojibake in logs.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

VOICES = ("zh-CN-YunxiNeural", "zh-CN-XiaoxiaoNeural")
DEFAULT_VOICE = "zh-CN-YunxiNeural"
DEFAULT_RATE = 0
# 100-nanosecond ticks from edge-tts → seconds.
TICKS = 10_000_000.0
MIN_TAIL = 0.35
RATE_STEP = 6
MAX_RATE = 48


def die(message: str) -> "None":
    """Exit non-zero with an honest message; never leave a fake artifact."""
    print("tts_voiceover: " + message, file=sys.stderr)
    raise SystemExit(1)


def ensure_edge_tts() -> None:
    """Re-exec inside the project virtualenv when edge-tts is not on this interpreter."""
    try:
        import edge_tts  # noqa: F401
        return
    except ImportError:
        pass
    if os.environ.get(REEXEC_GUARD):
        die("edge-tts is not installed in the current interpreter; "
            "install it in .venv-tts (pip install edge-tts)")
    for candidate in (
        os.path.join(PROJECT_ROOT, ".venv-tts", "Scripts", "python.exe"),
        os.path.join(PROJECT_ROOT, ".venv-tts", "bin", "python"),
    ):
        if os.path.exists(candidate):
            env = dict(os.environ)
            env[REEXEC_GUARD] = "1"
            result = subprocess.run(
                [candidate, os.path.abspath(__file__)] + sys.argv[1:], env=env,
            )
            raise SystemExit(result.returncode)
    die("edge-tts not importable and .venv-tts is missing; "
        "run: python -m venv .venv-tts && .venv-tts\\Scripts\\pip.exe install edge-tts")


def find_ffmpeg() -> str:
    """Locate ffmpeg: PATH first, then the imageio_ffmpeg wheel (same as make_audio.py)."""
    found = shutil.which("ffmpeg")
    if found:
        return found
    roots = [
        os.path.join(os.environ.get("APPDATA", ""), "Python"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "Python"),
    ]
    for root in roots:
        if not os.path.isdir(root):
            continue
        for base, dirs, files in os.walk(root):
            for name in files:
                lower = name.lower()
                if lower.startswith("ffmpeg") and lower.endswith(".exe"):
                    return os.path.join(base, name)
            dirs[:] = [d for d in dirs if d != "node_modules"]
    die("ffmpeg not found on this machine")
    return ""


def format_rate(percent: int) -> str:
    """edge-tts rate string from a signed integer percent."""
    return ("+%d%%" % percent) if percent >= 0 else ("%d%%" % percent)


async def _synthesize_async(text: str, voice: str, rate_percent: int) -> tuple[bytes, list[dict]]:
    import edge_tts
    communicate = edge_tts.Communicate(
        text, voice, rate=format_rate(rate_percent), boundary="WordBoundary",
    )
    audio = bytearray()
    boundaries = []
    async for chunk in communicate.stream():
        kind = chunk.get("type")
        if kind == "audio":
            audio.extend(chunk["data"])
        elif kind == "WordBoundary":
            boundaries.append({
                "text": chunk["text"],
                "offset": chunk["offset"],
                "duration": chunk["duration"],
            })
    return bytes(audio), boundaries


def synthesize(text: str, voice: str, rate_percent: int) -> tuple[bytes, list[dict]]:
    """Synthesize one line; network/API failure is fatal, never faked."""
    try:
        audio, boundaries = asyncio.run(_synthesize_async(text, voice, rate_percent))
    except Exception as error:  # noqa: BLE001 - surface any transport failure
        die("edge-tts synthesis failed for line: " + text[:24] + " · "
            + type(error).__name__ + ": " + str(error)[:200])
    if not audio or len(audio) < 512:
        die("edge-tts returned empty audio for line: " + text[:24])
    if not boundaries:
        die("edge-tts returned no WordBoundary events for line: " + text[:24])
    return audio, boundaries


def probe_duration(path: str, ffmpeg: str) -> float:
    """Duration in seconds of a media file via ffmpeg's decoder banner."""
    result = subprocess.run(
        [ffmpeg, "-hide_banner", "-i", path], capture_output=True,
    )
    text = (result.stderr or b"").decode("utf-8", "replace")
    match = re.search(r"Duration: (\d+):(\d+):([\d.]+)", text)
    if not match:
        die("could not measure duration of " + path)
    return int(match.group(1)) * 3600 + int(match.group(2)) * 60 + float(match.group(3))


def to_wav(src: str, dst: str, ffmpeg: str) -> None:
    """Decode the mp3 line to 48 kHz mono wav (the mix stage's input format)."""
    result = subprocess.run(
        [ffmpeg, "-y", "-loglevel", "error", "-i", src, "-ac", "1", "-ar", "48000", dst],
        capture_output=True,
    )
    if result.returncode:
        die("ffmpeg decode failed for " + src + ": "
            + result.stderr.decode("utf-8", "replace")[-200:])


def align_words(text: str, boundaries: list[dict], origin: float) -> list[dict]:
    """Map real WordBoundary events onto every character of the caption line.

    Punctuation carries no boundary of its own: it takes the previous real
    token's end time. No character time is derived from a character-count
    average of the sentence; every voiced character sits inside a real
    WordBoundary span returned by the TTS service.
    """
    words = []
    cursor = 0  # index into text
    boundary_index = 0
    last_end = origin
    for ch in text:
        if cursor >= 0:
            pass
        # Try to match the next boundary token starting at the next non-space char.
        while boundary_index < len(boundaries) and not boundaries[boundary_index]["text"]:
            boundary_index += 1
        token = boundaries[boundary_index] if boundary_index < len(boundaries) else None
        if token and cursor < len(text) and not ch.isspace() and ch not in "，。、；：？！,.;:!?…—-“”‘’（）()《》":
            # The token text should start with this character (or contain it).
            token_text = token["text"]
            pos = token_text.find(ch)
            token_start = origin + token["offset"] / TICKS
            token_span = token["duration"] / TICKS
            if pos >= 0 and len(token_text) > 0:
                n = len(token_text)
                step = token_span / n
                t = token_start + step * pos
                span = step
                words.append({"ch": ch, "t": round(t, 3), "span": round(span, 3)})
                last_end = max(last_end, t + span)
                if pos == n - 1:
                    boundary_index += 1
                cursor += 1
                continue
        # Punctuation / whitespace / unmatched: glue to the previous real token end.
        span = 0.12 if ch in "，。、；：？！,.;:!?" else 0.04
        words.append({"ch": ch, "t": round(last_end, 3), "span": round(span, 3)})
        cursor += 1
    # Ensure a matched multi-char token advances the boundary index.
    return words


def read_cues(manifest_path: str) -> list[dict]:
    """Read caption cues from the film manifest (single source of truth)."""
    with open(manifest_path, "r", encoding="utf-8") as handle:
        manifest = json.load(handle)
    cues = (manifest.get("timeline") or {}).get("cues") or []
    if not cues:
        die("no timeline.cues in " + manifest_path)
    return cues


def resolve_film_dir(root: str, manifest_arg: str) -> str:
    """Find the film directory that owns this voice script."""
    if manifest_arg:
        path = os.path.abspath(manifest_arg)
        if os.path.isdir(path):
            return path
        return os.path.dirname(path)
    root = os.path.abspath(root)
    if os.path.exists(os.path.join(root, "film.manifest.json")):
        return root
    # stageVoice may pass the script's own folder; scan the films in codefilm/.
    codefilm = os.path.join(PROJECT_ROOT, "codefilm")
    script_abs = os.path.abspath(__file__).replace("\\", "/")
    if os.path.isdir(codefilm):
        for name in sorted(os.listdir(codefilm)):
            candidate = os.path.join(codefilm, name, "film.manifest.json")
            if not os.path.exists(candidate):
                continue
            try:
                with open(candidate, "r", encoding="utf-8") as handle:
                    data = json.load(handle)
            except (OSError, ValueError):
                continue
            voice = (data.get("audio") or {}).get("voice") or ""
            if os.path.abspath(os.path.join(PROJECT_ROOT, voice)).replace("\\", "/") == script_abs:
                return os.path.dirname(candidate)
    die("could not find a film.manifest.json using tools/tts_voiceover.py (pass --manifest)")


def synth_all(items: list[dict], voice: str, work_dir: str) -> None:
    """Synthesize every line once, sequentially (small, predictable, retryable)."""
    for item in items:
        audio, boundaries = synthesize(item["text"], voice, item["rate"])
        with open(item["mp3"], "wb") as handle:
            handle.write(audio)
        item["boundaries"] = boundaries


def film_mode(root: str, manifest_arg: str, voice: str, base_rate: int) -> int:
    film_dir = resolve_film_dir(root, manifest_arg)
    manifest_path = os.path.join(film_dir, "film.manifest.json")
    if not os.path.exists(manifest_path):
        manifest_path = os.path.abspath(manifest_arg) if manifest_arg.endswith(".json") else ""
    if not manifest_path or not os.path.exists(manifest_path):
        die("film.manifest.json not found in " + film_dir)
    cues = read_cues(manifest_path)
    ffmpeg = find_ffmpeg()
    audio_dir = os.path.join(film_dir, "audio")
    work_dir = os.path.join(audio_dir, "parts")
    os.makedirs(work_dir, exist_ok=True)

    planned = []
    for index, cue in enumerate(cues):
        planned.append({
            "index": index,
            "text": cue["text"],
            "at": float(cue["at"]),
            "until": float(cue["until"]),
            "rate": base_rate,
            "mp3": os.path.join(work_dir, "line_%d.mp3" % index),
            "wav": os.path.join(work_dir, "line_%d.wav" % index),
        })

    for attempt in range(8):
        synth_all(planned, voice, work_dir)
        too_long = False
        for item in planned:
            to_wav(item["mp3"], item["wav"], ffmpeg)
            item["duration"] = round(probe_duration(item["mp3"], ffmpeg), 3)
            window = item["until"] - item["at"]
            if item["duration"] > window - MIN_TAIL:
                too_long = True
                if item["rate"] < MAX_RATE:
                    item["rate"] = min(MAX_RATE, item["rate"] + RATE_STEP)
                else:
                    die("line %d still overruns its %.2fs window at %s: %s"
                        % (item["index"], window, format_rate(item["rate"]), item["text"]))
        if not too_long:
            break

    lines = []
    for item in planned:
        window = item["until"] - item["at"]
        start = item["at"] + max(0.12, (window - item["duration"]) / 2.0)
        end = start + item["duration"]
        lines.append({
            "text": item["text"],
            "start": round(start, 3),
            "end": round(end, 3),
            "duration": item["duration"],
            "rate": format_rate(item["rate"]),
            "words": align_words(item["text"], item["boundaries"], start),
        })

    assets = os.path.join(film_dir, "assets")
    os.makedirs(assets, exist_ok=True)
    payload = {
        "voice": voice,
        "source": "edge-tts (Microsoft Edge neural voice)",
        "baseRate": format_rate(base_rate),
        "lines": lines,
    }
    out_json = os.path.join(assets, "narration.json")
    with open(out_json, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")

    # Mix every line onto one 48 kHz mono track at its cue time.
    command = [ffmpeg, "-y", "-loglevel", "error"]
    for item in planned:
        command += ["-i", item["wav"]]
    graph = []
    for index, line in enumerate(lines):
        delay = int(round(line["start"] * 1000))
        graph.append("[%d]adelay=%d|%d,volume=1.0[a%d]" % (index, delay, delay, index))
    graph.append("".join("[a%d]" % i for i in range(len(planned)))
                  + "amix=inputs=%d:duration=longest:normalize=0[n]" % len(planned))
    out_wav = os.path.join(audio_dir, "narration.wav")
    command += ["-filter_complex", ";".join(graph), "-map", "[n]", "-ac", "1", "-ar", "48000", out_wav]
    result = subprocess.run(command, capture_output=True)
    if result.returncode:
        die("mix failed: " + result.stderr.decode("utf-8", "replace")[-300:])

    print("voice=%s lines=%d" % (voice, len(lines)))
    for line in lines:
        first = line["words"][0]["t"] if line["words"] else line["start"]
        print("  %.2f-%.2f  %s  (%.2fs, rate %s, first glyph %.2fs)"
              % (line["start"], line["end"], line["text"], line["duration"], line["rate"], first))
    print(out_json)
    print(out_wav)
    return 0


def sample_mode(args) -> int:
    """One-shot synthesis: --text/--out for listening samples."""
    if not args.text or not args.out:
        die("sample mode needs --text and --out")
    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    audio, boundaries = synthesize(args.text, args.voice, args.rate)
    with open(out, "wb") as handle:
        handle.write(audio)
    print("sample -> %s  (%d bytes, %d word boundaries)"
          % (out, len(audio), len(boundaries)))
    if args.timing:
        ffmpeg = find_ffmpeg()
        duration = probe_duration(out, ffmpeg)
        payload = {
            "voice": args.voice,
            "rate": format_rate(args.rate),
            "text": args.text,
            "duration": duration,
            "words": align_words(args.text, boundaries, 0.0),
            "boundaries": [
                {"text": b["text"], "t": round(b["offset"] / TICKS, 3),
                 "span": round(b["duration"] / TICKS, 3)} for b in boundaries
            ],
        }
        with open(os.path.abspath(args.timing), "w", encoding="utf-8", newline="\n") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=1)
            handle.write("\n")
        print("timing -> " + os.path.abspath(args.timing))
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="edge-tts voiceover with real word timings")
    parser.add_argument("--root", default=SCRIPT_DIR, help="film directory (stageVoice passes it)")
    parser.add_argument("--manifest", default="", help="film.manifest.json or its folder")
    parser.add_argument("--voice", default=os.environ.get("FF_TTS_VOICE", DEFAULT_VOICE),
                        choices=list(VOICES))
    parser.add_argument("--rate", type=int, default=int(os.environ.get("FF_TTS_RATE", DEFAULT_RATE)),
                        help="base rate percent, e.g. 0 or -4 for a calmer read")
    parser.add_argument("--text", default="", help="sample mode text")
    parser.add_argument("--out", default="", help="sample mode output mp3")
    parser.add_argument("--timing", default="", help="sample mode word-timing json")
    args = parser.parse_args(argv)
    ensure_edge_tts()
    if args.text:
        return sample_mode(args)
    return film_mode(args.root, args.manifest, args.voice, args.rate)


if __name__ == "__main__":
    raise SystemExit(main())
