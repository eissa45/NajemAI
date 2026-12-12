"""Najem Arabic speech engine: SILMA TTS (separate process; CPU, or the GPU when there is one).

SILMA TTS weights are Apache-2.0 and its code MIT (both allow commercial use); its Arabic
diacritizer CATT is Apache-2.0. The voice comes from a short reference recording
(--ref-audio, with its text in --ref-text). Use a voice whose owner agreed to it.

Reads UTF-8 text from a file, speaks it paragraph by paragraph and writes one 16-bit WAV.
Prints {"progress": x} lines while it works. Runs offline once install.sh has cached the models.
"""
import argparse
import json
import os
import sys
import time


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--text-file", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--ref-audio", required=True)
    p.add_argument("--ref-text", required=True, help="file with the words spoken in --ref-audio")
    p.add_argument("--rate", type=float, default=1.0, help="speed: 0.5 to 2.0")
    p.add_argument("--cache", default=os.environ.get("NAJEM_SILMA_CACHE"))
    a = p.parse_args()

    import numpy as np
    import soundfile as sf
    import torch

    threads = int(os.environ.get("NAJEM_ENGINE_THREADS", "4"))
    torch.set_num_threads(max(1, threads))

    with open(a.text_file, encoding="utf-8") as f:
        paragraphs = [x.strip() for x in f.read().split("\n") if x.strip()]
    if not paragraphs:
        print(json.dumps({"error": "empty"}), file=sys.stderr)
        return 3
    with open(a.ref_text, encoding="utf-8") as f:
        ref_text = f.read().strip()

    started = time.time()
    from silma_tts.api import SilmaTTS

    # SILMA prints its own progress and normalised text; keep stdout for our JSON lines only.
    real_stdout = sys.stdout
    sys.stdout = sys.stderr
    try:
        tts = SilmaTTS(hf_cache_dir=a.cache)
        pieces, rate = [], None
        speed = max(0.5, min(2.0, a.rate))
        for i, para in enumerate(paragraphs):
            # A fixed seed keeps the same delivery for the same text.
            wav, sr, _ = tts.infer(ref_file=a.ref_audio, ref_text=ref_text, gen_text=para, seed=7, speed=speed)
            rate = sr
            pieces.append(np.asarray(wav, dtype=np.float32))
            pieces.append(np.zeros(int(sr * 0.35), dtype=np.float32))  # a short pause between paragraphs
            print(json.dumps({"progress": round((i + 1) / len(paragraphs), 3)}), file=real_stdout, flush=True)
    finally:
        sys.stdout = real_stdout

    audio = np.concatenate(pieces)
    tmp = a.output + ".part"
    sf.write(tmp, audio, rate, subtype="PCM_16", format="WAV")
    os.replace(tmp, a.output)
    print(json.dumps({"done": True, "duration": round(len(audio) / rate, 2), "sample_rate": rate,
                      "seconds": round(time.time() - started, 1)}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
