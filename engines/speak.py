"""Najem speech engine: Piper (separate process) on the server's CPU.

Reads UTF-8 text from a file and writes a 16-bit WAV with the chosen voice. Long text is spoken
paragraph by paragraph into one file. No network: the voice model is a local .onnx file.
"""
import argparse
import json
import os
import sys
import time
import wave


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--text-file", required=True)
    p.add_argument("--voice", required=True, help="path to the voice .onnx (its .onnx.json beside it)")
    p.add_argument("--output", required=True)
    p.add_argument("--rate", type=float, default=1.0, help="speed: 0.5 to 2.0")
    a = p.parse_args()

    from piper import PiperVoice, SynthesisConfig

    started = time.time()
    voice = PiperVoice.load(a.voice)
    with open(a.text_file, encoding="utf-8") as f:
        paragraphs = [x.strip() for x in f.read().split("\n") if x.strip()]
    if not paragraphs:
        print(json.dumps({"error": "empty"}), file=sys.stderr)
        return 3
    config = SynthesisConfig(length_scale=1.0 / max(0.5, min(2.0, a.rate)))
    tmp = a.output + ".part"
    frames = 0
    with wave.open(tmp, "wb") as w:
        first = True
        for i, para in enumerate(paragraphs):
            for chunk in voice.synthesize(para, syn_config=config):
                if first:
                    w.setnchannels(chunk.sample_channels)
                    w.setsampwidth(chunk.sample_width)
                    w.setframerate(chunk.sample_rate)
                    first = False
                w.writeframes(chunk.audio_int16_bytes)
                frames += len(chunk.audio_int16_bytes) // chunk.sample_width
            # A short pause between paragraphs.
            if not first:
                w.writeframes(b"\x00\x00" * int(voice.config.sample_rate * 0.35))
                frames += int(voice.config.sample_rate * 0.35)
            print(json.dumps({"progress": round((i + 1) / len(paragraphs), 3)}), flush=True)
    os.replace(tmp, a.output)
    print(json.dumps({"done": True, "duration": round(frames / voice.config.sample_rate, 2), "seconds": round(time.time() - started, 1)}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
