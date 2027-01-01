"""Install the optional Windows x64 inference worker beside the project."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import lipsync  # noqa: E402
from scripts.publish_media import publish_file  # noqa: E402

TORCH = "torch-2.9.1+cu128-cp312-cp312-win_amd64.whl"
MUSE = "https://huggingface.co/TMElyralab/MuseTalk/resolve/b32b9e5e6dcb70f4c9206ca35d094a6e9eec5975/musetalkV15/"
VAE = "https://huggingface.co/stabilityai/sd-vae-ft-mse/resolve/31f26fdeee1355a5c34592e401dd41e45d25a493/"
WHISPER = "https://huggingface.co/openai/whisper-tiny/resolve/169d4a4341b33bc18d8881c4b69c2e104e1cc0af/"
FILES = {
    TORCH: (
        "https://download.pytorch.org/whl/cu128/" + TORCH.replace("+", "%2B"),
        2862033275,
        "3a01f0b64c10a82d444d9fd06b3e8c567b1158b76b2764b8f51bfd8f535064b0",
    ),
    "unet.pth": (
        MUSE + "unet.pth",
        3400074924,
        "7ebf6c98c181e20838e4c0054e96e944ac60d5d692cc01db42839fe11b787007",
    ),
    "unet.json": (
        MUSE + "musetalk.json",
        748,
        "5b6923aee04d71692e0e9846c471e0a4ea07a4f686d39545e472bd4ba17e1b47",
    ),
    "vae.json": (
        VAE + "config.json",
        547,
        "92d3dfb746fca211a2c9e019e285f8597412211728dce3c5bcf4eda0f2d62e7e",
    ),
    "vae.safetensors": (
        VAE + "diffusion_pytorch_model.safetensors",
        334643276,
        "a1d993488569e928462932c8c38a0760b874d166399b14414135bd9c42df5815",
    ),
    "mel.json": (
        WHISPER + "preprocessor_config.json",
        184990,
        "9b5cd03a36fbb8a627c64d98a5b5b126ead95a77720723944487311f0110b666",
    ),
    "whisper.safetensors": (
        WHISPER + "model.safetensors",
        151061672,
        "7ebd0e69e78190ffe1438491fa05cc1f5c1aa3a4c4db3bc1723adbb551ea2395",
    ),
    "face_landmarker.task": (
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        3758596,
        "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    ),
}


def valid(path, name):
    _, size, digest = FILES[name]
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == digest


def obtain(cache, name):
    url, size, _ = FILES[name]
    dest = cache / name
    if valid(dest, name):
        print("已校验", name, flush=True)
        return dest
    temp = cache / (name + ".part")
    temp.touch(exist_ok=True)
    failures = 0
    while (start := temp.stat().st_size) < size:
        stop = min(size, start + 48 * 1024**2)
        source = (
            url.replace("download.pytorch.org", "download-r2.pytorch.org")
            if failures % 2
            else url
        )
        headers = {"Range": f"bytes={start}-{stop - 1}"} if size > 2**20 else {}
        try:
            request = urllib.request.Request(source, headers=headers)
            with urllib.request.urlopen(request, timeout=60) as response:
                if response.status == 206:
                    if not response.headers.get("Content-Range", "").startswith(
                        f"bytes {start}-"
                    ):
                        raise OSError("下载位置不符")
                elif start:
                    raise OSError("服务器未返回续传片段")
                with temp.open("ab") as sink:
                    while block := response.read(2**20):
                        if sink.tell() + len(block) > size:
                            raise OSError("实际文件大于清单记录")
                        sink.write(block)
            if temp.stat().st_size == start:
                raise OSError("服务器未返回数据")
            print(name, f"{temp.stat().st_size * 100 / size:.1f}%", flush=True)
            failures = 0
        except OSError as exc:
            failures += 1
            if failures >= 10:
                raise RuntimeError(f"{name} 下载中断，重新运行可续传。") from exc
            time.sleep(min(20, 2**failures))
    if not valid(temp, name):
        temp.unlink()
        raise RuntimeError(f"{name} 校验失败，文件未安装。")
    temp.replace(dest)
    return dest


def convert(path, destination):
    if not valid(path, "unet.pth"):
        raise ValueError("口型权重校验失败。")
    import torch
    from safetensors.torch import save_file

    torch.set_num_threads(3)
    state = torch.load(path, map_location="cpu", weights_only=True, mmap=True)
    if state["conv_in.weight"].shape != (320, 8, 3, 3):
        raise ValueError("不兼容的口型权重。")
    weights = {key: value.half().contiguous() for key, value in state.items()}
    target = destination / "unet.safetensors"
    temp = destination / "unet.safetensors.part"
    save_file(weights, temp, metadata={"source": FILES["unet.pth"][2]})
    temp.replace(target)
    print("已转换本机推理权重", target.name, target.stat().st_size, flush=True)


def dependencies(cache):
    wheel = obtain(cache, TORCH)
    args = [
        sys.executable,
        "-m",
        "pip",
        "install",
        "--disable-pip-version-check",
        "--no-deps",
        "--require-hashes",
        "--no-compile",
        "--no-cache-dir",
        "--only-binary=:all:",
    ]
    with tempfile.TemporaryDirectory(dir=cache) as folder:
        target_dir = Path(folder) / "packages"
        lock = Path(folder) / "locked.txt"
        lock.write_text(
            (ROOT / "requirements-lipsync.txt").read_text(encoding="utf8")
            + f"\n{wheel.resolve().as_uri()} --hash=sha256:{FILES[TORCH][2]}\n",
            encoding="utf8",
        )
        subprocess.run(
            [*args, "--target", str(target_dir), "-r", str(lock)],
            check=True,
        )
        for item in target_dir.iterdir():
            if item.name in ("bin", "Scripts", "share", "__pycache__"):
                continue
            target = lipsync.LIB / item.name
            if item.is_dir():
                shutil.copytree(
                    item, target, dirs_exist_ok=True, copy_function=shutil.copyfile
                )
            else:
                shutil.copyfile(item, target)


def check():
    status = lipsync.status()
    if not status["available"]:
        raise RuntimeError(status["reason"])
    lipsync.activate()
    import numpy as np
    import torch
    from app.lipsync.tracking import detector
    from app.lipsync.inference import Animator

    with detector():
        pass
    model = Animator()
    features = model.features(np.zeros(16000, dtype=np.float32), 24)
    image = model.predict(
        np.full((1, 256, 256, 3), 115, dtype=np.uint8), features, [12]
    )
    if image.shape != (1, 256, 256, 3):
        raise RuntimeError("口型模型自检失败。")
    print(
        json.dumps(
            {
                "engine": status["engine"],
                "gpu": torch.cuda.get_device_name(),
                "ready": True,
            }
        )
    )


def main():
    parser = argparse.ArgumentParser(description="安装幕桥可选的本地口型同步组件")
    parser.add_argument("--check", action="store_true", help="只做本地推理自检")
    parser.add_argument("--cache", type=Path, default=lipsync.HOME / "downloads")
    parser.add_argument("--repair", action="store_true", help="重新安装并自检")
    args = parser.parse_args()
    if args.check or (not args.repair and lipsync.status()["available"]):
        return check()
    if os.name != "nt" or sys.version_info[:2] != (3, 12) or sys.maxsize <= 2**32:
        raise RuntimeError("请使用 Windows x64 和 Python 3.12。")
    if os.getenv("REEL_LIP_SYNC", "").lower() in ("off", "0", "false"):
        raise RuntimeError("已设置 REEL_LIP_SYNC 关闭此功能。请先启用再安装。")
    if not lipsync._has_cuda():
        raise RuntimeError("没有找到可用的 NVIDIA CUDA 显卡和驱动。")
    cache = args.cache.resolve()
    for path in (cache, lipsync.MODELS, lipsync.LIB):
        path.mkdir(parents=True, exist_ok=True)
    dependencies(cache)
    for name in FILES:
        if name in (TORCH, "unet.pth") or valid(lipsync.MODELS / name, name):
            continue
        publish_file(obtain(cache, name), lipsync.MODELS / name)
    lipsync.activate()
    convert(obtain(cache, "unet.pth"), lipsync.MODELS)
    check()
    print("口型同步已就绪。请刷新工作台。下载缓存可按需清理。")


if __name__ == "__main__":
    main()
