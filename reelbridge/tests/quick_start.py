"""Start a new project from one file and check the automatic transition into transcription."""
import json
from pathlib import Path
from uuid import uuid4

import sys

# Embedded Python does not add the script directory to its search path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_runtime import ROOT, temp
from fastapi.testclient import TestClient
from app import media
from app.db import Session, engine, User
from app.main import app
from app.ops_models import OpsSwitch
from app.schema import upgrade
from app.worker import claim, run_one

upgrade()
headers = {"X-Reel-Request": "studio"}
team, viewer, outsider = [TestClient(app, headers=headers) for _ in range(3)]
api = "/api/v1"
movie = (ROOT / "samples" / "ep1.mp4").read_bytes()


def upload(key=None, code=202, client=team, data=movie, filename="第 01 集.mp4", **params):
    form = {"name": "我的第一集", "target": "ja-JP", "rights": True, "key": key or uuid4().hex, **params}
    r = client.post(api + "/start", data=form, files={"file": (filename, data, "video/mp4")})
    assert r.status_code == code, (r.status_code, r.text[:240], code)
    return r.json()


def snapshot():
    return team.get(api + "/workspace").json()


def counts():
    w = snapshot()
    return tuple(len(w[k]) for k in ["projects", "episodes", "localizations", "jobs"]) + (
        len(list((Path(temp.name) / "objects").glob("*"))),
    )


def work(jid):
    ticket = claim()
    assert ticket and ticket[0] == jid, (jid, ticket)
    run_one(*ticket)
    job = next(j for j in snapshot()["jobs"] if j["id"] == jid)
    assert job["state"] == "succeeded", job
    return job["result"]


def switch(key, enabled):
    with Session.begin() as db:
        db.merge(OpsSwitch(key="provider:" + key, enabled=enabled))


try:
    upload(client=team, code=401)
    for client in (team, outsider):
        assert client.post(api + "/session/start").status_code == 200
    owner = snapshot()["user"]["id"]
    viewer_account = {"login": "start-reader", "password": "isolated-qa-only"}
    made = team.post(api + "/members", json=dict(name="只读成员", role="Viewer", **viewer_account))
    assert made.is_success, made.text
    assert viewer.post(api + "/session/login", json=viewer_account).is_success
    before = counts()
    upload(client=viewer, code=403)
    for kw in (dict(rights=False), dict(name="  "), dict(target="invalid"),
               dict(filename="bad.txt"), dict(data=b""), dict(key="tiny")):
        upload(**kw, code=422)
    switch("inspect", False)
    upload(code=409)
    switch("inspect", True)
    assert counts() == before
    print("PASS invalid input, role, service pause, transaction and staged object cleanup", flush=True)
    key = uuid4().hex
    result = upload(key)
    assert tuple(n + 1 for n in before) == counts(), (before, counts())
    assert upload(key) == result
    upload(key, code=409, target="pt-BR")
    upload(key, code=409, name="另一个剧集")
    assert tuple(n + 1 for n in before) == counts()
    loc_path = api + "/localizations/" + result["loc"]
    assert outsider.get(loc_path).status_code == 404
    source_path = api + "/episodes/" + result["episode"] + "/source"
    assert team.put(source_path, json={"source":"en"}).status_code == 409
    print("PASS one project, one episode, one track, retry, conflicting input and isolation", flush=True)
    job = work(result["job"])
    assert job["metadata"]["audio_tracks"] > 0
    transcription = work(job["transcription"])
    assert transcription["segments"] == 6 and transcription["language"] == "en", transcription
    w = snapshot()
    ep = next(e for e in w["episodes"] if e["id"] == result["episode"])
    track = next(row for row in w["localizations"] if row["id"] == result["loc"])
    assert not ep["source"] and ep["transcript_count"] == 6 and ep["state"] == "ready"
    assert not track["latest"] and not track["complete"] and track["locale"] == "ja-JP"
    assert track["segments"] == track["recorded"] == track["approved_takes"] == 0
    assert claim() is None
    assert upload(key) == result
    assert claim() is None
    print("PASS real FFmpeg + speech recognition; no implicit source or subtitle approval", flush=True)
    manual = upload(transcribe=False, target="es-MX")
    assert "transcription" not in work(manual["job"]) and claim() is None
    switch("asr", False)
    paused = upload()
    assert "暂停" in work(paused["job"])["notice"] and claim() is None
    switch("asr", True)
    silent = Path(temp.name) / "muted.mp4"
    media.ffmpeg("-i", str(ROOT / "samples" / "ep1.mp4"), "-an", "-c:v", "copy", str(silent))
    quiet = upload(data=silent.read_bytes())
    assert "没有音轨" in work(quiet["job"])["notice"] and claim() is None
    def pair(action="translate", **cue):
        return json.dumps({
            "source": "es", "original_language": "en", "action": action,
            "segments": [{"key": "a", "speaker": "林夏", "source": "¿Dónde está la estación?",
                          "start": 321, "end": 5310, "lang": "en", **cue}],
        }, ensure_ascii=False)

    state = counts()
    upload(subtitles=pair(), code=422)
    for invalid in ("{", pair(end=91000), pair(end=300), pair(source=""),
                    pair(target="原译文"), pair("import", target="This is still English.")):
        upload(subtitles=invalid, transcribe=False, code=422)
        assert counts() == state
    retry = uuid4().hex
    paired = upload(retry, subtitles=pair(), transcribe=False)
    assert upload(retry, subtitles=pair(), transcribe=False) == paired
    upload(retry, subtitles=pair(start=322), transcribe=False, code=409)
    status = work(paired["job"])
    assert "transcription" not in status and status["subtitles"] == 1
    work(status["translation"])
    detail = team.get(api + "/localizations/" + paired["loc"]).json()
    row = detail["revision"]["segments"][0]
    assert (row["lang"], row["start"], row["end"], row["speaker"]) == ("es", 321, 5310, "林夏")
    assert detail["episode"]["source"] == "en" and detail["revision"]["language"] == "en"
    assert detail["revision"]["number"] == 1 and detail["revision"]["review"] != "approved"
    assert any("ぁ" <= c <= "ヿ" for c in row["target"]), row
    assert claim() is None
    print("PASS paired upload validates both sources, retries and rolls back invalid timings; translated ES to JA on English audio", flush=True)

    switch("translate", False)
    paused = upload(subtitles=pair(), transcribe=False)
    assert "暂停" in work(paused["job"])["notice"]
    source_only = team.get(api + "/localizations/" + paused["loc"]).json()
    assert source_only["transcript"][0]["lang"] == "es" and not source_only["revision"]
    linked = upload(subtitles=pair("import", target="駅はどこですか？"), transcribe=False)
    assert work(linked["job"])["revision"]
    saved = team.get(api + "/localizations/" + linked["loc"]).json()
    assert saved["revision"]["segments"][0]["target"] == "駅はどこですか？"
    assert saved["revision"]["segments"][0]["lang"] == "es" and saved["episode"]["source"] == "en"
    assert claim() is None
    switch("translate", True)
    print("PASS services paused preserve source and accept existing translations without scheduling AI", flush=True)
    demoted = upload()
    demoted_pair = upload(subtitles=pair(), transcribe=False)
    with Session.begin() as db:
        db.get(User, owner).role = "Viewer"
    # Same-second jobs use id as the tie-breaker.
    denied = {demoted["job"], demoted_pair["job"]}
    for _ in range(2):
        ticket = claim()
        assert ticket[0] in denied
        denied.remove(ticket[0])
        run_one(*ticket)
        done = next(j for j in snapshot()["jobs"] if j["id"] == ticket[0])
        assert "权限" in done["result"]["notice"]
    assert claim() is None
    print("PASS manual import, paused recognition, silent video and revoked role before inspection")
finally:
    for c in (team, viewer, outsider):
        c.close()
    engine.dispose()
    temp.cleanup()
