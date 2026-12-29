"""Manual publishing API regression, using isolated organizations and fixture master records."""

import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
from threading import Thread
import time
from uuid import uuid4

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import select, text

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
data = tempfile.TemporaryDirectory(prefix="reelbridge-distribution-")
os.environ["REEL_DATA"] = data.name
os.environ.pop("REEL_DATABASE_URL", None)

# The application binds its database when imported, after REEL_DATA has been isolated.
from app.db import Job, Localization, Media, Revision, Session, User, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.schema import upgrade  # noqa: E402

headers = {"X-Reel-Request": "studio"}
owner = TestClient(app, headers=headers)
viewer = TestClient(app, headers=headers)
other = TestClient(app, headers=headers)
report = []


def request(client, method, path, status=200, body=None):
    opts = {} if body is None else {"json": body}
    response = client.request(method, "/api/v1" + path, **opts)
    assert response.status_code == status, (path, response.status_code, response.text[:500])
    return response.json()


def workspace(client=owner):
    return request(client, "GET", "/workspace")


def passed(name):
    report.append(name)
    print("PASS", name)


def fixture_master(user, episode, locale):
    with Session() as db:
        org = db.get(User, user).org
        loc = db.scalar(select(Localization).filter_by(episode=episode["id"], locale=locale))
        rev = db.scalar(select(Revision).filter_by(loc=loc.id))
        job = Job(
            org=org,
            episode=episode["id"],
            loc=loc.id,
            actor="Test",
            kind="render",
            state="succeeded",
            dedupe=uuid4().hex,
            payload={},
        )
        db.add(job)
        db.flush()
        master = Media(
            org=org,
            loc=loc.id,
            number=1,
            revision=rev.id,
            asset=episode["original"],
            job=job.id,
            manifest={
                "qc": {"width": 360, "height": 640},
                "subtitle_version": 1,
                "takes": {},
                "background": None,
            },
            review="approved",
        )
        db.add(master)
        db.commit()
        return master.id


def browser_checks():
    import uvicorn
    from fastapi.staticfiles import StaticFiles

    dist_override = os.environ.get("REEL_TEST_DIST")
    if dist_override:
        mount = next(route for route in app.routes if isinstance(getattr(route, "app", None), StaticFiles))
        mount.app = StaticFiles(directory=dist_override, html=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 15
            while not server.started and time.monotonic() < deadline:
                time.sleep(0.05)
            assert server.started, "Isolated ReelBridge HTTP service did not start"
            env = {
                **os.environ,
                "REEL_BASE_URL": "http://127.0.0.1:" + str(sock.getsockname()[1]),
                "REEL_TEST_TICKET": owner.cookies.get("reelbridge_session"),
            }
            subprocess.run(["node", "tests/distribution-browser.mjs"], cwd=ROOT, env=env, check=True)
        finally:
            server.should_exit = True
            thread.join(timeout=10)


try:
    upgrade()
    user = request(owner, "POST", "/session/start")["id"]
    request(other, "POST", "/session/start")
    snapshot = workspace()
    ep, ep2 = snapshot["episodes"][:2]
    master = fixture_master(user, ep, "es-MX")
    alternative = fixture_master(user, ep, "en-US")
    different_ep = fixture_master(user, ep2, "es-MX")
    base = dict(media=master, platform="TikTok", account="Test channel", title="Original title")
    old_id = request(owner, "POST", "/publications", 201, base)["id"]
    config = Config(str(ROOT / "alembic.ini"))
    command.downgrade(config, "0002")
    upgrade()
    migrated = workspace()
    old = next(p for p in migrated["publications"] if p["id"] == old_id)
    assert old["scheduled_at"] is None and old["channel_id"] == migrated["channels"][0]["id"]
    assert old["media"] == master and old["title"] == base["title"]
    passed("0002 升级保留旧发布任务并回填渠道身份")

    channel = {"platform": "TikTok", "account": base["account"]}
    assert request(owner, "POST", "/channels", 201, channel)["id"] == old["channel_id"]
    secondary = request(owner, "POST", "/channels", 201, {**channel, "platform": "YouTube"})
    assert secondary["id"] != old["channel_id"]
    assert workspace(other)["channels"] == []
    passed("组织范围内同平台同账号去重，跨平台同名账号独立")

    date = 1_820_000_000
    variants = [
        {**base, "scheduled_at": date, "cover": ep["poster"]},
        {
            **base,
            "platform": "YouTube",
            "title": "English title",
            "media": alternative,
            "description": "Channel-specific copy",
            "scheduled_at": date + 3600,
        },
    ]
    ids = request(owner, "POST", "/publication-batches", 201, {"variants": variants})["ids"]
    rows = {p["id"]: p for p in workspace()["publications"]}
    assert rows[ids[0]]["cover"] == ep["poster"]
    assert rows[ids[1]]["media"] == alternative and rows[ids[1]]["scheduled_at"] == date + 3600
    invalid = [{**base, "account": "Should roll back"}, {**base, "media": different_ep}]
    request(owner, "POST", "/publication-batches", 422, {"variants": invalid})
    assert len(workspace()["publications"]) == 3
    assert all(c["account"] != "Should roll back" for c in workspace()["channels"])
    passed("同剧集双平台稿件保存独立成片、封面、发布资料和时间，越界批次完整回滚")

    path = "/publications/" + ids[0] + "/schedule"
    request(owner, "PUT", path, body={"previous": date, "scheduled_at": date + 7200})
    request(owner, "PUT", path, 409, {"previous": date, "scheduled_at": date + 8000})
    request(other, "PUT", path, 404, {"previous": date + 7200, "scheduled_at": None})
    project = ep["project"]
    request(owner, "POST", "/projects/" + project + "/archive?archived=true")
    request(owner, "PUT", path, 409, {"previous": date + 7200, "scheduled_at": None})
    request(owner, "POST", "/projects/" + project + "/archive?archived=false")
    request(owner, "PUT", path, body={"previous": date + 7200, "scheduled_at": None})
    request(
        owner,
        "PUT",
        "/publications/" + ids[0],
        body={"status": "published", "url": "https://www.tiktok.com/@qa/video/1234"},
    )
    request(owner, "PUT", path, 409, {"previous": None, "scheduled_at": date})
    passed("重新排期、过期编辑冲突、组织隔离、归档只读、清空排期及已发布锁定")

    login = "viewer-" + uuid4().hex[:10]
    password = uuid4().hex
    request(
        owner,
        "POST",
        "/members",
        body={"login": login, "password": password, "name": "查看者", "role": "Viewer"},
    )
    request(viewer, "POST", "/session/login", body={"login": login, "password": password})
    request(viewer, "POST", "/channels", 403, channel)
    request(viewer, "POST", "/publication-batches", 403, {"variants": variants})
    request(
        viewer,
        "PUT",
        "/publications/" + ids[1] + "/schedule",
        403,
        {"previous": date + 3600, "scheduled_at": date},
    )
    assert len(workspace(viewer)["publications"]) == 3
    with engine.connect() as conn:
        assert not conn.execute(text("PRAGMA foreign_key_check")).all()
    passed("Viewer 可查看任务，无法建渠道、批量发布或改排期，数据库外键完整")
    if "--browser" in sys.argv:
        browser_checks()
        passed("浏览器分发工作流及三个视口")
    print(json.dumps({"checks": report, "count": len(report)}, ensure_ascii=False))
finally:
    owner.close()
    viewer.close()
    other.close()
    engine.dispose()
    data.cleanup()
