"""MuseTalk 1.5 latent inpainting with local weights, no remote code."""

import json

import torch
from diffusers import AutoencoderKL, UNet2DConditionModel
from safetensors.torch import load_file

from . import MODELS
from .speech import Speech


def load_network(cls, name):
    config = json.loads((MODELS / f"{name}.json").read_bytes())
    with torch.device("meta"):
        model = cls.from_config(config)
    state = load_file(MODELS / f"{name}.safetensors", device="cpu")
    if name == "vae":
        # Stability's original AutoencoderKL uses pre-diffusers-0.17 names.
        for key in list(state):
            if ".attentions." in key:
                new = (
                    key.replace(".query.", ".to_q.")
                    .replace(".key.", ".to_k.")
                    .replace(".value.", ".to_v.")
                    .replace(".proj_attn.", ".to_out.0.")
                )
                state[new] = state.pop(key)
    model.load_state_dict(state, strict=True, assign=True)
    return (
        model.eval()
        .requires_grad_(False)
        .to(device="cuda", dtype=torch.float16, memory_format=torch.channels_last)
    )


class Animator:
    def __init__(self):
        torch.set_num_threads(2)
        if not torch.cuda.is_available():
            raise RuntimeError("No GPU")
        free = torch.cuda.mem_get_info()[0] / (1024**3)
        if free < 2.7:
            raise MemoryError("Insufficient GPU memory")
        self.batch_size = 8 if free > 5.5 else 4 if free > 3.8 else 1
        self.speech = Speech("cuda")
        self.vae = load_network(AutoencoderKL, "vae")
        self.unet = load_network(UNet2DConditionModel, "unet")
        self.step = torch.zeros(1, device="cuda", dtype=torch.long)
        self.scale = self.vae.config.scaling_factor

    def features(self, samples, fps):
        return self.speech.extract(samples, fps)

    def latents(self, crops):
        images = (
            torch.from_numpy(crops).to("cuda", dtype=torch.float16).permute(0, 3, 1, 2)
        )
        images = images / 127.5 - 1
        hidden = images.clone()
        hidden[:, :, 128:] = -1

        # The posterior mean avoids introducing independent random detail on each frame.
        def encode(x):
            return self.vae.encode(x).latent_dist.mode() * self.scale

        return torch.cat([encode(hidden), encode(images)], dim=1)

    @torch.inference_mode()
    def predict(self, crops, features, indices, steps=None):
        context = self.speech.at_frames(features, indices, steps)
        output = self.unet(
            self.latents(crops), self.step, encoder_hidden_states=context
        ).sample
        rgb = self.vae.decode(output / self.scale).sample
        if not torch.isfinite(rgb).all():
            raise RuntimeError("Invalid lip patch")
        return (
            ((rgb.float() + 1) * 127.5)
            .clamp_(0, 255)
            .round_()
            .byte()
            .permute(0, 2, 3, 1)
            .cpu()
            .numpy()
        )
