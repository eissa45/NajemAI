#!/usr/bin/env bash
# Sets up the Najem media service on a fresh Hostinger GPU instance (Ubuntu 22.04/24.04 with the
# NVIDIA driver already present). Run as root on the GPU machine, never on the Najem web server:
#
#   HF_TOKEN=... bash install.sh            # HF_TOKEN: a Hugging Face *read* token whose account
#                                           # accepted the LTX-2.5 terms; typed on the server only
#
# What it does, in order (re-running is safe; finished steps are skipped):
#   1. checks the GPU and disk, installs system packages and uv
#   2. clones Lightricks/LTX-2 at the pinned tag and installs its environment
#   3. downloads the LTX-2.5 distilled weights (~66 GiB) and Z-Image-Turbo (~33 GiB) to /srv/najem-media/models
#   4. installs this service into its own venv, creates the bearer token, and starts najem-media.service
#
# Downloads happen here, during setup, from the official sources only. Generation afterwards runs offline.
set -euo pipefail

LTX_TAG="${LTX_TAG:-v1.6.3}"
APP=/opt/najem-media
MODELS=/srv/najem-media/models
DATA=/srv/najem-media/data
ENV_FILE=/etc/najem-media/env
HERE="$(cd "$(dirname "$0")" && pwd)"

say() { printf '\n== %s\n' "$*"; }

say "1. GPU, disk and system packages"
command -v nvidia-smi >/dev/null || { echo "No NVIDIA driver (nvidia-smi missing): this is not a GPU instance." >&2; exit 1; }
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
VRAM_MB=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1 | tr -d ' ')
FREE_GB=$(df --output=avail -BG /srv 2>/dev/null | tail -1 | tr -dc '0-9' || df --output=avail -BG / | tail -1 | tr -dc '0-9')
[ "${FREE_GB:-0}" -ge 140 ] || { echo "Need at least 140 GB free for the models, have ${FREE_GB} GB." >&2; exit 1; }
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git ffmpeg python3-venv python3-pip curl ca-certificates >/dev/null
command -v uv >/dev/null || { curl -LsSf https://astral.sh/uv/install.sh | sh; }
export PATH="$HOME/.local/bin:$PATH"
id najem-media >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin najem-media
mkdir -p "$APP" "$MODELS" "$DATA" /etc/najem-media

say "2. LTX-2 code at $LTX_TAG"
if [ ! -d "$APP/LTX-2/.git" ]; then
  git clone --branch "$LTX_TAG" --depth 1 https://github.com/Lightricks/LTX-2.git "$APP/LTX-2"
fi
git -C "$APP/LTX-2" describe --tags --always
(cd "$APP/LTX-2" && uv sync --extra natten)

say "3. Model weights"
uv tool install --quiet "huggingface_hub[cli]" >/dev/null 2>&1 || true
HF="$HOME/.local/bin/hf"
if [ -n "${HF_TOKEN:-}" ]; then export HF_TOKEN; fi
"$HF" download Lightricks/LTX-2.5 \
  diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors \
  text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors \
  vae/ltx-2.5-video-vae-bf16.safetensors \
  vae/ltx-2.5-audio-vae-bf16.safetensors \
  latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors \
  LICENSE* README.md \
  --local-dir "$MODELS/ltx-2.5"
"$HF" download Tongyi-MAI/Z-Image-Turbo --local-dir "$MODELS/z-image-turbo"
unset HF_TOKEN

say "4. Service"
python3 -m venv "$APP/venv"
"$APP/venv/bin/pip" install -q --upgrade pip
"$APP/venv/bin/pip" install -q -r "$HERE/requirements.txt"
install -m 0644 "$HERE/server.py" "$HERE/run_image.py" "$APP/"
if [ ! -f "$ENV_FILE" ]; then
  umask 077
  {
    echo "NAJEM_MEDIA_TOKEN=$(openssl rand -hex 32)"
    echo "NAJEM_MEDIA_DATA=$DATA"
    echo "NAJEM_MEDIA_MODELS=$MODELS"
    echo "NAJEM_MEDIA_LTX=$APP/LTX-2"
    echo "NAJEM_MEDIA_LTX_VERSION=LTX-2 $LTX_TAG"
    # Below 48 GB of GPU memory the 22B transformer needs FP8 and offloading.
    if [ "$VRAM_MB" -lt 48000 ]; then echo "NAJEM_MEDIA_LTX_QUANTIZATION=fp8-cast"; echo "NAJEM_MEDIA_LTX_OFFLOAD=cpu"; fi
  } > "$ENV_FILE"
fi
chown -R najem-media: "$DATA" "$APP"
chmod 0640 "$ENV_FILE"; chgrp najem-media "$ENV_FILE"
install -m 0644 "$HERE/najem-media.service" /etc/systemd/system/najem-media.service
systemctl daemon-reload
systemctl enable --now najem-media.service
sleep 5
TOKEN=$(grep '^NAJEM_MEDIA_TOKEN=' "$ENV_FILE" | cut -d= -f2)
curl -fsS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8189/health | head -c 600; echo
echo
echo "Done. The token is in $ENV_FILE (root only). Copy it to Najem's backend.env as NAJEM_MEDIA_TOKEN"
echo "without pasting it into chats or tickets, then set up the tunnel on the Najem server (see README.md)."
