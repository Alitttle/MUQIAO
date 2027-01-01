"""Disposable GPU process for a selected take or a full draft. No version is created."""

import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from .. import media
from ..db import DATA, ROOT


def create(source, meta, digest, cue, take, target, locale, stop, delay_ms=0):
    with tempfile.TemporaryDirectory(prefix="lip-preview-", dir=DATA) as folder:
        work = Path(folder)
        spec = {
            "source": str(source),
            "meta": meta,
            "digest": digest,
            "cue": cue,
            "take": str(take),
            "target": target,
            "delay_ms": delay_ms,
            "locale": locale,
            "work": str(work),
        }
        report = process(work, spec, 180, stop)
        return (work / "preview.mp4").read_bytes(), report


def process(work, spec, timeout, stop):
    # Never terminate a shared worker. This short-lived child owns only this preview.
    deadline = time.monotonic() + timeout
    with tempfile.TemporaryFile(dir=work) as spec_input:
        spec_input.write(json.dumps(spec).encode())
        spec_input.seek(0)
        with subprocess.Popen(
            [sys.executable, "-m", "app.lipsync.preview"],
            stdin=spec_input,
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ) as child:
            try:
                while child.poll() is None:
                    if stop.is_set():
                        raise media.StudioError("已停止试配。")
                    if time.monotonic() >= deadline:
                        raise media.StudioError(
                            "口型生成超时，请稍后重试或改为单句试听。"
                        )
                    try:
                        child.wait(timeout=0.2)
                    except subprocess.TimeoutExpired:
                        continue
            finally:
                if child.poll() is None:
                    # Let an active encoder unwind its pipes before the hard stop.
                    (work / "stop").touch()
                    try:
                        child.wait(timeout=0.55)
                    except subprocess.TimeoutExpired:
                        child.kill()
    result = work / "result.json"
    if child.returncode or not result.is_file():
        raise media.StudioError("口型预览未完成，请检查本机模型和可用显存后再试。")
    report = json.loads(result.read_bytes())
    if "error" in report:
        raise media.StudioError(report["error"])
    return report


def draft(work, source, meta, digest, clips, cues, bed, locale, stop):
    payload = {
        "work": str(work),
        "source": str(source),
        "meta": meta,
        "digest": digest,
        "clips": [str(c) for c in clips],
        "cues": cues,
        "bed": str(bed) if bed else None,
        "locale": locale,
    }
    return process(work, payload, 2700, stop)


def cancellation(work):
    def check(*_):
        if (work / "stop").exists():
            raise media.StudioError("已停止试配。")

    return check


def episode(source, meta, digest, clips, cues, bed, locale, work):
    qc = media.compose(
        Path(source),
        meta,
        cues,
        [Path(c) for c in clips],
        Path(bed) if bed else None,
        work / "preview.mp4",
        work,
        "preview",
        locale=locale,
        audition=True,
        lip_sync=True,
        source_digest=digest,
        progress=cancellation(work),
    )
    return {"frames": qc["lip_sync"]["frames"]}


def build(source, meta, digest, cue, take, target, locale, work, delay_ms=0):
    start = max(0, cue["start"] - 160)
    end = min(start + 6000, meta["duration"], cue["end"] + 240)
    # Keep the full slot length for time fitting, then trim the preview audio.
    part = {**cue, "start": cue["start"] - start, "end": cue["end"] - start}
    qc = media.compose(
        Path(source),
        {**meta, "duration": end - start},
        [part],
        [Path(take)],
        None,
        work / "preview.mp4",
        work,
        "preview",
        locale=locale,
        audition=True,
        lip_sync=True,
        lip_targets={cue["key"]: target},
        lip_delays={cue["key"]: delay_ms} if delay_ms else {},
        source_digest=digest,
        offset=start,
        progress=cancellation(work),
    )
    return {
        "start": start,
        "frames": qc["lip_sync"]["frames"],
        "crop": qc["lip_sync"]["crop"],
    }


if __name__ == "__main__":
    payload = json.load(sys.stdin.buffer)
    path = Path(payload.pop("work"))
    try:
        render = episode if "clips" in payload else build
        info = render(work=path, **payload)
    except media.StudioError as error:
        info = {"error": str(error)}
    (path / "result.json").write_text(json.dumps(info), encoding="utf-8")
