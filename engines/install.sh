#!/usr/bin/env bash
# Najem local engines (CPU): transcription (faster-whisper) and speech (Piper).
# Usage: engines/install.sh <dir>   e.g. /srv/najem-prod/engines on the server.
# Free, open-source; downloads the models once, then runs offline. Writes <dir>/env for Laravel.
set -euo pipefail
DIR="${1:?usage: install.sh <dir>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$DIR/models" "$DIR/voices"
if [ ! -x "$DIR/venv/bin/pip" ]; then
  # Works without the python3-venv package: an empty venv, then pip from PyPA.
  python3 -m venv "$DIR/venv" 2>/dev/null || { rm -rf "$DIR/venv"; python3 -m venv --without-pip "$DIR/venv"; curl -fsSL https://bootstrap.pypa.io/get-pip.py | "$DIR/venv/bin/python" - -q; }
fi
"$DIR/venv/bin/pip" install -q -r "$HERE/requirements.txt"
cp "$HERE/transcribe.py" "$HERE/speak.py" "$DIR/"
# Model weights: Whisper large-v3-turbo in CTranslate2 form (MIT), Piper Arabic and English voices.
HF_HUB_OFFLINE=0 "$DIR/venv/bin/python" - "$DIR/models" <<'PY'
import sys
from faster_whisper import download_model
print(download_model("large-v3-turbo", cache_dir=sys.argv[1]))
PY
fetch() { [ -s "$2" ] || curl -fsSL -o "$2" "$1"; }
V=https://huggingface.co/rhasspy/piper-voices/resolve/main
fetch "$V/ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx" "$DIR/voices/ar_JO-kareem-medium.onnx"
fetch "$V/ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx.json" "$DIR/voices/ar_JO-kareem-medium.onnx.json"
# English: LJ Speech (public domain). Arabic: Kareem, whose data has no published licence, so the
# server keeps it off unless the owner allows it (NAJEM_SPEECH_UNCLEARED_VOICES); see config/najem_engines.php.
fetch "$V/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx" "$DIR/voices/en_US-ljspeech-medium.onnx"
fetch "$V/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json" "$DIR/voices/en_US-ljspeech-medium.onnx.json"

# Arabic speech: SILMA TTS (weights Apache-2.0, code MIT), in its own environment because it pins
# its own numpy and torch. Needs ffmpeg and the Python headers (apt install ffmpeg python3-dev).
# Skip with SKIP_SILMA=1. About 4 GB with PyTorch for the processor.
if [ "${SKIP_SILMA:-0}" != "1" ]; then
  S="$DIR/silma-venv"
  if [ ! -x "$S/bin/pip" ]; then
    python3 -m venv "$S" 2>/dev/null || { rm -rf "$S"; python3 -m venv --without-pip "$S"; curl -fsSL https://bootstrap.pypa.io/get-pip.py | "$S/bin/python" - -q; }
  fi
  CPU=https://download.pytorch.org/whl/cpu
  "$S/bin/pip" install -q torch torchaudio torchvision torchcodec --index-url "$CPU"
  "$S/bin/pip" install -q "silma-tts==1.0.5"
  # silma-tts pulls GPU builds of some torch packages; put the processor builds back.
  "$S/bin/pip" install -q --force-reinstall --no-deps torch torchaudio torchvision torchcodec --index-url "$CPU"
  cp "$HERE/speak_silma.py" "$DIR/"
  # The voice: SILMA's bundled sample until the owner records a consented voice. An existing
  # recording is never overwritten.
  if [ ! -s "$DIR/voices/silma-ref.wav" ]; then
    REF="$("$S/bin/python" -c 'import silma_tts, pathlib; print(next(pathlib.Path(silma_tts.__path__[0]).rglob("ar.ref.24k.wav")))')"
    cp "$REF" "$DIR/voices/silma-ref.wav"
    printf '%s\n' 'ويدقق النظر في القرآن الكريم وسائر الكتب السماوية ويتبع مسالك الرسل العظام عليهم الصلاة والسلام.' > "$DIR/voices/silma-ref.txt"
  fi
  # First run downloads and caches the model, vocoder and diacritizer; later runs are offline.
  mkdir -p "$DIR/silma-cache"
  printf 'مرحبا.\n' > "$DIR/silma-cache/warmup.txt"
  HF_HOME="$DIR/silma-cache/hf" CACHED_PATH_CACHE_ROOT="$DIR/silma-cache/cached_path" NAJEM_SILMA_CACHE="$DIR/silma-cache/hub" \
    "$S/bin/python" "$DIR/speak_silma.py" --text-file "$DIR/silma-cache/warmup.txt" --output "$DIR/silma-cache/warmup.wav" \
    --ref-audio "$DIR/voices/silma-ref.wav" --ref-text "$DIR/voices/silma-ref.txt" > /dev/null
fi

# Result files (PDF, Word, PowerPoint, Excel) for the outputs box and the result emails. All free:
# WeasyPrint (BSD) needs Pango (apt install libpango-1.0-0 libpangoft2-1.0-0); python-docx,
# python-pptx and openpyxl are MIT; the font is IBM Plex Sans Arabic (SIL OFL). Skip with SKIP_EXPORT=1.
if [ "${SKIP_EXPORT:-0}" != "1" ]; then
  X="$DIR/export-venv"
  if [ ! -x "$X/bin/pip" ]; then
    python3 -m venv "$X" 2>/dev/null || { rm -rf "$X"; python3 -m venv --without-pip "$X"; curl -fsSL https://bootstrap.pypa.io/get-pip.py | "$X/bin/python" - -q; }
  fi
  "$X/bin/pip" install -q -r "$HERE/export-requirements.txt"
  mkdir -p "$DIR/assets/fonts"
  cp "$HERE/export.py" "$DIR/"
  cp "$HERE/assets/najem-lockup.png" "$DIR/assets/"
  F=https://github.com/google/fonts/raw/main/ofl/ibmplexsansarabic
  for w in Regular SemiBold Bold; do fetch "$F/IBMPlexSansArabic-$w.ttf" "$DIR/assets/fonts/IBMPlexSansArabic-$w.ttf"; done
  fetch "$F/OFL.txt" "$DIR/assets/fonts/OFL.txt"
fi

cat > "$DIR/env" <<ENV
NAJEM_ENGINES_DIR=$DIR
NAJEM_ENGINES_PYTHON=$DIR/venv/bin/python
NAJEM_SILMA_PYTHON=$DIR/silma-venv/bin/python
NAJEM_EXPORT_PYTHON=$DIR/export-venv/bin/python
ENV
echo "Engines installed in $DIR. Run engines/selftest.sh $DIR before turning them on."
