"""Operator/customer separation and the runtime effect of platform settings, in a temporary DB."""

import os
import secrets
import tempfile

from fastapi.testclient import TestClient
from sqlalchemy import select

work = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ["REEL_DATA"] = work.name
os.environ.pop("REEL_DATABASE_URL", None)

from app.db import Asset, Episode, Job, Org, Session, User, engine
from app.main import app
from app.ops_init import configure
from app.schema import upgrade
from app.worker import claim

base = "/api/v1/ops"
headers = {"X-Reel-Request": "studio"}
reports = (
    "overview",
    "organizations",
    "users",
    "providers",
    "usage",
    "tasks",
    "media",
    "platforms",
    "config",
    "audit",
    "inquiries",
)


def expect(response, code=200):
    assert response.status_code == code, (
        response.request.url,
        response.status_code,
        response.text[:400],
    )
    return response.json()


def main():
    upgrade()
    with (
        TestClient(app, headers=headers) as client,
        TestClient(app, headers=headers) as admin,
    ):
        password = secrets.token_urlsafe(24)
        customer = expect(client.post("/api/v1/session/start"))
        assert customer["role"] == "Owner"
        credentials = {"login": "qa-owner", "password": secrets.token_urlsafe(24)}
        expect(client.post("/api/v1/session/claim", json=credentials))
        with Session.begin() as db:
            org = db.get(User, customer["id"]).org
            sample = db.scalar(
                select(Asset.id).where(Asset.org == org, Asset.kind == "original")
            )
            project = db.scalar(select(Episode.project).where(Episode.org == org))
            second = Org(name="另一客户")
            db.add(second)
            db.flush()
            db.add(User(name="成员乙", org=second.id))
            configure(db, "operator-test", password)
        resource = expect(
            client.post(
                f"/api/v1/projects/{project}/resources",
                data={"kind": "script"},
                files={"file": ("script.txt", b"customer production notes")},
            ),
            201,
        )["id"]
        download = f"/api/v1/assets/{resource}?download=true"
        preview = f"/api/v1/assets/{sample}"
        assert client.get(download).content == b"customer production notes"
        assert client.get(preview, headers={"Range": "bytes=0-15"}).status_code == 206
        for route in (*reports, "session"):
            expect(client.get(f"{base}/{route}"), 401)
        for route in (f"organizations/{org}/status", "providers/asr", "config"):
            expect(client.put(f"{base}/{route}", json={}), 401)
        expect(admin.get("/api/v1/workspace"), 401)
        expect(
            admin.post(
                base + "/login",
                json={"login": "operator-test", "password": "not-the-password"},
            ),
            401,
        )
        login = {"login": "operator-test", "password": password}
        expect(admin.post(base + "/login", json=login))
        expect(admin.get(base + "/session"))
        expect(admin.get("/api/v1/workspace"), 401)
        for route in reports:
            expect(admin.get(f"{base}/{route}"))
        assert expect(admin.get(base + "/overview"))["organizations"] == 2
        assert (
            expect(admin.get(base + "/organizations", params={"limit": 1}))["total"]
            == 2
        )
        assert (
            expect(admin.get(base + "/organizations", params={"q": "另一"}))["rows"][0][
                "members"
            ]
            == 1
        )
        assert "password" not in expect(admin.get(base + "/users"))["rows"][0]
        for offset, expected_size in [(0, 1), (1, 1), (2, 0)]:
            page = expect(
                admin.get(
                    base + "/organizations", params={"limit": 1, "offset": offset}
                )
            )
            assert page["total"] == 2 and len(page["rows"]) == expected_size
        assert (
            expect(admin.get(base + "/organizations", params={"q": "%"}))["total"] == 0
        )
        for route in (f"organizations/{org}/status", f"users/{customer['id']}/status"):
            status = {"active": False, "previous": True, "reason": "QA：暂停访问"}
            expect(admin.put(f"{base}/{route}", json=status))
            expect(admin.put(f"{base}/{route}", json=status), 409)
            expect(client.get("/api/v1/workspace"), 403)
            expect(client.get(download), 403)
            expect(client.get(preview, headers={"Range": "bytes=0-15"}), 403)
            with TestClient(app, headers=headers) as returning:
                expect(returning.post("/api/v1/session/login", json=credentials), 403)
                expect(returning.get("/api/v1/workspace"), 401)
            expect(
                admin.put(
                    f"{base}/{route}",
                    json={**status, "active": True, "previous": False},
                )
            )
            expect(client.get("/api/v1/workspace"))
            assert client.get(download).content == b"customer production notes"
            assert (
                client.get(preview, headers={"Range": "bytes=0-15"}).status_code == 206
            )
            with TestClient(app, headers=headers) as returning:
                expect(returning.post("/api/v1/session/login", json=credentials))
                assert returning.get(download).content == b"customer production notes"
        inquiry = {
            "kind": "contact",
            "name": "测试客户",
            "email": "qa@example.test",
            "message": "请安排演示",
        }
        expect(client.post("/api/v1/inquiries", json=inquiry), 201)
        assert (
            expect(admin.get(base + "/inquiries", params={"q": "qa@example.test"}))[
                "rows"
            ][0]["message"]
            == inquiry["message"]
        )
        stop = {"enabled": False, "previous": True, "reason": "QA：暂停服务"}
        resume = {**stop, "enabled": True, "previous": False}
        expect(admin.put(base + "/platforms/TikTok", json=stop))
        channel = {"platform": "TikTok", "account": "qa"}
        expect(client.post("/api/v1/channels", json=channel), 409)
        expect(admin.put(base + "/platforms/TikTok", json=resume))
        expect(client.post("/api/v1/channels", json=channel), 201)
        assert (
            next(
                r
                for r in expect(admin.get(base + "/platforms"))["rows"]
                if r["id"] == "TikTok"
            )["accounts"]
            == 1
        )
        with Session.begin() as db:
            ep = db.scalar(select(Episode).where(Episode.org == org))
            db.add(
                Job(
                    org=org,
                    episode=ep.id,
                    actor="QA",
                    kind="asr",
                    state="queued",
                    dedupe="qa-queue",
                    payload={},
                )
            )
            db.add(
                Job(
                    org=org,
                    episode=ep.id,
                    actor="QA",
                    kind="translate",
                    state="succeeded",
                    dedupe="qa-meter",
                    provider="QA measured engine",
                    elapsed=12,
                    payload={},
                    result={
                        "usage": {
                            "elapsed_seconds": 12,
                            "input_characters": 25,
                            "local_api_fee_usd": 0,
                        }
                    },
                )
            )
        expect(admin.put(base + "/providers/asr", json=stop))
        assert claim() is None
        expect(admin.put(base + "/providers/asr", json=resume))
        status = {"active": False, "previous": True, "reason": "QA：团队队列暂停"}
        expect(admin.put(f"{base}/organizations/{org}/status", json=status))
        assert claim() is None
        expect(
            admin.put(
                f"{base}/organizations/{org}/status",
                json={**status, "active": True, "previous": False},
            )
        )
        assert claim() is not None
        config = expect(admin.get(base + "/config"))
        assert expect(admin.get(base + "/usage"))["totals"]["estimated_usd"] is None
        with Session.begin() as db:
            db.add(
                Job(
                    org=org,
                    episode=ep.id,
                    actor="QA",
                    kind="tts",
                    state="succeeded",
                    dedupe="historical-job-missing-meter",
                    payload={},
                    result={},
                )
            )
        update = {
            "hourly_usd": 3,
            "session_hours": 2,
            "previous": config,
            "reason": "QA：费率和会话策略",
        }
        expect(admin.put(base + "/config", json=update))
        expect(admin.put(base + "/config", json=update), 409)
        expect(admin.put(base + "/config", json={**update, "session_hours": 0}), 422)
        usage = expect(admin.get(base + "/usage"))
        assert usage["totals"]["input_characters"] == 25
        assert usage["totals"]["known_api_fee_jobs"] == 1
        assert (
            next(row for row in usage["rows"] if row["kind"] == "tts")[
                "local_api_fee_usd"
            ]
            is None
        )
        assert abs(usage["totals"]["estimated_usd"] - 0.01) < 1e-8
        assert expect(admin.get(base + "/tasks", params={"q": "asr"}))["total"] == 1
        assert expect(admin.get(base + "/media"))["total"] > 0
        assert expect(admin.get(base + "/audit", params={"q": "QA："}))["total"] >= 7
        old = admin.cookies.get("muqiao_ops_session")
        expect(admin.post(base + "/logout"))
        expect(admin.get(base + "/overview"), 401)
        admin.cookies.set("muqiao_ops_session", old)
        expect(admin.get(base + "/session"), 401)
        admin.cookies.clear()
        assert (
            "Max-Age=7200"
            in admin.post(base + "/login", json=login).headers["set-cookie"]
        )
        with Session.begin() as db:
            configure(db, "operator-test", secrets.token_urlsafe(24), reset=True)
        expect(admin.get(base + "/session"), 401)
        print(
            "PASS: separate operator credentials, customer denials, 10 protected screens, inquiries, pagination, "
            "reversible tenant/user controls, provider queue and platform gates, measured usage/costs, "
            "config conflict detection, audit, session expiry settings, logout and CLI reset."
        )


if __name__ == "__main__":
    try:
        main()
    finally:
        engine.dispose()
        work.cleanup()
