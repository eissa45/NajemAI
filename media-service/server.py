"""
Najem media service: image and video generation on our own GPU server.

Runs next to the models on the GPU machine and listens on 127.0.0.1 only. Najem's server
reaches it through an SSH tunnel (encrypted, key-authenticated) and must also send the
shared bearer token. Nothing here calls an outside generation service: every generation
runs a local process with the Hugging Face libraries forced offline.

Jobs live in a SQLite file on this machine so a restart resumes them: a job that was
running when the service stopped goes back to the queue. One job runs at a time, each in
its own process, so the image and video models never share GPU memory and a crash frees it.
Results stay here only until Najem has copied them to its own storage and deletes them.
"""

from __future__ import annotations

import hmac
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import threading
import time
from contextlib import closing
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse

TOKEN = os.environ.get("NAJEM_MEDIA_TOKEN", "")
DATA = Path(os.environ.get("NAJEM_MEDIA_DATA", "/srv/najem-media/data"))
MODELS = Path(os.environ.get("NAJEM_MEDIA_MODELS", "/srv/najem-media/models"))
LTX_ROOT = Path(os.environ.get("NAJEM_MEDIA_LTX", "/opt/najem-media/LTX-2"))
# "real" runs the installed models; "fake" draws test patterns with ffmpeg so the plumbing can be
# exercised on a machine without a GPU. Health reports which one is active.
ENGINE = os.environ.get("NAJEM_MEDIA_ENGINE", "real")
# "server": LTX-2.5 22B on a large GPU (install.sh). "local": LTX-Video 2B and a 4-bit Z-Image on an
# 8 GB card, such as the owner's own computer (install-local.sh).
PROFILE = os.environ.get("NAJEM_MEDIA_PROFILE", "server")
JOB_TIMEOUT = int(os.environ.get("NAJEM_MEDIA_JOB_TIMEOUT", "10800" if PROFILE == "local" else "2400"))
LTX_QUANTIZATION = os.environ.get("NAJEM_MEDIA_LTX_QUANTIZATION", "")  # e.g. fp8-cast on a 32 GB card
LTX_OFFLOAD = os.environ.get("NAJEM_MEDIA_LTX_OFFLOAD", "none")
MAX_INPUT_BYTES = 10 * 1024 * 1024

LTX_VERSION = os.environ.get("NAJEM_MEDIA_LTX_VERSION", "LTX-2 v1.6.3" if PROFILE == "server" else "diffusers")
VIDEO_MODEL = "LTX-2.5 22B distilled" if PROFILE == "server" else "LTX-Video 2B 0.9.8 distilled"
IMAGE_MODEL = "Z-Image-Turbo"

LTX_FILES = {
    "transformer": "ltx-2.5/diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors",
    "text_encoder": "ltx-2.5/text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors",
    "video_vae": "ltx-2.5/vae/ltx-2.5-video-vae-bf16.safetensors",
    "audio_vae": "ltx-2.5/vae/ltx-2.5-audio-vae-bf16.safetensors",
    "upsampler": "ltx-2.5/latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors",
}
IMAGE_DIR = "z-image-turbo" if PROFILE == "server" else "Z-Image-Turbo"
LOCAL_VIDEO = {"checkpoint": "LTX-Video/ltxv-2b-0.9.8-distilled.safetensors", "base": "LTX-Video-0.9.5-base"}
MAX_SECONDS = 30  # Najem never makes a longer clip

# What the installed versions accept. Video sizes are final output sizes on LTX's 64-pixel grid
# (the distilled pipeline renders at half size, then upsamples x2); frame counts are 8k+1 at 24 fps.
VIDEO_SIZES = {
    "landscape": {"standard": (576, 1024), "high": (1088, 1920)},
    "portrait": {"standard": (1024, 576), "high": (1920, 1088)},
    "square": {"standard": (768, 768), "high": (1024, 1024)},
} if PROFILE == "server" else {
    # LTX-Video 2B's native size, on its 32-pixel grid; what fits in 8 GB.
    "landscape": {"standard": (512, 768)},
    "portrait": {"standard": (768, 512)},
    "square": {"standard": (640, 640)},
}
DURATIONS = [5, 10, 15, 20, 30]
# One LTX-2 run makes up to 15 s (8k+1 frames); longer clips are made in parts and joined.
PART_SECONDS = 15
FRAME_RATE = 24
# Z-Image works on a 16-pixel grid; these are its recommended sizes around one megapixel.
IMAGE_SIZES = {"square": (1024, 1024), "landscape": (768, 1344), "portrait": (1344, 768)}


def capabilities() -> dict[str, Any]:
    return {
        "video": {
            "modes": ["text", "image"],
            "durations": DURATIONS,
            "max_seconds": MAX_SECONDS,
            "aspects": list(VIDEO_SIZES),
            "qualities": sorted({q for qs in VIDEO_SIZES.values() for q in qs}, key=["standard", "high"].index),
            "sizes": {a: {q: {"height": h, "width": w} for q, (h, w) in qs.items()} for a, qs in VIDEO_SIZES.items()},
            "frame_rate": FRAME_RATE,
            "input_types": ["image/png", "image/jpeg", "image/webp"],
            "max_input_mb": MAX_INPUT_BYTES // (1024 * 1024),
        },
        "image": {
            "aspects": list(IMAGE_SIZES),
            "sizes": {a: {"height": h, "width": w} for a, (h, w) in IMAGE_SIZES.items()},
        },
    }


# --------------------------------------------------------------------------- storage

def db() -> sqlite3.Connection:
    connection = sqlite3.connect(DATA / "jobs.sqlite", timeout=30)
    connection.row_factory = sqlite3.Row
    return connection


def init_storage() -> None:
    (DATA / "inputs").mkdir(parents=True, exist_ok=True)
    (DATA / "outputs").mkdir(parents=True, exist_ok=True)
    with closing(db()) as c, c:
        c.execute(
            """CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, kind TEXT NOT NULL, params TEXT NOT NULL, input TEXT,
                status TEXT NOT NULL, error TEXT, output TEXT,
                created REAL NOT NULL, started REAL, finished REAL)"""
        )
        # A job interrupted by a restart runs again from the start.
        c.execute("UPDATE jobs SET status='queued', started=NULL WHERE status='running'")


def row(job: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": job["id"],
        "kind": job["kind"],
        "status": job["status"],
        "error": job["error"],
        "created": job["created"],
        "started": job["started"],
        "finished": job["finished"],
        "queue_position": queue_position(job),
    }


def queue_position(job: sqlite3.Row) -> int | None:
    if job["status"] != "queued":
        return None
    with closing(db()) as c:
        ahead = c.execute("SELECT COUNT(*) FROM jobs WHERE status IN ('queued','running') AND created < ?", (job["created"],)).fetchone()[0]
    return int(ahead)


# --------------------------------------------------------------------------- generation

def offline_env() -> dict[str, str]:
    env = dict(os.environ)
    # Generation must not reach the network: weights are read from disk only.
    env.update({"HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "HF_DATASETS_OFFLINE": "1", "DO_NOT_TRACK": "1"})
    env.pop("NAJEM_MEDIA_TOKEN", None)
    return env


def frames_for(seconds: int) -> int:
    return (seconds * FRAME_RATE // 8) * 8 + 1


def local_video_command(params: dict[str, Any], input_path: str | None, output: Path) -> list[str]:
    height, width = VIDEO_SIZES[params["aspect"]][params["quality"]]
    command = [
        sys.executable, str(Path(__file__).with_name("run_video_local.py")),
        "--checkpoint", str(MODELS / LOCAL_VIDEO["checkpoint"]), "--base", str(MODELS / LOCAL_VIDEO["base"]),
        "--prompt", params["prompt"], "--seconds", str(params["duration"]),
        "--height", str(height), "--width", str(width), "--seed", str(params["seed"]), "--output", str(output),
    ]
    if input_path:
        command += ["--image", input_path]
    return command


def video_command(params: dict[str, Any], input_path: str | None, output: Path, seconds: int | None = None) -> list[str]:
    height, width = VIDEO_SIZES[params["aspect"]][params["quality"]]
    python = LTX_ROOT / ".venv" / "bin" / "python"
    command = [
        str(python), "-m", "ltx_pipelines.distilled",
        "--transformer-path", str(MODELS / LTX_FILES["transformer"]),
        "--text-encoder-path", str(MODELS / LTX_FILES["text_encoder"]),
        "--video-vae-path", str(MODELS / LTX_FILES["video_vae"]),
        "--audio-vae-path", str(MODELS / LTX_FILES["audio_vae"]),
        "--spatial-upsampler-path", str(MODELS / LTX_FILES["upsampler"]),
        "--num-frames", str(frames_for(seconds or params["duration"])),
        "--frame-rate", str(FRAME_RATE),
        "--height", str(height),
        "--width", str(width),
        "--seed", str(params["seed"]),
        "--offload", LTX_OFFLOAD,
        "--output-path", str(output),
        "--prompt", params["prompt"],
    ]
    if LTX_QUANTIZATION:
        command += ["--quantization", LTX_QUANTIZATION]
    if input_path:
        # The uploaded still becomes the first frame.
        command += ["--image", input_path, "0", "1.0"]
    return command


def image_command(params: dict[str, Any], output: Path) -> list[str]:
    height, width = IMAGE_SIZES[params["aspect"]]
    return [
        sys.executable, str(Path(__file__).with_name("run_image.py")),
        "--model", str(MODELS / IMAGE_DIR),
        "--prompt", params["prompt"],
        "--height", str(height), "--width", str(width),
        "--seed", str(params["seed"]),
        "--output", str(output),
    ] + (["--low-vram"] if PROFILE == "local" else [])


def fake_command(kind: str, params: dict[str, Any], output: Path) -> list[str]:
    if kind == "image":
        height, width = IMAGE_SIZES[params["aspect"]]
        return ["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"testsrc2=size={width}x{height}", "-frames:v", "1", str(output)]
    height, width = VIDEO_SIZES[params["aspect"]]["standard"]
    return ["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"testsrc2=size={width}x{height}:rate={FRAME_RATE}",
            "-t", str(params["duration"]), "-pix_fmt", "yuv420p", str(output)]


def classify(stderr: str) -> str:
    text = stderr.lower()
    if "out of memory" in text or "cuda error: out of memory" in text:
        return "gpu_memory"
    if "no such file" in text and ("safetensors" in text or "model" in text):
        return "model_missing"
    return "generation_failed"


def run(job: sqlite3.Row) -> None:
    params = json.loads(job["params"])
    output = DATA / "outputs" / (job["id"] + (".png" if job["kind"] == "image" else ".mp4"))
    log = DATA / "outputs" / (job["id"] + ".log")
    deadline = time.time() + JOB_TIMEOUT
    try:
        with open(log, "w", encoding="utf-8") as handle:
            def step(command: list[str]) -> bool:
                remaining = deadline - time.time()
                if remaining <= 0:
                    raise subprocess.TimeoutExpired(command, JOB_TIMEOUT)
                done = subprocess.run(command, cwd=str(LTX_ROOT) if LTX_ROOT.exists() else None, env=offline_env(),
                                      stdout=handle, stderr=subprocess.STDOUT, timeout=remaining, check=False)
                return done.returncode == 0

            if ENGINE == "fake":
                ok = step(fake_command(job["kind"], params, output))
            elif job["kind"] == "image":
                ok = step(image_command(params, output))
            elif PROFILE == "local":
                ok = step(local_video_command(params, job["input"], output))  # makes and joins its own parts
            else:
                ok = server_video_in_parts(job["id"], params, job["input"], output, step)
        tail = log.read_text(encoding="utf-8", errors="replace")[-4000:]
        if not ok or not output.exists() or output.stat().st_size == 0:
            finish(job["id"], "failed", error=classify(tail))
        else:
            finish(job["id"], "done", output=str(output))
    except subprocess.TimeoutExpired:
        finish(job["id"], "failed", error="timeout")
    except Exception:  # noqa: BLE001 - any other failure is reported as a failed job, not a dead worker
        finish(job["id"], "failed", error="generation_failed")


def server_video_in_parts(job_id: str, params: dict[str, Any], input_path: str | None, output: Path, step) -> bool:
    """LTX-2 makes up to PART_SECONDS at once; a longer clip continues from each part's last frame."""
    total = min(int(params["duration"]), MAX_SECONDS)
    if total <= PART_SECONDS:
        return step(video_command(params, input_path, output))
    parts: list[Path] = []
    start_image = input_path
    left = total
    index = 0
    while left > 0:
        seconds = min(PART_SECONDS, left)
        part = DATA / "outputs" / f"{job_id}.part{index}.mp4"
        if not step(video_command(params, start_image, part, seconds)):
            return False
        parts.append(part)
        left -= seconds
        if left > 0:
            last = DATA / "outputs" / f"{job_id}.part{index}.png"
            if not step(["ffmpeg", "-y", "-loglevel", "error", "-sseof", "-0.1", "-i", str(part), "-frames:v", "1", "-update", "1", str(last)]):
                return False
            start_image = str(last)
        index += 1
    listing = DATA / "outputs" / f"{job_id}.parts.txt"
    listing.write_text("".join(f"file '{p}'\n" for p in parts), encoding="utf-8")
    ok = step(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(listing),
               "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(output)])
    for leftover in DATA.joinpath("outputs").glob(f"{job_id}.part*"):
        leftover.unlink(missing_ok=True)
    listing.unlink(missing_ok=True)
    return ok


def finish(job_id: str, status: str, error: str | None = None, output: str | None = None) -> None:
    with closing(db()) as c, c:
        c.execute("UPDATE jobs SET status=?, error=?, output=?, finished=? WHERE id=?", (status, error, output, time.time(), job_id))


def worker() -> None:
    while True:
        with closing(db()) as c, c:
            job = c.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY created LIMIT 1").fetchone()
            if job is not None:
                c.execute("UPDATE jobs SET status='running', started=? WHERE id=?", (time.time(), job["id"]))
        if job is None:
            time.sleep(1)
            continue
        run(job)


# --------------------------------------------------------------------------- readiness

def gpu() -> dict[str, Any] | None:
    if shutil.which("nvidia-smi") is None:
        return None
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,memory.used", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=10, check=True).stdout.strip().splitlines()[0]
        name, total, used = [part.strip() for part in out.split(",")]
        return {"name": name, "memory_total_mb": int(total), "memory_used_mb": int(used)}
    except Exception:  # noqa: BLE001
        return None


def readiness() -> dict[str, bool]:
    if ENGINE == "fake":
        return {"video": shutil.which("ffmpeg") is not None, "image": shutil.which("ffmpeg") is not None}
    if PROFILE == "local":
        video = (MODELS / LOCAL_VIDEO["checkpoint"]).is_file() and (MODELS / LOCAL_VIDEO["base"] / "text_encoder" / "config.json").is_file()
    else:
        video = all((MODELS / path).is_file() for path in LTX_FILES.values()) and (LTX_ROOT / ".venv" / "bin" / "python").exists()
    image = (MODELS / IMAGE_DIR / "model_index.json").is_file()
    return {"video": video, "image": image}


# --------------------------------------------------------------------------- API

app = FastAPI(title="Najem media service", docs_url=None, redoc_url=None, openapi_url=None)


def authorised(authorization: str = Header(default="")) -> None:
    if not TOKEN or not hmac.compare_digest(authorization, f"Bearer {TOKEN}"):
        raise HTTPException(status_code=401, detail="unauthorised")


@app.on_event("startup")
def startup() -> None:
    if not TOKEN:
        raise RuntimeError("NAJEM_MEDIA_TOKEN is not set")
    init_storage()
    threading.Thread(target=worker, daemon=True, name="najem-media-worker").start()


@app.get("/health", dependencies=[Depends(authorised)])
def health() -> dict[str, Any]:
    with closing(db()) as c:
        active = c.execute("SELECT COUNT(*) FROM jobs WHERE status IN ('queued','running')").fetchone()[0]
    return {
        "engine": ENGINE,
        "profile": PROFILE,
        "ready": readiness(),
        "models": {"video": {"name": VIDEO_MODEL, "code": LTX_VERSION}, "image": {"name": IMAGE_MODEL}},
        "gpu": gpu(),
        "active_jobs": active,
        "capabilities": capabilities(),
    }


def validated(kind: str, params: dict[str, Any], has_input: bool) -> dict[str, Any]:
    prompt = str(params.get("prompt", "")).strip()
    if not 3 <= len(prompt) <= 2000:
        raise HTTPException(status_code=422, detail="prompt")
    seed = int(params.get("seed", 0)) % 2**31
    if kind == "image":
        if params.get("aspect") not in IMAGE_SIZES:
            raise HTTPException(status_code=422, detail="aspect")
        return {"prompt": prompt, "aspect": params["aspect"], "seed": seed}
    if params.get("aspect") not in VIDEO_SIZES or params.get("quality") not in VIDEO_SIZES[params["aspect"]]:
        raise HTTPException(status_code=422, detail="size")
    if int(params.get("duration", 0)) not in DURATIONS or int(params["duration"]) > MAX_SECONDS:
        raise HTTPException(status_code=422, detail="duration")
    if params.get("mode") == "image" and not has_input:
        raise HTTPException(status_code=422, detail="image")
    return {"prompt": prompt, "aspect": params["aspect"], "quality": params["quality"], "duration": int(params["duration"]),
            "mode": "image" if params.get("mode") == "image" else "text", "seed": seed}


@app.post("/jobs", dependencies=[Depends(authorised)])
async def create(id: str = Form(...), kind: str = Form(...), params: str = Form(...), image: UploadFile | None = File(default=None)) -> JSONResponse:
    if kind not in ("image", "video") or not (8 <= len(id) <= 64) or not id.replace("-", "").isalnum():
        raise HTTPException(status_code=422, detail="job")
    with closing(db()) as c:
        existing = c.execute("SELECT * FROM jobs WHERE id=?", (id,)).fetchone()
    if existing is not None:  # the same Najem job sent twice: answer with the first one
        return JSONResponse(row(existing))

    if not readiness()[kind]:
        raise HTTPException(status_code=503, detail="model_not_ready")
    clean = validated(kind, json.loads(params), image is not None)
    input_path = None
    if kind == "video" and clean["mode"] == "image" and image is not None:
        data = await image.read(MAX_INPUT_BYTES + 1)
        if len(data) > MAX_INPUT_BYTES:
            raise HTTPException(status_code=413, detail="image_too_large")
        signature = data[:12]
        extension = ".png" if signature.startswith(b"\x89PNG") else ".jpg" if signature.startswith(b"\xff\xd8") else ".webp" if signature[8:12] == b"WEBP" else None
        if extension is None:
            raise HTTPException(status_code=415, detail="image_type")
        input_file = DATA / "inputs" / (id + extension)
        input_file.write_bytes(data)
        input_path = str(input_file)

    with closing(db()) as c, c:
        c.execute("INSERT OR IGNORE INTO jobs (id, kind, params, input, status, created) VALUES (?,?,?,?, 'queued', ?)",
                  (id, kind, json.dumps(clean, ensure_ascii=False), input_path, time.time()))
        job = c.execute("SELECT * FROM jobs WHERE id=?", (id,)).fetchone()
    return JSONResponse(row(job), status_code=201)


def find(job_id: str) -> sqlite3.Row:
    with closing(db()) as c:
        job = c.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
    if job is None:
        raise HTTPException(status_code=404, detail="not_found")
    return job


@app.get("/jobs/{job_id}", dependencies=[Depends(authorised)])
def status(job_id: str) -> dict[str, Any]:
    return row(find(job_id))


@app.get("/jobs/{job_id}/result", dependencies=[Depends(authorised)])
def result(job_id: str) -> FileResponse:
    job = find(job_id)
    if job["status"] != "done" or not job["output"] or not Path(job["output"]).is_file():
        raise HTTPException(status_code=409, detail="not_done")
    media = "image/png" if job["kind"] == "image" else "video/mp4"
    return FileResponse(job["output"], media_type=media)


@app.delete("/jobs/{job_id}", dependencies=[Depends(authorised)])
def forget(job_id: str) -> dict[str, bool]:
    """Najem has its own copy: remove the files here. A running job is left alone."""
    job = find(job_id)
    if job["status"] in ("queued", "running"):
        raise HTTPException(status_code=409, detail="active")
    for path in (job["output"], job["input"], str(DATA / "outputs" / (job_id + ".log"))):
        if path:
            Path(path).unlink(missing_ok=True)
    with closing(db()) as c, c:
        c.execute("DELETE FROM jobs WHERE id=?", (job_id,))
    return {"deleted": True}
