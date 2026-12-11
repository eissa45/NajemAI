"""
Video with LTX-Video 2B 0.9.8 distilled on a small GPU (8 GB), read from local files only.

Called by server.py in its own process (profile "local"). A clip longer than one part is made
part by part: each part starts from the last frames of the one before, so motion carries on,
and the parts are joined into one file. Najem never asks for more than 30 seconds.

Memory: the T5 text encoder (4.7B) runs first in 8-bit and is then released; the 2B
transformer and the VAE then run in bf16 with VAE tiling. Peak use stays under 8 GB.
"""

import argparse
import gc
import os

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

import torch  # noqa: E402
from diffusers import AutoencoderKLLTXVideo, FlowMatchEulerDiscreteScheduler, LTXConditionPipeline, LTXVideoTransformer3DModel  # noqa: E402
from diffusers.pipelines.ltx.pipeline_ltx_condition import LTXVideoCondition  # noqa: E402
from diffusers.utils import export_to_video, load_image  # noqa: E402
from transformers import T5EncoderModel, T5TokenizerFast  # noqa: E402

FPS = 24
PART_FRAMES = 121  # about 5 s; LTX takes 8k+1 frames
CARRY = 9  # frames handed from one part to the next (8k+1)
# The distilled model's own schedule (Lightricks' config for 0.9.8 distilled).
TIMESTEPS = [1000, 993, 987, 981, 975, 909, 725, 0.03]
NEGATIVE = "worst quality, inconsistent motion, blurry, jittery, distorted"


def encode(base: str, prompts: list[str]) -> list[tuple[torch.Tensor, torch.Tensor]]:
    tokenizer = T5TokenizerFast.from_pretrained(base, subfolder="tokenizer", local_files_only=True)
    # The 4.7B encoder runs once per clip, on the processor, so the GPU keeps its memory for video.
    encoder = T5EncoderModel.from_pretrained(base, subfolder="text_encoder", local_files_only=True, torch_dtype=torch.bfloat16)
    out = []
    with torch.inference_mode():
        for text in prompts:
            tokens = tokenizer(text, padding="max_length", max_length=128, truncation=True, return_tensors="pt")
            hidden = encoder(tokens.input_ids, attention_mask=tokens.attention_mask).last_hidden_state
            out.append((hidden.to(torch.bfloat16).cpu(), tokens.attention_mask.cpu()))
    del encoder
    gc.collect()
    torch.cuda.empty_cache()
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", required=True, help="ltxv-2b-0.9.8-distilled.safetensors")
    parser.add_argument("--base", required=True, help="diffusers folder with tokenizer, text_encoder and configs")
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--seconds", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--image", default=None, help="first frame")
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    seconds = max(1, min(args.seconds, 30))

    (prompt_embeds, prompt_mask), (negative_embeds, negative_mask) = encode(args.base, [args.prompt, NEGATIVE])

    transformer = LTXVideoTransformer3DModel.from_single_file(
        args.checkpoint, config=args.base, subfolder="transformer", torch_dtype=torch.bfloat16, local_files_only=True)
    vae = AutoencoderKLLTXVideo.from_single_file(
        args.checkpoint, config=args.base, subfolder="vae", torch_dtype=torch.bfloat16, local_files_only=True)
    scheduler = FlowMatchEulerDiscreteScheduler.from_pretrained(args.base, subfolder="scheduler", local_files_only=True)
    pipe = LTXConditionPipeline(scheduler=scheduler, vae=vae, text_encoder=None, tokenizer=None, transformer=transformer)
    pipe.to("cuda")
    # Small tiles in space and time: a laptop GPU that also drives the screen resets long single kernels.
    pipe.vae.enable_tiling(tile_sample_min_height=256, tile_sample_min_width=256, tile_sample_stride_height=192, tile_sample_stride_width=192)
    pipe.vae.use_framewise_decoding = True

    generator = torch.Generator("cuda").manual_seed(args.seed)
    wanted = seconds * FPS + 1
    frames: list = []
    first = load_image(args.image).convert("RGB") if args.image else None
    while len(frames) < wanted:
        conditions = []
        if frames:
            conditions = [LTXVideoCondition(video=frames[-CARRY:], frame_index=0, strength=1.0)]
        elif first is not None:
            conditions = [LTXVideoCondition(image=first, frame_index=0, strength=1.0)]
        part = pipe(
            conditions=conditions or None,
            prompt_embeds=prompt_embeds.cuda(), prompt_attention_mask=prompt_mask.cuda(),
            negative_prompt_embeds=negative_embeds.cuda(), negative_prompt_attention_mask=negative_mask.cuda(),
            width=args.width, height=args.height, num_frames=PART_FRAMES, frame_rate=FPS,
            timesteps=TIMESTEPS, guidance_scale=1.0, decode_timestep=0.05, decode_noise_scale=0.025,
            image_cond_noise_scale=0.0, generator=generator, output_type="pil",
        ).frames[0]
        # A continued part repeats the frames it was given; keep only what is new.
        frames.extend(part[CARRY:] if frames else part)
        print(f"part done: {len(frames)}/{wanted} frames", flush=True)
        torch.cuda.empty_cache()

    export_to_video(frames[:wanted], args.output, fps=FPS)


if __name__ == "__main__":
    main()
