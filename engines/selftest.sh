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
# Arabic speech with SILMA, offline as on the live site: speak, then hear it back.
if [ -x "$DIR/silma-venv/bin/python" ]; then
  printf 'مرحبا بكم في منصة نجم للذكاء الاصطناعي.\n' > "$T/silma.txt"
  v=$(date +%s)
  HF_HUB_OFFLINE=1 HF_HOME="$DIR/silma-cache/hf" CACHED_PATH_CACHE_ROOT="$DIR/silma-cache/cached_path" NAJEM_SILMA_CACHE="$DIR/silma-cache/hub" \
    "$DIR/silma-venv/bin/python" "$DIR/speak_silma.py" --text-file "$T/silma.txt" --output "$T/silma.wav" \
    --ref-audio "$DIR/voices/silma-ref.wav" --ref-text "$DIR/voices/silma-ref.txt" > /dev/null 2> "$T/silma.log" || true
  w=$(date +%s)
  echo "$((w-v))" > "$T/silma.seconds"
  [ -s "$T/silma.wav" ] && "$PY" "$DIR/transcribe.py" --input "$T/silma.wav" --output "$T/silma.json" --models-dir "$DIR/models" --language ar > /dev/null
fi
# Result files: a short Arabic report with a table, in each of the four formats.
if [ -x "$DIR/export-venv/bin/python" ] && [ -f "$DIR/export.py" ]; then
  cat > "$T/export.json" <<'JSON'
{"title": "اختبار ملفات نجم", "subtitle": "فحص المحرك", "date": "", "markdown": "## الملخص\nهذا **اختبار** لملفات النتائج.\n\n| البند | المبلغ |\n|---|---|\n| الأول | 1,200 |\n\n- نقطة أولى\n- نقطة ثانية"}
JSON
  for f in pdf docx pptx xlsx; do
    "$DIR/export-venv/bin/python" "$DIR/export.py" --input "$T/export.json" --format "$f" --output "$T/export.$f" --assets "$DIR/assets" > /dev/null 2>> "$T/export.log" || true
  done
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
if os.path.exists(f"{t}/silma.json"):
    heard_ar = json.load(open(f"{t}/silma.json", encoding="utf-8"))["text"]
    out["speech_ar"] = "نجم" in heard_ar and "منصة" in heard_ar
    out["speech_ar_heard"] = heard_ar
    out["speech_ar_seconds"] = int(open(f"{t}/silma.seconds").read().strip())
else:
    out["speech_ar"] = False
# Each file must exist and be what it claims: a PDF header, or an Office zip with its main part.
import zipfile
parts = {"docx": "word/document.xml", "pptx": "ppt/presentation.xml", "xlsx": "xl/workbook.xml"}
ok = os.path.exists(f"{t}/export.pdf") and open(f"{t}/export.pdf", "rb").read(5) == b"%PDF-"
for ext, part in parts.items():
    path = f"{t}/export.{ext}"
    ok = ok and os.path.exists(path) and zipfile.is_zipfile(path) and part in zipfile.ZipFile(path).namelist()
out["export"] = bool(ok)
json.dump(out, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False)
print(json.dumps(out, ensure_ascii=False))
PY
