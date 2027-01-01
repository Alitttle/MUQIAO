"""Local, opt-in dialogue-driven lip sync. No ML libraries in the web server."""

from __future__ import annotations

import ctypes
import os
import sys
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HOME = ROOT / ".tools" / "lipsync"
LIB = HOME / "python"
MODELS = HOME / "models"
ENGINE = "MuseTalk 1.5"
WEIGHTS = (
    "face_landmarker.task",
    "whisper.safetensors",
    "mel.json",
    "unet.json",
    "unet.safetensors",
    "vae.json",
    "vae.safetensors",
)


@lru_cache(maxsize=1)
def _has_cuda():
    try:
        driver = (
            ctypes.WinDLL("nvcuda.dll")
            if os.name == "nt"
            else ctypes.CDLL("libcuda.so.1")
        )
        count = ctypes.c_int()
        return (
            driver.cuInit(0) == 0
            and driver.cuDeviceGetCount(ctypes.byref(count)) == 0
            and count.value > 0
        )
    except (AttributeError, OSError):
        return False


def status():
    if os.getenv("REEL_LIP_SYNC", "auto").lower() in ("off", "0", "false"):
        reason = "管理员已关闭数字人口型同步。"
    elif not all((MODELS / name).is_file() for name in WEIGHTS) or not all(
        (LIB / name).is_dir()
        for name in ("torch", "diffusers", "mediapipe", "cv2", "safetensors")
    ):
        reason = "本机尚未安装数字人口型模型。"
    elif not _has_cuda():
        reason = "口型同步需要可用的 NVIDIA 显卡和驱动。"
    else:
        reason = ""
    return {"available": not reason, "reason": reason, "engine": ENGINE}


def activate():
    """Run in a disposable worker process only."""
    location = str(LIB)
    if location not in sys.path:
        sys.path.insert(0, location)
    for name in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_DISABLE_TELEMETRY"):
        os.environ[name] = "1"
    os.environ.setdefault("OMP_NUM_THREADS", "2")
    os.environ.setdefault("OPENCV_FOR_THREADS_NUM", "1")
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")


def synchronize(*args, preview=False, **kwargs):
    from ..media import StudioError

    available = status()
    if not available["available"]:
        raise StudioError(available["reason"] + " 可关闭口型同步，继续合成配音和字幕。")
    activate()
    try:
        from filelock import FileLock, Timeout
        from ..db import DATA
        from .pipeline import render

        try:
            with FileLock(str(DATA / "lipsync.lock"), timeout=0 if preview else 120):
                return render(*args, inspection=preview, **kwargs)
        except Timeout as exc:
            raise StudioError("本机正在处理另一段口型，请稍后再试。") from exc
    except StudioError:
        raise
    except (ImportError, OSError, RuntimeError, MemoryError) as exc:
        if isinstance(exc, MemoryError) or "out of memory" in str(exc).lower():
            raise StudioError(
                "显存不足，请关闭占用显卡的应用后重试，或关闭口型同步。"
            ) from exc
        raise StudioError(
            "口型处理未完成，请检查本机模型、显卡驱动和磁盘空间，或关闭口型同步后重试。"
        ) from exc
