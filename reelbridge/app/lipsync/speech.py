"""Extract Whisper tiny encoder states from the fitted, unmixed dialogue."""

import json
import math

import torch
import torch.nn.functional as F
from safetensors import safe_open

from . import MODELS


class Speech:
    def __init__(self, device):
        self.device = device
        filters = json.loads((MODELS / "mel.json").read_bytes())["mel_filters"]
        self.filters = torch.tensor(filters, device=device)
        self.window = torch.hann_window(400, device=device)
        # Only the acoustic encoder is needed. There is no speech recognition,
        # language selection or text decoding in this part of the pipeline.
        prefix = "model.encoder."
        with safe_open(
            MODELS / "whisper.safetensors", framework="pt", device="cpu"
        ) as weights:
            self.w = {
                k[len(prefix) :]: weights.get_tensor(k).to(device, torch.float32)
                for k in weights.keys()
                if k.startswith(prefix)
            }
        angles = torch.arange(50, device=device)[:, None] * torch.exp(
            torch.arange(0, 384, 2, device=device) * (-math.log(10000) / 384)
        )
        self.positions = torch.stack((angles.sin(), angles.cos()), dim=-1).flatten(1)

    def _encode(self, samples):
        # 30 s at 16 kHz, 10 ms mel steps, 20 ms encoder steps.
        waveform = F.pad(samples, (0, 480000 - len(samples)))
        power = (
            torch.stft(waveform, 400, 160, window=self.window, return_complex=True)[
                :, :-1
            ]
            .abs()
            .square()
        )
        mel = (self.filters @ power).clamp_min(1e-10).log10()
        x = (torch.maximum(mel, mel.max() - 8) + 4) / 4
        w = self.w

        def layer_norm(x, name):
            return F.layer_norm(x, (384,), w[name + ".weight"], w[name + ".bias"])

        def linear(x, name):
            return F.linear(x, w[name + ".weight"], w.get(name + ".bias"))

        for layer, stride in (("conv1", 1), ("conv2", 2)):
            x = F.gelu(
                F.conv1d(
                    x,
                    w[layer + ".weight"],
                    w[layer + ".bias"],
                    stride=stride,
                    padding=1,
                )
            )
        x = x.T + w["embed_positions.weight"]
        outputs = []
        for layer in range(4):
            outputs.append(x)
            name = f"layers.{layer}."
            normalized = layer_norm(x, name + "self_attn_layer_norm")
            q, k, v = (
                linear(normalized, name + "self_attn." + kind + "_proj")
                .view(1500, 6, 64)
                .transpose(0, 1)
                .unsqueeze(0)
                for kind in "qkv"
            )
            context = (
                F.scaled_dot_product_attention(q, k, v)[0]
                .transpose(0, 1)
                .reshape(1500, 384)
            )
            x = x + linear(context, name + "self_attn.out_proj")
            mid = F.gelu(linear(layer_norm(x, name + "final_layer_norm"), name + "fc1"))
            x = x + linear(mid, name + "fc2")
        outputs.append(layer_norm(x, "layer_norm"))
        return torch.stack(outputs, dim=1)

    @torch.inference_mode()
    def extract(self, samples, fps):
        signal = torch.from_numpy(samples).to(self.device)
        blocks = []
        # Retain adjacent speech as context when a line crosses a 30s boundary.
        for start in range(0, len(samples), 24 * 16000):
            left = max(0, start - 3 * 16000)
            right = min(len(samples), start + 27 * 16000)
            steps = min(1200, math.ceil((len(samples) - start) / 320))
            offset = (start - left) // 320
            blocks.append(self._encode(signal[left:right])[offset : offset + steps])
        if not blocks:
            raise RuntimeError("Missing dialogue")
        return torch.cat(blocks).half(), fps

    def at_frames(self, features, indices, steps=None):
        embeddings, fps = features
        center = torch.as_tensor(indices, dtype=torch.float32, device=self.device) * (
            50 / fps
        )
        # The visual prediction from the centred window leads this encoder's
        # sound by about 80 ms on held-out dialogue. Shift the conditioning,
        # not the final soundtrack or subtitles. Use 50 Hz regardless of fps.
        ticks = center.long()
        if steps is not None:
            ticks += torch.as_tensor(steps, dtype=torch.long, device=self.device)
        numbers = ticks[:, None] + torch.arange(-8, 2, device=self.device)
        valid = (numbers >= 0) & (numbers < len(embeddings))
        chunk = (
            embeddings[numbers.clamp(0, len(embeddings) - 1)] * valid[:, :, None, None]
        )
        return (chunk.flatten(1, 2) + self.positions).half()
