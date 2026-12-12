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
cat > "$DIR/env" <<ENV
NAJEM_ENGINES_DIR=$DIR
NAJEM_ENGINES_PYTHON=$DIR/venv/bin/python
ENV
echo "Engines installed in $DIR. Run engines/selftest.sh $DIR before turning them on."
