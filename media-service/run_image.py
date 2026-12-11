"""
One still image with Z-Image-Turbo, read from local files only. Called by server.py in its own
process so its GPU memory is released when it ends.
"""

import argparse
import os

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

import torch  # noqa: E402
from diffusers import ZImagePipeline  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    pipe = ZImagePipeline.from_pretrained(args.model, torch_dtype=torch.bfloat16, local_files_only=True)
    pipe.to("cuda")
    image = pipe(
        prompt=args.prompt,
        height=args.height,
        width=args.width,
        num_inference_steps=9,  # 8 transformer passes, as the model card prescribes for Turbo
        guidance_scale=0.0,
        generator=torch.Generator("cuda").manual_seed(args.seed),
    ).images[0]
    image.save(args.output, format="PNG")


if __name__ == "__main__":
    main()
