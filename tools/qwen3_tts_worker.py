# -*- coding: utf-8 -*-
"""Qwen3-TTS local offline GPU worker (runs inside D:\\models\\qwen3_tts_env Python 3.11/3.12 venv).
Reads a job JSON file: {"model_dir": "...", "segments": [{"text", "speaker", "instruct", "wav"}]}.
Writes result JSON next to job file as job.result.json with per-segment durations and sample rate.
100% local offline inference; never calls any cloud API.
"""
import argparse
import json
import os
import time


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True, help="Path to job JSON")
    args = ap.parse_args()

    job_path = os.path.abspath(args.job)
    with open(job_path, "r", encoding="utf-8") as f:
        job = json.load(f)

    model_dir = job.get("model_dir") or r"D:\models\tts\Qwen3-TTS-0.6B-CustomVoice"
    segments = job.get("segments") or []
    if not segments:
        raise ValueError("segments must be non-empty")

    import torch
    import soundfile as sf
    from qwen_tts import Qwen3TTSModel

    t0 = time.time()
    model = Qwen3TTSModel.from_pretrained(model_dir, device_map="cuda:0", dtype=torch.bfloat16)
    load_sec = round(time.time() - t0, 2)

    results = []
    for idx, seg in enumerate(segments):
        text = seg["text"]
        speaker = seg["speaker"]
        instruct = seg.get("instruct") or ""
        wav_path = os.path.abspath(seg["wav"])
        os.makedirs(os.path.dirname(wav_path), exist_ok=True)
        ts = time.time()
        wavs, sr = model.generate_custom_voice(
            text=text, language="Chinese", speaker=speaker, instruct=instruct
        )
        sf.write(wav_path, wavs[0], sr)
        import wave
        with wave.open(wav_path, "rb") as wf:
            dur = wf.getnframes() / float(wf.getframerate())
        results.append({
            "index": idx,
            "text": text,
            "speaker": speaker,
            "wav": wav_path,
            "sr": sr,
            "duration_sec": round(dur, 4),
            "gen_cost_sec": round(time.time() - ts, 2),
        })
        print(f"[worker] generated {idx + 1}/{len(segments)} dur={dur:.2f}s sr={sr}", flush=True)

    res_path = job_path + ".result.json"
    with open(res_path, "w", encoding="utf-8") as f:
        json.dump({"ok": True, "load_sec": load_sec, "sr": results[0]["sr"], "segments": results}, f, ensure_ascii=False, indent=2)
    print("RESULT_JSON=" + res_path, flush=True)


if __name__ == "__main__":
    main()
