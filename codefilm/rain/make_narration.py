"""Build a word-level narration track with the local Windows voice.

No cloud, no paid TTS: System.Speech renders each line to a wav, the script
measures the real duration, and if a line does not fit its caption window it is
re-rendered faster until it does. The per-character timestamps are then spread
across the measured span, with punctuation weighted heavier so the pauses land
where a speaker would breathe.

The caption text and its window come from the film's own timeline module, so
picture, subtitle and voice share one source of truth.

Usage:
    python codefilm/v5/make_narration.py
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import wave

FF = os.path.join(
    os.environ.get("APPDATA", ""), "Python", "Python310", "site-packages",
    "imageio_ffmpeg", "binaries", "ffmpeg-win-x86_64-v7.1.exe",
)
VOICE = "Microsoft Huihui Desktop"
PAUSE = "，。、；：？！,.;:!?"
WEIGHT = 2.6


def read_cues(timeline_path: str) -> list[dict]:
    """Read the caption cues from the film manifest (the single source of truth)."""
    if timeline_path.endswith(".json"):
        manifest = json.load(open(timeline_path, "r", encoding="utf-8"))
        cues = (manifest.get("timeline") or {}).get("cues") or []
        if not cues:
            raise SystemExit("no cues in " + timeline_path)
        return cues
    text = open(timeline_path, "r", encoding="utf-8").read()
    block = re.search(r"export const CUES = \[(.*?)\];", text, re.S)
    if not block:
        raise SystemExit("no CUES block in " + timeline_path)
    cues = []
    for match in re.finditer(r"\{\s*at:\s*([0-9.]+),\s*until:\s*([0-9.]+),\s*text:\s*'([^']*)'\s*\}", block.group(1)):
        cues.append({
            "at": float(match.group(1)),
            "until": float(match.group(2)),
            "text": match.group(3),
        })
    if not cues:
        raise SystemExit("no cues parsed from " + timeline_path)
    return cues


def synth(lines: list[dict], work_dir: str) -> None:
    """Render every line to a wav with the local voice."""
    os.makedirs(work_dir, exist_ok=True)
    script_path = os.path.join(work_dir, "speak.ps1")
    payload = json.dumps(lines, ensure_ascii=False)
    ps = f"""$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$items = ConvertFrom-Json @'
{payload}
'@
foreach ($item in $items) {{
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $synth.SelectVoice('{VOICE}')
  $synth.Rate = [int]$item.rate
  $synth.Volume = 100
  $synth.SetOutputToWaveFile($item.out)
  $synth.Speak($item.text)
  $synth.SetOutputToNull()
  $synth.Dispose()
}}
"""
    # PowerShell 5.1 reads .ps1 as ANSI unless the file carries a UTF-8 BOM.
    with open(script_path, "w", encoding="utf-8-sig", newline="\r\n") as handle:
        handle.write(ps)
    result = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script_path],
        capture_output=True,
    )
    if result.returncode:
        print(result.stdout.decode("utf-8", "replace")[-800:])
        print(result.stderr.decode("utf-8", "replace")[-800:])
        raise SystemExit("speech synthesis failed")


def to_wav(path: str) -> float:
    """Convert a rendered wav to 48 kHz mono and return its duration."""
    target = path.replace(".raw.wav", ".wav")
    subprocess.run(
        [FF, "-y", "-loglevel", "error", "-i", path, "-ac", "1", "-ar", "48000", target],
        capture_output=True,
    )
    with wave.open(target, "rb") as handle:
        return handle.getnframes() / float(handle.getframerate())


def word_times(text: str, start: float, end: float) -> list[dict]:
    """Spread the measured span across the characters of one line."""
    weights = [WEIGHT if ch in PAUSE else 1.0 for ch in text]
    total = sum(weights)
    words = []
    cursor = start
    for ch, weight in zip(text, weights):
        span = (end - start) * (weight / total)
        words.append({"ch": ch, "t": round(cursor, 3), "span": round(span, 3)})
        cursor += span
    return words


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="build the local narration track")
    parser.add_argument("--root", default=os.path.dirname(os.path.abspath(__file__)))
    args = parser.parse_args(argv)
    root = args.root
    timeline = os.path.join(root, "film.manifest.json")
    if not os.path.exists(timeline):
        timeline = os.path.join(root, "src", "timeline.js")
    work = os.path.join(root, "audio", "parts")
    cues = read_cues(timeline)

    planned = []
    for index, cue in enumerate(cues):
        planned.append({
            "index": index,
            "text": cue["text"],
            "at": cue["at"],
            "until": cue["until"],
            "out": os.path.join(work, "line_%d.raw.wav" % index),
            "rate": -1,
        })

    for attempt in range(6):
        synth(planned, work)
        too_long = False
        for item in planned:
            duration = to_wav(item["out"])
            item["duration"] = round(duration, 3)
            window = item["until"] - item["at"]
            if duration > window - 0.35:
                too_long = True
                if item["rate"] < 4:
                    item["rate"] += 2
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
            "words": word_times(item["text"], start, end),
        })

    assets = os.path.join(root, "assets")
    os.makedirs(assets, exist_ok=True)
    manifest = {"voice": VOICE, "source": "System.Speech (Windows local)", "lines": lines}
    out_json = os.path.join(assets, "narration.json")
    with open(out_json, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(manifest, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")

    wavs = []
    delays = []
    for index, item in enumerate(planned):
        wavs += ["-i", item["out"].replace(".raw.wav", ".wav")]
        delays.append("[%d]adelay=%d|%d,volume=1.0[a%d]" % (
            index, int(round(lines[index]["start"] * 1000)),
            int(round(lines[index]["start"] * 1000)), index))
    out_wav = os.path.join(root, "audio", "narration.wav")
    command = [FF, "-y", "-loglevel", "error"]
    for wav in wavs:
        command.append(wav)
    graph = ";".join(delays)
    graph += ";" + "".join("[a%d]" % i for i in range(len(planned)))
    graph += "amix=inputs=%d:duration=longest:normalize=0[n]" % len(planned)
    command += ["-filter_complex", graph, "-map", "[n]", "-ac", "1", "-ar", "48000", out_wav]
    subprocess.run(command, capture_output=True)

    print("lines=%d" % len(lines))
    for line in lines:
        print("  %.2f-%.2f  %s  (%.2fs)" % (line["start"], line["end"], line["text"], line["duration"]))
    print(out_json)
    print(out_wav)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
