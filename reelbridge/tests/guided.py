"""Atomic confirmations for the guided editor, with real job inputs and three roles."""
import sys
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_runtime import temp
from fastapi.testclient import TestClient
from app.main import app
from app.db import Asset, Session, Take, engine
from app.ops_models import OpsSwitch
from app.schema import upgrade

upgrade()
owner, outsider, reviewer, editor, viewer = [
    TestClient(app, headers={"X-Reel-Request": "studio"}) for _ in range(5)
]
root = "/api/v1"


def call(path, body=None, client=owner, code=200):
    res = client.post(root + path, json=body)
    assert res.status_code == code, (path, res.status_code, code, res.text[:220])
    return res.json()


def switch(kind, enabled):
    with Session.begin() as db:
        db.merge(OpsSwitch(key="provider:" + kind, enabled=enabled))


def get(path="/workspace"):
    r = owner.get(root + path)
    assert r.is_success, r.text
    return r.json()


try:
    for c in (owner, outsider):
        call("/session/start", client=c)
    for role, client in [("Reviewer", reviewer), ("Editor", editor), ("Viewer", viewer)]:
        info = {"login": "guided-" + role.lower(), "password": "local-testing-1234"}
        made = owner.post(root + "/members", json={**info, "name": role, "role": role})
        assert made.is_success, made.text
        call("/session/login", info, client)

    w = get()
    first = next(ep for ep in w["episodes"] if ep["number"] == 1)
    assert first["filename"] == w["sample_edition"] == "motion-ep1.mp4"
    bed = next(a for a in w["backgrounds"] if a["sample"] and a["project"] == first["project"])
    assert call("/samples/current")["project"] == first["project"]
    call("/samples/current", client=editor)
    call("/samples/current", client=reviewer, code=403)
    assert get()["projects"] == w["projects"]
    with Session.begin() as db:
        # Simulate the immutable first episode of a previous installation.
        db.get(Asset, first["original"]).key = "sample/previous-edition.mp4"
    added = call("/samples/current")
    assert added["project"] != first["project"] and call("/samples/current") == added
    assert len(get()["projects"]) == len(w["projects"]) + 1
    assert next(ep for ep in get()["episodes"] if ep["id"] == first["id"])["original"] == first["original"]
    print("PASS same edition is idempotent, older workspaces keep the original sample")

    tracks = [track for track in w["localizations"] if track["episode"] == first["id"]]
    loc = next(track for track in tracks if track["locale"] == "ja-JP")
    path = "/localizations/" + loc["id"]
    confirm = path + "/confirm"
    draft = get(path)["revision"]
    lines = draft["segments"]
    lines[0]["target"] += "…"
    data = {"stage": "subtitles", "key": uuid4().hex, "base": draft["id"],
            "start_next": True, "segments": lines}
    call(confirm, data, outsider, 404)
    for c in (reviewer, viewer, editor):
        call(confirm, data, c, 403)
    call(confirm, {**data, "base": tracks[0]["latest"] if tracks[0] != loc else "older"}, code=409)
    call(confirm, {**data, "takes": {"s1": "not-displayed"}}, code=422)
    call(confirm, {**data, "background": bed["id"]}, code=422)
    call(confirm, {**data, "lip_sync": True}, code=422)
    switch("tts", False)
    call(confirm, data, code=409)
    assert get(path)["revision"]["id"] == draft["id"]
    assert len(get(path)["versions"]) == 1 and not get()["jobs"]
    switch("tts", True)
    result = call(confirm, data)
    assert call(confirm, data) == result
    assert len(get()["jobs"]) == 1
    call(confirm, {**data, "start_next": False}, code=409)
    call(confirm, {**data, "key": uuid4().hex}, code=409)
    new = get(path)["revision"]
    assert new["id"] == result["revision"] and new["review"] == "approved"
    assert new["number"] == 2 and new["segments"][0]["target"] == lines[0]["target"]
    assert get()["jobs"][0]["base"] == result["revision"]
    print("PASS save, approval and voice queue commit together or roll back together")

    def track(db, cue, revision, **kw):
        take = Take(org=db.get(Asset, first["original"]).org, revision=revision,
                    asset=first["original"], cue=cue, mode="human", voice="QA", **kw)
        db.add(take)
        db.flush()
        return take.id

    with Session.begin() as db:
        takes = {c["key"]: track(db, c["key"], new["id"]) for c in lines}
        key = lines[0]["key"]
        alt = track(db, key, new["id"])
        old = track(db, key, draft["id"])
        invalid = track(db, key, new["id"], return_reason="needs changes")
    voices = {"stage": "voices", "base": new["id"], "takes": takes,
              "start_next": True, "key": uuid4().hex}
    for bad in ({}, {**takes, key: old}, {**takes, key: invalid}, {**takes, key: takes[lines[1]["key"]]}):
        call(confirm, {**voices, "takes": bad}, code=409)
    for c in (editor, viewer, reviewer):
        call(confirm, voices, c, 403)
    unrelated = next(a for a in get()["backgrounds"] if a["project"] == added["project"])
    call(confirm, {**voices, "background": unrelated["id"]}, code=422)
    call(confirm, {**voices, "background": first["original"]}, code=422)
    call(confirm, {**voices, "start_next": False, "background": bed["id"]}, code=422)
    assert not any(t["approved"] for t in get(path)["takes"])
    call(confirm, {**voices, "lip_targets": {key: "left"}}, code=422)
    call(confirm, {**voices, "lip_delays": {key: 40}}, code=422)
    call(confirm, {**voices, "lip_sync": True, "lip_delays": {"stale": 40}}, code=422)
    call(confirm, {**voices, "lip_sync": True, "lip_targets": {key: "skip"}, "lip_delays": {key: 40}}, code=422)
    for bad in (280, -280, 5, False, "40"):
        call(confirm, {**voices, "lip_sync": True, "lip_delays": {key: bad}}, code=422)
    call(confirm, {**voices, "lip_sync": True, "lip_targets": {"stale": "skip"}}, code=422)
    call(confirm, {**voices, "lip_sync": True, "lip_targets": {key: "invalid"}}, code=422)
    call(confirm, {**voices, "lip_sync": True, "start_next": False}, code=422)
    assert not any(t["approved"] for t in get(path)["takes"])
    peek = path + "/lip-preview"
    spec = {"base": new["id"], "cue": key, "take": takes[key]}
    call(peek, spec, viewer, 403)
    call(peek, spec, outsider, 404)
    call(peek, {**spec, "target": "skip"}, code=422)
    call(peek, {**spec, "target": "unknown"}, code=422)
    call(peek, {**spec, "delay_ms": -260}, code=422)
    for other in (old, invalid, takes[lines[1]["key"]]):
        call(peek, {**spec, "take": other}, code=409)
    call(peek, {**spec, "base": draft["id"]}, code=409)
    print("PASS lip sync cannot use an unauthorized, stale or mismatched take")
    voices["background"] = bed["id"]
    switch("render", False)
    call(peek, spec, code=409)
    call(confirm, voices, code=409)
    assert not any(t["approved"] for t in get(path)["takes"])
    switch("render", True)
    rendered = call(confirm, voices)
    assert rendered["job"] and call(confirm, voices) == rendered
    assert len(get()["jobs"]) == 2
    call(confirm, {**voices, "background": None}, code=409)
    assert {t["id"] for t in get(path)["takes"] if t["approved"]} == set(takes.values())
    assert alt not in takes.values()
    print("PASS only displayed matching recordings approved, no silent alternatives or partial approval")

    altloc = next(track for track in tracks if track["locale"] == "es-MX")
    endpoint = "/localizations/" + altloc["id"] + "/confirm"
    approval = {"stage": "subtitles", "base": altloc["latest"], "key": uuid4().hex}
    assert call(endpoint, approval, reviewer)["job"] is None
    assert len(get()["jobs"]) == 2
    print("PASS separate reviewer can approve without starting a production task")
finally:
    for client in (owner, reviewer, outsider, viewer, editor):
        client.close()
    engine.dispose()
    temp.cleanup()
