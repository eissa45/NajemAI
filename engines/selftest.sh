#!/usr/bin/env bash
# Runs both engines on real input and writes <dir>/verified.json only after they ran.
# Laravel offers an engine to users only when this file says it passed.
# Speech is checked with the licence-cleared English voice (LJ Speech, public domain); the
# transcription engine must hear back what was spoken. If the Arabic voice file is present, an
# Arabic round trip is run as well and reported (that voice stays off unless the owner allows it).
set -euo pipefail
DIR="${1:?usage: selftest.sh <dir>}"
PY="$DIR/venv/bin/python"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
printf 'Welcome to the Najem platform. This is a test of speech and transcription.\n' > "$T/en.txt"
s=$(date +%s)
"$PY" "$DIR/speak.py" --text-file "$T/en.txt" --voice "$DIR/voices/en_US-ljspeech-medium.onnx" --output "$T/en.wav" > "$T/speak.log"
t=$(date +%s)
"$PY" "$DIR/transcribe.py" --input "$T/en.wav" --output "$T/en.json" --models-dir "$DIR/models" --language en > /dev/null
u=$(date +%s)
if [ -s "$DIR/voices/ar_JO-kareem-medium.onnx" ]; then
  printf 'مرحبا بكم في منصة نجم. هذا اختبار للصوت والتفريغ.\n' > "$T/ar.txt"
  "$PY" "$DIR/speak.py" --text-file "$T/ar.txt" --voice "$DIR/voices/ar_JO-kareem-medium.onnx" --output "$T/ar.wav" > /dev/null
  "$PY" "$DIR/transcribe.py" --input "$T/ar.wav" --output "$T/ar.json" --models-dir "$DIR/models" --language ar > /dev/null
fi
"$PY" - "$T" "$DIR/verified.json" "$((t-s))" "$((u-t))" <<'PY'
import json, os, sys
t = sys.argv[1]
en = json.load(open(f"{t}/en.json", encoding="utf-8"))["text"]
heard = "test" in en.lower() and "transcription" in en.lower()
out = {"speech": os.path.getsize(f"{t}/en.wav") > 44 and heard, "transcription": heard, "heard": en,
       "speak_seconds": int(sys.argv[3]), "transcribe_seconds": int(sys.argv[4])}
if os.path.exists(f"{t}/ar.json"):
    ar = json.load(open(f"{t}/ar.json", encoding="utf-8"))["text"]
    out["arabic_heard"] = ar
    out["arabic_matched"] = "نجم" in ar
json.dump(out, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False)
print(json.dumps(out, ensure_ascii=False))
PY
