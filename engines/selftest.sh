#!/usr/bin/env bash
# Runs both engines on real input and writes <dir>/verified.json only if both succeed.
# Laravel offers an engine to users only when this file says it passed.
set -euo pipefail
DIR="${1:?usage: selftest.sh <dir>}"
PY="$DIR/venv/bin/python"
T="$(mktemp -d)"
printf 'مرحبا بكم في منصة نجم. هذا اختبار للصوت والتفريغ.\n' > "$T/ar.txt"
s=$(date +%s)
"$PY" "$DIR/speak.py" --text-file "$T/ar.txt" --voice "$DIR/voices/ar_JO-kareem-medium.onnx" --output "$T/ar.wav" > "$T/speak.log"
t=$(date +%s)
"$PY" "$DIR/transcribe.py" --input "$T/ar.wav" --output "$T/ar.json" --models-dir "$DIR/models" --language ar > /dev/null
u=$(date +%s)
"$PY" - "$T/ar.json" "$DIR/verified.json" "$((t-s))" "$((u-t))" <<'PY'
import json, sys
r = json.load(open(sys.argv[1], encoding="utf-8"))
ok = "نجم" in r["text"] or "نجمة" in r["text"]
json.dump({"speech": True, "transcription": bool(r["text"]), "heard": r["text"], "matched_word": ok,
           "speak_seconds": int(sys.argv[3]), "transcribe_seconds": int(sys.argv[4])},
          open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False)
print(open(sys.argv[2], encoding="utf-8").read())
PY
rm -rf "$T"
