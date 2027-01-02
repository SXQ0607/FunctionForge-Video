"""Ambient bed + narration mix for labor_shot_lab.

Same contract as the dawn film's make_audio.py: the mix stage runs it with
--video <encoded mp4>, it synthesises a procedural bed with ffmpeg lavfi
filters (no samples, no licence), mixes audio/narration.wav (written by
tools/tts_voiceover.py) on top, and muxes the result back into the mp4.

Usage:
    python codefilm/labor_shot_lab/make_audio.py --video codefilm/labor_shot_lab/labor_shot_lab.mp4
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess


def find_ffmpeg() -> str:
    """Locate a local ffmpeg build: PATH first, then the imageio_ffmpeg wheel."""
    found = shutil.which("ffmpeg")
    if found:
        return found
    roots = [
        os.path.join(os.environ.get("APPDATA", ""), "Python"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "Python"),
    ]
    for root in roots:
        for base, dirs, files in os.walk(root):
            for name in files:
                if name.lower().startswith("ffmpeg") and name.lower().endswith(".exe"):
                    return os.path.join(base, name)
            dirs[:] = [d for d in dirs if d != "node_modules"]
    raise SystemExit("ffmpeg not found on this machine")


FF = find_ffmpeg()
DURATION = 16.0


def build_filter():
    """Low museum-room drone + soft air, kept far under the voice."""
    inputs = [
        "-f", "lavfi", "-i", "sine=frequency=55:duration=%g:sample_rate=48000" % DURATION,
        "-f", "lavfi", "-i", "sine=frequency=82.41:duration=%g:sample_rate=48000" % DURATION,
        "-f", "lavfi", "-i", "anoisesrc=color=brown:duration=%g:sample_rate=48000:amplitude=0.6" % DURATION,
        "-f", "lavfi", "-i", "sine=frequency=220:duration=%g:sample_rate=48000" % DURATION,
        "-f", "lavfi", "-i", "sine=frequency=329.63:duration=%g:sample_rate=48000" % DURATION,
    ]
    parts = [
        "[0]volume=0.06,tremolo=f=0.10:d=0.35[a0]",
        "[1]volume=0.04,tremolo=f=0.15:d=0.3[a1]",
        "[2]lowpass=f=620,highpass=f=70,volume=0.04,afade=t=in:st=0:d=2.5,afade=t=out:st=13:d=3[a2]",
        "[3]volume=0.012,tremolo=f=0.10:d=0.6,afade=t=in:st=2:d=3,afade=t=out:st=12:d=3.5[a3]",
        "[4]volume=0.009,tremolo=f=0.11:d=0.7,afade=t=in:st=4:d=3,afade=t=out:st=12:d=3.5[a4]",
    ]
    graph = (
        "[a0][a1][a2][a3][a4]amix=inputs=5:duration=longest:normalize=0,"
        "afade=t=in:st=0:d=1.8,afade=t=out:st=%.1f:d=1.8,alimiter=limit=0.92[out]" % (DURATION - 1.8)
    )
    return inputs, ";".join(parts + [graph])


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="build the bed and mux it into the film")
    parser.add_argument("--video", required=True, help="silent mp4")
    parser.add_argument("--out", default=None, help="final mp4, defaults to the video path")
    args = parser.parse_args(argv)

    video = os.path.abspath(args.video)
    out = os.path.abspath(args.out) if args.out else video
    wav = os.path.join(os.path.dirname(video), "audio", "bed.wav")
    os.makedirs(os.path.dirname(wav), exist_ok=True)

    inputs, graph = build_filter()
    synth = [FF, "-y"] + inputs + [
        "-filter_complex", graph, "-map", "[out]",
        "-t", str(DURATION), "-ac", "2", "-ar", "48000", wav,
    ]
    result = subprocess.run(synth, capture_output=True)
    if result.returncode:
        print(result.stderr.decode("utf-8", "replace")[-1200:])
        return result.returncode
    print("bed ->", wav, round(os.path.getsize(wav) / 1048576.0, 2), "MB")

    tmp = out + ".mux.mp4"
    voice = os.path.join(os.path.dirname(wav), "narration.wav")
    if os.path.exists(voice):
        mix_inputs = ["-i", wav, "-i", voice]
        mix_graph = ("[0]volume=0.42[bed];[1]volume=1.35,highpass=f=90,lowpass=f=9500[vo];"
                     "[bed][vo]amix=inputs=2:duration=first:normalize=0[mix]")
    else:
        mix_inputs = ["-i", wav]
        mix_graph = "[0]anull[mix]"
    tmp_wav = os.path.join(os.path.dirname(wav), "final.wav")
    mix_cmd = [FF, "-y", "-loglevel", "error"] + mix_inputs + [
        "-filter_complex", mix_graph, "-map", "[mix]",
        "-ac", "2", "-ar", "48000", tmp_wav]
    result = subprocess.run(mix_cmd, capture_output=True)
    if result.returncode:
        print(result.stderr.decode("utf-8", "replace")[-1200:])
        return result.returncode

    mux = [FF, "-y", "-i", video, "-i", tmp_wav, "-c:v", "copy",
           "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", tmp]
    result = subprocess.run(mux, capture_output=True)
    if result.returncode:
        print(result.stderr.decode("utf-8", "replace")[-1200:])
        return result.returncode
    os.replace(tmp, out)
    print("mux ->", out, round(os.path.getsize(out) / 1048576.0, 2), "MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
