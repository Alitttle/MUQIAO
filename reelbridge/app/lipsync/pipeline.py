"""Stream decoded frames twice to bound memory for HD and 4K inputs."""

from __future__ import annotations

import math
import subprocess
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from .. import media
from . import ENGINE
from .directions import timeline, timing_steps
from .tracking import analyze


@dataclass(frozen=True)
class Video:
    path: Path
    width: int
    height: int
    fps: float
    duration: int
    offset: int = 0

    @property
    def length(self):
        return round(self.duration * self.fps / 1000)

    @classmethod
    def load(cls, source, meta, offset=0):
        w, h = meta["width"], meta["height"]
        if abs(meta.get("rotation", 0)) % 180 == 90:
            w, h = h, w
        if min(w, h) < 4:
            raise media.StudioError("画面太小，请更换视频或关闭口型同步。")
        fps = max(1, min(meta.get("fps") or 25, 30))
        return cls(source, w - w % 2, h - h % 2, fps, meta["duration"], offset)


@contextmanager
def stream(args, writing=False):
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    cmd = [
        media.tool("ffmpeg"),
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        *map(str, args),
    ]
    proc = subprocess.Popen(
        cmd,
        stdin=subprocess.PIPE if writing else subprocess.DEVNULL,
        stdout=subprocess.DEVNULL if writing else subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        creationflags=flags,
    )
    pipe = proc.stdin if writing else proc.stdout
    try:
        yield pipe
        pipe.close()
        if proc.wait(timeout=45):
            raise media.StudioError("读取口型画面失败，请检查视频编码与可用空间。")
    except (BrokenPipeError, subprocess.TimeoutExpired) as exc:
        raise media.StudioError("口型视频处理超时或中断，请检查原片并重试。") from exc
    finally:
        if proc.poll() is None:
            proc.kill()
        proc.wait()
        if not pipe.closed:
            pipe.close()


def frames(video, small=False):
    w, h = video.width, video.height
    if small and max(w, h) > 960:
        scale = 960 / max(w, h)
        w, h = max(2, round(w * scale)), max(2, round(h * scale))
    vf = f"fps={video.fps}:start_time=0,scale={w}:{h},setsar=1"
    args = [
        "-ss",
        f"{video.offset / 1000:.6f}",
        *media.input_args(video.path),
        "-map",
        "0:V:0",
        "-vf",
        vf,
        "-frames:v",
        video.length,
        "-an",
        "-threads",
        "2",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "pipe:1",
    ]
    with stream(args) as src:
        for _ in range(video.length):
            data = src.read(w * h * 3)
            if not data:
                break
            if len(data) != w * h * 3:
                raise media.StudioError("口型处理遇到损坏的画面，请更换原片。")
            yield np.frombuffer(data, np.uint8).reshape(h, w, 3)


def prepare(video, cues, targets, digest, progress=None):
    cv2.setNumThreads(1)
    plan = timeline(cues, targets, digest, video.fps, video.length, video.offset)
    if not any(plan):
        return plan, {}, {}
    found, reasons = analyze(
        frames(video, small=True), plan, video.width, video.height, progress
    )
    return plan, found, reasons


def report(video, cues, targets, selection):
    plan, found, reasons = selection
    counts = {}
    spans = []
    for index in sorted(found):
        key = plan[index].key
        counts[key] = counts.get(key, 0) + 1
        if spans and spans[-1]["key"] == key and spans[-1]["end"] == index:
            spans[-1]["end"] += 1
        elif len(spans) < 512:
            spans.append({"key": key, "start": index, "end": index + 1})
    skipped = {
        cue["key"]: (
            "skip"
            if targets.get(cue["key"]) == "skip"
            else reasons.get(cue["key"], "no_face")
        )
        for cue in cues
        if cue["key"] not in counts
    }
    # Keep a direct review point even when the optional range list is truncated.
    partial = {}
    for index, window in enumerate(plan):
        if window and index not in found and window.key in counts:
            info = partial.setdefault(window.key, {"first": index, "preserved": 0})
            info["preserved"] += 1
    planned = sum(w is not None for w in plan)
    return {
        "engine": ENGINE,
        "frames": len(found),
        "planned": planned,
        "fps": video.fps,
        "segments": len(counts),
        "total": len(cues),
        "skipped": skipped,
        "partial": partial,
        "ranges": spans,
        "state": (
            "skipped"
            if not counts
            else "partial"
            if skipped or len(found) < planned
            else "applied"
        ),
    }


def encode(video, found, dialogue, dest, model, progress=None, shifts=None):
    from .matte import composite, crop

    pcm = media.ffmpeg(
        *media.input_args(dialogue),
        "-map",
        "0:a:0",
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "f32le",
        "pipe:1",
    )
    features = model.features(np.frombuffer(pcm, dtype="<f4").copy(), video.fps)
    # Limit in-flight RGB frames independently of the GPU batch size.
    batch_size = max(
        1, min(model.batch_size, (96 * 1024**2) // (video.width * video.height * 3))
    )
    args = [
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{video.width}x{video.height}",
        "-r",
        video.fps,
        "-i",
        "pipe:0",
        "-an",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "14",
        "-preset",
        "veryfast",
        "-threads",
        "3",
        dest,
    ]
    count = 0
    with stream(args, writing=True) as sink:
        batch = []
        completed = 0

        def flush():
            nonlocal completed
            if not batch:
                return
            crops = np.stack([crop(image, face) for _, image, face in batch])
            indices = [index for index, _, _ in batch]
            steps = [shifts.get(index, 0) for index in indices] if shifts else None
            patches = model.predict(crops, features, indices, steps)
            for (_, image, face), patch in zip(batch, patches, strict=True):
                sink.write(memoryview(composite(image, face, patch)))
            completed += len(batch)
            if progress:
                progress("sync", completed, len(found))
            batch.clear()

        for i, image in enumerate(frames(video)):
            count += 1
            if i in found:
                batch.append((i, image, found[i]))
                if len(batch) >= batch_size:
                    flush()
            else:
                flush()
                sink.write(memoryview(image))
        flush()
    if abs(video.length - count) > max(2, math.ceil(0.25 * video.fps)):
        raise media.StudioError("原片画轨和音轨时长相差过大，请检查时间轴后重试。")


def preview_crop(video, selection):
    """Compact, stable crop per shot for single-line comparison. No landmarks leave the worker."""
    plan, found, _ = selection
    points = []
    previous = None
    group = []

    def append():
        if not group:
            return
        sample = [found[i] for i in group]
        points.append(
            [
                round(group[0] * 1000 / video.fps),
                round(
                    float(np.median([f.mouth[0, 0] for f in sample]))
                    * 1000
                    / video.width
                ),
                round(
                    float(np.median([f.mouth[0, 1] for f in sample]))
                    * 1000
                    / video.height
                ),
                round(
                    float(np.median([f.height for f in sample])) * 1000 / video.height
                ),
            ]
        )

    for i in sorted(found):
        if previous is not None and (
            plan[previous] != plan[i]
            or i - previous > 4
            or found[i].distance(found[previous]) > 0.38
        ):
            append()
            group = []
        group.append(i)
        previous = i
    append()
    return points[:48]


def render(
    source,
    meta,
    cues,
    dialogue,
    dest,
    *,
    targets=None,
    delays=None,
    digest=None,
    offset=0,
    progress=None,
    inspection=False,
):
    """Offset refers to the source video. The dialogue WAV starts at zero."""
    video = Video.load(source, meta, offset)
    targets = targets or {}
    selection = prepare(video, cues, targets, digest, progress)
    qc = report(video, cues, targets, selection)
    if qc["frames"]:
        if inspection:
            qc["crop"] = preview_crop(video, selection)
        if progress:
            progress("load", 0, len(selection[1]))
        from .inference import Animator

        shifts = timing_steps(
            cues, selection[0], selection[1], delays, video.fps, video.offset
        )
        if shifts:
            qc["delay_ms"] = {
                selection[0][i].key: delays[selection[0][i].key]
                for i, step in shifts.items()
                if step
            }
        encode(video, selection[1], dialogue, dest, Animator(), progress, shifts)
    if progress:
        progress("compose", 0, 0)
    return qc
