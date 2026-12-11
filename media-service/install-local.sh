#!/usr/bin/env bash
# Najem media service on the owner's own computer (WSL 2 Ubuntu with an 8 GB+ NVIDIA card).
# Run inside WSL as the user that will run the service:  bash install-local.sh
# Downloads about 60 GB once (no account or token needed: none of these repositories is gated).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
M="${NAJEM_MEDIA_HOME:-$HOME/najem-media}"
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
mkdir -p "$M/models" "$M/data"
cd "$M"
if [ ! -x venv/bin/pip ]; then
  python3 -m venv --without-pip venv
  curl -sS https://bootstrap.pypa.io/get-pip.py -o /tmp/get-pip.py && venv/bin/python /tmp/get-pip.py -q
fi
venv/bin/pip install -q -r "$HERE/requirements-local.txt"
venv/bin/pip uninstall -y -q kernels 2>/dev/null || true
H=venv/bin/huggingface-cli
$H download Tongyi-MAI/Z-Image-Turbo --local-dir models/Z-Image-Turbo --exclude "assets/*"
$H download Lightricks/LTX-Video ltxv-2b-0.9.8-distilled.safetensors LTX-Video-Open-Weights-License-0.X.txt --local-dir models/LTX-Video
$H download Lightricks/LTX-Video-0.9.5 --local-dir models/LTX-Video-0.9.5-base \
  --include "text_encoder/*" "tokenizer/*" "scheduler/*" "model_index.json" "transformer/config.json" "vae/config.json"
[ -f "$M/env" ] || printf 'NAJEM_MEDIA_TOKEN=%s\nNAJEM_MEDIA_PROFILE=local\nNAJEM_MEDIA_DATA=%s\nNAJEM_MEDIA_MODELS=%s\n' \
  "$(head -c 32 /dev/urandom | base64 | tr -dc A-Za-z0-9 | head -c 40)" "$M/data" "$M/models" > "$M/env"
chmod 600 "$M/env"
echo "Ready. Start with:  set -a; . $M/env; set +a; cd $HERE && $M/venv/bin/uvicorn server:app --host 127.0.0.1 --port 8189"
