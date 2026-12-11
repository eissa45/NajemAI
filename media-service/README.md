# Najem media service (Image and Video)

Image and video generation that runs on **our own GPU machine** at Hostinger. Najem's web server
talks to it; nothing is sent to an outside generation provider, and no LTX API key or LTX Studio
subscription is used.

```
browser ──► Najem (Next BFF ─► Laravel) ──SSH tunnel (encrypted, key-auth) + bearer token──► media service ──► local model process on the GPU
                     │                                                                         (127.0.0.1:8189 on the GPU machine)
                     └── media_jobs table + storage/app/private/media/u{user}/… (the permanent copy)
```

## Models

| Use | Model | Code | Licence |
|---|---|---|---|
| Video (text → video, image → video) | LTX-2.5 22B **distilled** (`DistilledPipeline`) | [Lightricks/LTX-2](https://github.com/Lightricks/LTX-2) tag **v1.6.3** | Code Apache-2.0. Weights: **LTX-2.x Community License** — free for entities with annual revenue under **US$10 million**; above that a commercial licence from Lightricks is required. Hugging Face asks you to accept the terms before download. |
| Image (text → image) | [Tongyi-MAI/Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) | `diffusers` `ZImagePipeline` | Apache-2.0, not gated |

LTX does not make still images, so the Image button uses Z-Image-Turbo: open weights under
Apache-2.0, about 16 GB of GPU memory, 8 steps per image. It writes English and Chinese text inside
pictures, not Arabic. English prompts give the most accurate results for both models.

Options offered in Najem come from `server.py` (`capabilities()`), which mirrors what the installed
pipeline accepts: video 2, 4 or 5 seconds at 24 fps (49/97/121 frames, LTX's 8k+1 grid); landscape,
portrait or square; standard (576×1024) or high (1088×1920) on LTX's 64-pixel grid. Images
1024×1024, 1344×768 or 768×1344.

## Hardware

Najem's web server (KVM 8: 8 vCPU, 32 GB RAM, no GPU) cannot run these models. A Hostinger
**GPU instance** is needed (hPanel → GPU, billed hourly from account credits while it exists):

| GPU | VRAM | Price (Dec 2026) | Fit |
|---|---|---|---|
| **RTX PRO 6000 (Server)** — recommended | 96 GB | $0.73/h ≈ $533 / 30 days | Everything in bf16, no offload; fastest per dollar here |
| L40S | 48 GB | $1.00/h | Works; slower and dearer |
| RTX 5090 | 32 GB | $0.66/h | Needs `fp8-cast` + CPU offload for video (set automatically); slower |
| RTX 4090 | 24 GB | $0.43/h | Too tight for the 22B video model in practice |

Disk: ~66 GiB for LTX-2.5 + ~33 GiB for Z-Image-Turbo + environments → keep **≥ 140 GB free**.

## Set up a GPU machine

1. In hPanel create the GPU instance (Ubuntu with NVIDIA driver). Note its IP.
2. On Hugging Face, with the account that will download, open
   <https://huggingface.co/Lightricks/LTX-2.5> and accept the licence; create a **read** token.
3. Copy this folder to the GPU machine and run, as root, typing the token on that machine only:
   ```bash
   scp -r media-service root@GPU_IP:/root/
   ssh root@GPU_IP 'cd /root/media-service && HF_TOKEN=<read token> bash install.sh'
   ```
   The script checks the GPU and disk, clones LTX-2 at v1.6.3 into `/opt/najem-media/LTX-2`,
   installs its environment (`uv sync --extra natten`), downloads the weights to
   `/srv/najem-media/models` (outside any code checkout), installs this service in
   `/opt/najem-media/venv`, writes `/etc/najem-media/env` with a fresh token, and starts
   `najem-media.service` on 127.0.0.1:8189.
4. Smoke test on the GPU machine (generates real files, a few minutes):
   ```bash
   T=$(grep ^NAJEM_MEDIA_TOKEN= /etc/najem-media/env | cut -d= -f2)
   curl -s -H "Authorization: Bearer $T" http://127.0.0.1:8189/health
   ```
   `ready.video` and `ready.image` must both be `true` and `engine` must be `real`.

## Connect Najem's web server

On the Najem VPS (as root):

```bash
ssh-keygen -t ed25519 -N '' -f /root/.ssh/najem_media_ed25519
ssh-copy-id -i /root/.ssh/najem_media_ed25519.pub root@GPU_IP      # or paste the .pub into the GPU's authorized_keys
ssh -i /root/.ssh/najem_media_ed25519 root@GPU_IP true             # accept the host key once
echo "GPU_HOST=GPU_IP" > /etc/najem-prod/media-tunnel.env
install -m 0644 najem-media-tunnel.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now najem-media-tunnel
```

Then add to `/etc/najem-prod/backend.env` (keep every existing line):

```
NAJEM_MEDIA_URL=http://127.0.0.1:8189
NAJEM_MEDIA_TOKEN=<the token from the GPU machine's /etc/najem-media/env>
```

and run `najem-prod-reload`. The scheduler (`najem-prod-scheduler.service`) runs
`najem:media-advance` every minute; a new request is also handed over right after it is made.

Optional limits (defaults in `backend/config/najem_media.php`): `NAJEM_MEDIA_MAX_IN_FLIGHT` (3),
`NAJEM_MEDIA_MAX_ACTIVE_PER_USER` (2), `NAJEM_MEDIA_DAILY_IMAGES` (30), `NAJEM_MEDIA_DAILY_VIDEOS` (6),
`NAJEM_MEDIA_JOB_TIMEOUT_MINUTES` (60). Administrators are not limited.

## How a job runs

1. The browser posts to `/api/media/jobs` with a key made for that press of the button; a repeat
   with the same key returns the same job (also enforced by a unique index).
2. Laravel stores the job (`media_jobs`, status `queued`) and any input image on its private disk.
3. `najem:media-advance` sends queued jobs to the GPU while fewer than `NAJEM_MEDIA_MAX_IN_FLIGHT`
   are there (`submitted`), follows them (`running`), and on `done` downloads the file, saves it to
   `storage/app/private/media/u{user}/{uuid}.png|mp4`, reads it back and compares its SHA-256. Only
   then is the job `completed`, and only then is the GPU copy deleted.
4. The GPU service runs **one job at a time, each in its own process** (`run_image.py`, or LTX's
   `python -m ltx_pipelines.distilled`), with `HF_HUB_OFFLINE=1` / `TRANSFORMERS_OFFLINE=1`, so image
   and video never share GPU memory and nothing is fetched while generating. Jobs are kept in
   `/srv/najem-media/data/jobs.sqlite`; a job interrupted by a restart runs again.
5. If the GPU machine is replaced and no longer knows a job, Najem queues it again. A job not
   finished within the timeout is marked failed.

## Operate

- Health: `systemctl status najem-media` and the curl above on the GPU; on the VPS
  `systemctl status najem-media-tunnel`. Administrators also see engine, models, GPU and active jobs
  at the bottom of the Image and Video pages.
- Logs: `journalctl -u najem-media` (service) and `/srv/najem-media/data/outputs/<job>.log` while a
  job's files are still on the GPU.
- Update LTX: `git -C /opt/najem-media/LTX-2 fetch --tags && git -C /opt/najem-media/LTX-2 checkout <tag> && (cd /opt/najem-media/LTX-2 && uv sync --extra natten)`,
  set `NAJEM_MEDIA_LTX_VERSION` in `/etc/najem-media/env`, `systemctl restart najem-media`, run one
  short video. Roll back by checking out the previous tag the same way.
- Replace the GPU machine: create the new instance, run `install.sh` there, put the new IP in
  `/etc/najem-prod/media-tunnel.env`, accept its host key once, `systemctl restart najem-media-tunnel`,
  and update `NAJEM_MEDIA_TOKEN` in backend.env (or copy the old `/etc/najem-media/env` across).
  Jobs that were on the old machine go back to the queue by themselves. Results already in Najem are
  unaffected: Najem's disk holds the only copy that matters.
- Turn the feature off: remove `NAJEM_MEDIA_URL` from backend.env and `najem-prod-reload`; the pages
  then say generation is not set up. Stopping or destroying the GPU instance stops the hourly bill.

## Local test without a GPU

`NAJEM_MEDIA_ENGINE=fake` makes the service draw ffmpeg test patterns instead of running models, to
exercise Najem's whole path on a laptop. Health reports `"engine": "fake"`; never set it on the GPU
machine (`install.sh` does not).
