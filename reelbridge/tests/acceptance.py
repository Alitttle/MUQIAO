"""Real local API / Worker / FFmpeg acceptance on isolated data. No live platform calls."""

import argparse
import hashlib
import json
import shutil
import subprocess
from pathlib import Path

import sys

# Embedded Python does not add the script directory to its search path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_runtime import ROOT, temp
from fastapi.testclient import TestClient
from app.db import engine
from app.schema import upgrade
from app.sample import sample_files
from app.main import app
from app import media
from app.worker import claim, run_one

args = argparse.ArgumentParser()
args.add_argument("--lip-sync", action="store_true", help="Render all masters with the local lip model")
args.add_argument("--matrix", action="store_true", help="Render all 3 episodes × 4 markets")
args.add_argument(
    "--evidence", action="store_true", help="Write a verified sample and the measured results"
)
args.add_argument("--output", type=Path, help="Write the current render set to a separate verification folder")
args = args.parse_args()
destination = args.output or (ROOT / "evidence" if args.evidence else None)

upgrade()
client = TestClient(app, headers={"X-Reel-Request": "studio"})
api = "/api/v1"
checks = []
renders = []


def request(method, path, expected=200, **kwargs):
    response = client.request(method, api + path, **kwargs)
    assert response.status_code == expected, (
        method,
        path,
        expected,
        response.status_code,
        response.text[:400],
    )
    return response


def check(name):
    checks.append(name)
    print("PASS", name, flush=True)


def state():
    return request("GET", "/workspace").json()


def drain(gpu=False):
    while work := claim():
        if gpu:
            subprocess.run([sys.executable, "-m", "app.worker", *work], cwd=ROOT, timeout=2700, check=True)
        else:
            run_one(*work)


def job(loc, kind, **kwargs):
    import uuid

    payload = {"kind": kind, "key": uuid.uuid4().hex, **kwargs}
    path = "/localizations/" + loc + "/jobs"
    ident = request("POST", path, 202, json=payload).json()["id"]
    assert request("POST", path, 202, json=payload).json()["id"] == ident
    drain(gpu=kind == "render" and args.lip_sync)
    result = next(j for j in state()["jobs"] if j["id"] == ident)
    assert result["state"] == "succeeded", (kind, result["error"])
    assert result["result"]["usage"]["local_api_fee_usd"] == 0
    assert request("POST", path, 202, json=payload).json()["id"] == ident
    return result


def upload_episode(project, number):
    path = ROOT / "samples" / sample_files()[number - 1]["video"]["file"]
    with path.open("rb") as f:
        result = request(
            "POST",
            f"/projects/{project}/episodes",
            202,
            data={"rights": "true", "title": f"流程验证 {number}"},
            files={"file": (path.name, f, "video/mp4")},
        ).json()
    drain()
    ep = next(x for x in state()["episodes"] if x["id"] == result["episode"])
    assert ep["state"] == "ready" and ep["source"] == "" and ep["meta"]["duration"] == 36_000
    assert request("GET", "/assets/" + ep["original"]).content == path.read_bytes()
    return ep


def localize(ep, loc, first, fixture=False):
    import uuid

    lid = loc["id"]
    if fixture:
        rev = request("GET", "/localizations/" + lid).json()["revision"]
        if not rev:
            job(lid, "translate")
            rev = request("GET", "/localizations/" + lid).json()["revision"]
    else:
        job(lid, "translate")
        rev = request("GET", "/localizations/" + lid).json()["revision"]
    assert rev["segments"] and all(s["target"] for s in rev["segments"])
    if first:
        request(
            "POST",
            "/localizations/" + lid + "/jobs",
            409,
            json={"kind": "tts", "base": rev["id"], "key": uuid.uuid4().hex},
        )
    # The original cue sheet gives known editing marks and character names for the human correction step.
    rows = json.loads((ROOT / "samples/script.json").read_text("utf-8"))[ep["number"] - 1]["lines"]
    assert len(rows) == len(rev["segments"]), (
        "Inspect the transcript against the source cue sheet before approval."
    )
    edited = [
        {**c, "speaker": row[2], "start": row[0], "end": row[1]}
        for c, row in zip(rev["segments"], rows, strict=True)
    ]
    rid = request(
        "POST", "/localizations/" + lid + "/revisions", 201, json={"base": rev["id"], "segments": edited}
    ).json()["id"]
    if first:
        request(
            "POST",
            "/localizations/" + lid + "/revisions",
            409,
            json={"base": rev["id"], "segments": edited},
        )
    rev = request("GET", "/localizations/" + lid + "?revision=" + rid).json()["revision"]
    rid = rev["id"]
    request("POST", f"/revisions/{rid}/approve")
    srt = request("GET", f"/revisions/{rid}/export?format=srt").text
    assert "-->" in srt and request("GET", f"/revisions/{rid}/export?format=vtt").text.startswith(
        "WEBVTT"
    )
    job(lid, "tts", base=rid)
    takes = request("GET", "/localizations/" + lid).json()["takes"]
    assert len(takes) == len(rev["segments"])
    selected = {t["cue"]: t["id"] for t in takes}
    request(
        "POST",
        "/localizations/" + lid + "/jobs",
        409,
        json={"kind": "render", "key": uuid.uuid4().hex, "base": rid, "takes": selected},
    )
    for t in takes:
        request("POST", f"/takes/{t['id']}/approve")
    background = None
    if first:
        # Synthetic fixture exercises the same WAV import path as an authorized actor recording.
        voice = request("GET", "/assets/" + takes[0]["asset"]).content
        assert voice[:4] == b"RIFF"
        request(
            "POST",
            f"/revisions/{rid}/recordings",
            201,
            data={"rights": "true", "cue": takes[0]["cue"]},
            files={"file": ("recorded-line.wav", voice, "audio/wav")},
        )
        imported = next(
            t for t in request("GET", "/localizations/" + lid).json()["takes"] if t["mode"] == "human"
        )
        request("POST", f"/takes/{imported['id']}/approve")
        selected[imported["cue"]] = imported["id"]
        bed = Path(temp.name) / "bed.wav"
        media.ffmpeg(
            "-f", "lavfi", "-i", "sine=frequency=180:duration=5", "-filter:a", "volume=0.05", bed
        )
        background = request(
            "POST",
            f"/revisions/{rid}/recordings",
            201,
            data={"rights": "true", "background": "true"},
            files={"file": ("bed.wav", bed.read_bytes(), "audio/wav")},
        ).json()["id"]
    render = job(lid, "render", base=rid, takes=selected, background=background, quality="high",
                 lip_sync=args.lip_sync)
    master = next(m for m in state()["media"] if m["id"] == render["result"]["media"])
    out = Path(temp.name) / f"{lid}.mp4"
    out.write_bytes(request("GET", "/assets/" + master["asset"]).content)
    qc = media.probe(out)
    assert (
        qc["video_codec"] == "h264" and "aac" in qc["audio_codecs"] and abs(qc["duration"] - ep["meta"]["duration"]) < 300
    )
    media.ffmpeg(*media.input_args(out), "-f", "null", "-")
    assert master["manifest"]["takes"] == selected and master["manifest"]["qc"]["frame_decoded"]
    sync = master["manifest"]["qc"].get("lip_sync")
    if args.lip_sync:
        assert sync and sync["segments"] == len(selected) and sync["frames"] > 250, sync
    else:
        assert sync is None
    filename = f"ep{ep['number']:02d}-{loc['locale']}"
    if destination:
        dest = destination
        dest.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(out, dest / (filename + ".mp4"))
        (dest / (filename + ".srt")).write_text(srt, "utf-8")
        sample = request("GET", f"/examples/{ep['number']}/{loc['locale']}", 206, headers={"range": "bytes=0-31"})
        assert len(sample.content) == 32 and b"ftyp" in sample.content
    renders.append(
        {
            "episode": ep["number"],
            "locale": loc["locale"],
            "file": filename + ".mp4",
            "duration_ms": qc["duration"],
            "size": out.stat().st_size,
            "render_seconds": render["elapsed"],
            "lip_sync": sync,
            "sha256": hashlib.sha256(out.read_bytes()).hexdigest(),
        }
    )
    if first:
        pub = {
            "media": master["id"],
            "platform": "YouTube",
            "title": "隔离验收",
            "account": "local-test",
        }
        request("POST", "/publications", 409, json=pub)
        request(
            "POST",
            "/media/" + master["id"] + "/review",
            json={"decision": "approved", "comment": "本地审核流程验收"},
        )
        frozen = out.read_bytes()
        for platform, host in {
            "TikTok": "www.tiktok.com",
            "YouTube": "www.youtube.com",
            "Facebook": "www.facebook.com",
            "Instagram": "www.instagram.com",
            "LinkedIn": "www.linkedin.com",
        }.items():
            pid = request("POST", "/publications", 201, json={**pub, "platform": platform}).json()["id"]
            request("PUT", "/publications/" + pid, json={"status": "manual"})
            request(
                "PUT",
                "/publications/" + pid,
                json={"status": "published", "url": f"https://{host}/local-acceptance-fixture"},
            )
        request(
            "POST",
            "/localizations/" + lid + "/revisions",
            201,
            json={
                "base": rid,
                "segments": [{**c, "target": c["target"] + "!"} for c in rev["segments"]],
            },
        )
        assert request("GET", "/assets/" + master["asset"]).content == frozen
        assert all(p["media"] == master["id"] for p in state()["publications"])
        check("字幕审核、并发版本检查、SRT/VTT、配音审核、录音与背景音导入、真实烧录及全片解码")
        check("五平台人工回执、成片审核门禁、上游编辑后历史版本保持一致")
    else:
        request("POST", "/media/" + master["id"] + "/review", json={"decision": "approved"})
    print("RENDER", ep["number"], loc["locale"], qc["duration"], flush=True)


try:
    request("GET", "/workspace", 401)
    request("POST", "/session/start")
    w = state()
    assert len(w["episodes"]) == 3 and len(w["localizations"]) == 12
    p = request(
        "POST",
        "/projects",
        201,
        json={
            "name": "独立验收",
            "locales": ["es-MX", "pt-BR", "ja-JP", "en-US"],
            "voices": {"林夏": "A", "周叔": "B"},
        },
    ).json()["id"]
    ep = upload_episode(p, 1)
    loc = next(
        item for item in state()["localizations"] if item["episode"] == ep["id"] and item["locale"] == "es-MX"
    )
    asr = job(loc["id"], "asr")
    ep = next(e for e in state()["episodes"] if e["id"] == ep["id"])
    assert ep["detection"]["language"] == "en" and not ep["source"]
    transcript = request("GET", "/localizations/" + loc["id"]).json()["transcript"]
    assert all(0 < x["end"] - x["start"] < 7000 for x in transcript), transcript
    anon = [x["speaker"] for x in transcript]
    assert anon == ["说话人 1", "说话人 2"] * 3, anon
    request("PUT", "/episodes/" + ep["id"] + "/source", json={"source": "en"})
    check("上传原片、英语识别与时间戳转录、六段双人声纹分组、用户确认源语言")
    localize(ep, loc, True)
    if args.matrix:
        for number in (1, 2, 3):
            e = ep if number == 1 else upload_episode(p, number)
            targets = [t for t in state()["localizations"] if t["episode"] == e["id"]]
            if number != 1:
                job(targets[0]["id"], "asr")
                request("PUT", "/episodes/" + e["id"] + "/source", json={"source": "en"})
            for target in targets:
                if target["id"] != loc["id"]:
                    localize(e, target, False)
        assert len(renders) == 12 and len({(r["episode"], r["locale"]) for r in renders}) == 12
        check("三集 × 四个 Locale，各自产出可解码的新成片")
    # Independent local team and read-only member boundaries, using ordinary application APIs.
    other = TestClient(app, headers={"X-Reel-Request": "studio"})
    other.post(api + "/session/start")
    assert other.get(api + "/assets/" + ep["original"]).status_code == 404
    request(
        "POST",
        "/members",
        json={
            "login": "review-readonly",
            "password": "test-only-1234",
            "name": "验收观察员",
            "role": "Viewer",
        },
    )
    other.post(api + "/session/login", json={"login": "review-readonly", "password": "test-only-1234"})
    assert other.get(api + "/assets/" + ep["original"]).status_code == 200
    assert (
        other.post(api + "/projects", json={"name": "只读测试", "locales": ["en-US"]}).status_code == 403
    )
    check("组织文件隔离与只读成员权限")
    # Failed input remains isolated and retries are bounded.
    failed = request(
        "POST",
        f"/projects/{p}/episodes",
        202,
        data={"rights": "true"},
        files={"file": ("bad.mp4", b"not a video", "video/mp4")},
    ).json()
    for attempt in range(3):
        drain()
        j = next(j for j in state()["jobs"] if j["id"] == failed["job"])
        assert j["state"] == "failed" and j["error"]
        request("POST", f"/jobs/{j['id']}/retry", 409 if attempt == 2 else 200)
    check("无效素材失败定位和有限重试")
    if destination:
        (destination / "acceptance.json").write_text(
            json.dumps(
                {
                    "checks": checks,
                    "asr": ep["detection"],
                    "renders": renders,
                    "receipt": "本地测试回执",
                    "imported_voice": "合成 WAV 作为录音导入测试夹具",
                },
                ensure_ascii=False,
                indent=2,
            ),
            "utf-8",
        )
finally:
    engine.dispose()
    temp.cleanup()
