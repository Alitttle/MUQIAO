"""A real upload at 25 fps, with no shot list. Same shot twice, second line is off-screen."""

import hashlib
import json
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_runtime import ROOT, temp  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from app import media  # noqa: E402
from app.db import engine  # noqa: E402
from app.lipsync.directions import SHOTS  # noqa: E402
from app.main import app  # noqa: E402
from app.schema import upgrade  # noqa: E402
from app.worker import claim  # noqa: E402


def imported_clip(folder):
    # A deliberately different crop, frame rate, container, hash and aspect ratio.
    shot = folder / "take.mp4"
    media.ffmpeg(
        "-ss",
        "2.5",
        *media.input_args(ROOT / "samples/motion-ep1.mp4"),
        "-t",
        "3",
        "-an",
        "-vf",
        "fps=25,scale=432:768,crop=432:540:0:40,pad=720:540:144:0,setsar=1",
        "-c:v",
        "libx264",
        "-threads",
        "2",
        "-crf",
        "14",
        shot,
    )
    upload = folder / "upload.mp4"
    media.ffmpeg("-stream_loop", "1", *media.input_args(shot), "-c", "copy", upload)
    meta = media.probe(upload)
    assert meta["fps"] == 25 and meta["duration"] == 6000 and meta["audio_tracks"] == 0
    assert hashlib.sha256(upload.read_bytes()).hexdigest() not in SHOTS
    return upload


def differences(video):
    import numpy as np

    # The two scenes have identical source frames, text, duration and encoding.
    # Check actual pixel changes above the subtitles as well as the job report.
    raw = media.ffmpeg(
        *media.input_args(video),
        "-an",
        "-vf",
        "crop=720:380:0:0",
        "-pix_fmt",
        "gray",
        "-f",
        "rawvideo",
        "pipe:1",
    )
    gray = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 380, 720)
    assert len(gray) == 150
    delta = np.abs(gray[:75].astype(np.int16) - gray[75:])
    # Reject unchanged output or a change that affects the entire scene.
    changed = (delta[:, 160:360, 230:530] > 18).sum(axis=(1, 2))
    assert np.count_nonzero(changed > 160) > 45, np.percentile(changed, [10, 50, 90])
    assert np.mean(delta[:, :135]) < 3, "Non-mouth region changed too much"
    return int(np.median(changed))


def run(client, work):
    def req(method, path, **kw):
        r = client.request(method, "/api/v1" + path, **kw)
        assert r.is_success, (path, r.status_code, r.text[:180])
        return r

    def wait(ticket):
        job = claim()
        assert job and job[0] == ticket
        subprocess.run(
            [sys.executable, "-m", "app.worker", *job],
            cwd=ROOT,
            check=True,
            timeout=300,
        )
        state = req("GET", "/workspace").json()
        j = next(j for j in state["jobs"] if j["id"] == ticket)
        assert j["state"] == "succeeded", j["error"]
        return state

    req("POST", "/session/start")
    upload = imported_clip(work)
    rows = [
        dict(
            key=k,
            start=i * 3000,
            end=(i + 1) * 3000,
            speaker="林夏",
            source="Has the last train left yet?",
            target="終電はもう出ましたか？",
        )
        for i, k in enumerate(("visible", "narration"))
    ]
    text = dict(action="import", source="en", original_language="en", segments=rows)
    data = dict(
        name="无镜头表的横屏素材",
        target="ja-JP",
        transcribe=False,
        rights=True,
        key=uuid4().hex,
        subtitles=json.dumps(text, ensure_ascii=False),
    )
    start = req(
        "POST",
        "/start",
        data=data,
        files={"file": (upload.name, upload.read_bytes(), "video/mp4")},
    ).json()
    wait(start["job"])
    url = "/localizations/" + start["loc"]
    result = req("GET", url).json()
    ep = result["episode"]
    assert not ep["sample"] and ep["meta"]["fps"] == 25
    rev = result["revision"]["id"]

    def confirm(stage, **kwargs):
        body = dict(base=rev, stage=stage, start_next=True, key=uuid4().hex, **kwargs)
        return wait(req("POST", url + "/confirm", json=body).json()["job"])

    confirm("subtitles")
    takes = {t["cue"]: t["id"] for t in req("GET", url).json()["takes"]}
    state = confirm(
        "voices",
        takes=takes,
        lip_sync=True,
        lip_targets={"narration": "skip"},
        lip_delays={"visible": 80},
    )
    item = next(m for m in state["media"] if m["loc"] == start["loc"])
    report = item["manifest"]["qc"]["lip_sync"]
    assert report["skipped"] == {"narration": "skip"} and report["segments"] == 1, (
        report
    )
    assert report["fps"] == 25 and 55 <= report["frames"] <= 75
    assert item["manifest"]["lip_delays"] == report["delay_ms"] == {"visible": 80}
    assert all(r["key"] == "visible" and r["end"] <= 75 for r in report["ranges"])
    assert req("GET", "/assets/" + ep["original"]).content == upload.read_bytes()
    out = work / "production.mp4"
    out.write_bytes(req("GET", "/assets/" + item["asset"]).content)
    probe = media.probe(out)
    assert probe["audio_languages"] == ["jpn"] and abs(probe["duration"] - 6000) < 70
    pixels = differences(out)
    print(
        "PASS new upload without shot metadata, original intact, Japanese dub at 25 fps,",
        report["frames"],
        "of 75 frames processed, median local pixel difference count",
        pixels,
    )


if __name__ == "__main__":
    upgrade()
    try:
        with TestClient(app, headers={"X-Reel-Request": "studio"}) as client:
            run(client, Path(temp.name))
    finally:
        engine.dispose()
        temp.cleanup()
