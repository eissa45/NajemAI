"""Najem transcription engine: faster-whisper (MIT) on the server's CPU.

Reads an audio or video file, writes JSON: language, duration, text, segments with times.
Runs as a separate process started by Laravel's job runner; no network once the model is local.
"""
import argparse
import json
import os
import sys
import time


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--model", default=os.environ.get("NAJEM_WHISPER_MODEL", "large-v3-turbo"))
    p.add_argument("--models-dir", default=os.environ.get("NAJEM_ENGINE_MODELS"))
    p.add_argument("--language", default="auto")
    p.add_argument("--threads", type=int, default=int(os.environ.get("NAJEM_ENGINE_THREADS", "4")))
    p.add_argument("--max-seconds", type=float, default=7200)
    a = p.parse_args()

    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    from faster_whisper import WhisperModel

    started = time.time()
    model = WhisperModel(a.model, device="cpu", compute_type="int8", cpu_threads=a.threads, download_root=a.models_dir)
    segments, info = model.transcribe(
        a.input,
        language=None if a.language == "auto" else a.language,
        vad_filter=True,
        beam_size=5,
        condition_on_previous_text=False,
    )
    if info.duration > a.max_seconds:
        print(json.dumps({"error": "too_long", "duration": info.duration}), file=sys.stderr)
        return 3
    out = []
    for s in segments:
        out.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()})
        # Progress for the job runner: seconds of audio done.
        print(json.dumps({"progress": round(s.end / max(info.duration, 0.01), 3)}), flush=True)
    result = {
        "language": info.language,
        "language_probability": round(info.language_probability, 3),
        "duration": round(info.duration, 2),
        "text": "\n".join(s["text"] for s in out if s["text"]),
        "segments": out,
        "engine": "faster-whisper",
        "model": a.model,
        "seconds": round(time.time() - started, 1),
    }
    tmp = a.output + ".part"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False)
    os.replace(tmp, a.output)
    return 0


if __name__ == "__main__":
    sys.exit(main())
