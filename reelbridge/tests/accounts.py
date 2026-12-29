"""Run with python -m tests.accounts from the project root. Uses an isolated data directory."""

import hashlib
import os
import re
import tempfile
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
from sqlalchemy import select

headers = {"X-Reel-Request": "studio"}
api = "/api/v1"


def mail(recipient, action):
    from app.accounts import OUTBOX

    files = sorted(
        OUTBOX.glob("*.txt"), key=lambda p: p.stat().st_mtime_ns, reverse=True
    )
    for path in files:
        text = path.read_text(encoding="utf-8")
        if text.startswith(f"To: {recipient}\n") and f"#{action}?" in text:
            url = urlsplit(re.search(r"^http://[^\n]+", text, re.MULTILINE).group())
            assert url.hostname == "127.0.0.1" and url.path == "/account/"
            return parse_qs(url.fragment.split("?", 1)[1])["token"][0]
    raise AssertionError("Expected a private email with a link")


def main():
    from app.account_models import EmailChallenge, Inquiry, Mailbox
    from app.accounts import OUTBOX
    from app.auth import password_hash
    from app.db import Org, Session, User
    from app.main import app
    from app.schema import upgrade

    upgrade()
    with (
        TestClient(app, headers=headers) as c,
        TestClient(app, headers=headers) as other,
    ):

        def post(client, path, body, status=200):
            r = client.post(api + path, json=body)
            assert r.status_code == status, (path, r.status_code, status)
            return r.json()

        email = "producer+qa@example.test"
        signup = {"email": email.upper(), "lang": "en"}
        assert post(c, "/accounts/register", signup, 202) == {"ok": True}
        token = mail(email, "verify")
        assert not c.cookies
        with Session() as db:
            assert db.scalar(select(User)) is None
            assert db.get(EmailChallenge, hashlib.sha256(token.encode()).hexdigest())
        registration = {
            "token": token,
            "name": "制作人",
            "organization": "测试制作组",
            "password": " a-private-test ",
        }
        post(c, "/accounts/verify", registration, 201)
        assert c.get(api + "/workspace").json()["projects"] == []
        assert (
            c.get(api + "/workspace").json()["organization"]
            == registration["organization"]
        )
        post(other, "/accounts/verify", registration, 400)
        n = len(list(OUTBOX.glob("*.txt")))
        assert post(c, "/accounts/register", signup, 202) == {"ok": True}
        assert len(list(OUTBOX.glob("*.txt"))) == n
        post(c, "/session/login", {"login": email, "password": "wrong-password"}, 401)
        post(
            other,
            "/session/login",
            {"login": email, "password": registration["password"]},
        )
        assert post(
            other, "/accounts/forgot", {"email": "unknown@example.test"}, 202
        ) == {"ok": True}
        assert post(c, "/accounts/forgot", signup, 202) == {"ok": True}
        old = mail(email, "reset")
        with Session() as db:
            db.get(EmailChallenge, hashlib.sha256(old.encode()).hexdigest()).expires = 0
            db.commit()
        post(c, "/accounts/reset", {"token": old, "password": "another-password"}, 400)
        post(c, "/accounts/forgot", signup, 202)
        reset = {"token": mail(email, "reset"), "password": "another-password"}
        post(c, "/accounts/reset", reset)
        assert (
            c.get(api + "/workspace").status_code
            == other.get(api + "/workspace").status_code
            == 401
        )
        post(c, "/accounts/reset", reset, 400)
        post(
            c,
            "/session/login",
            {"login": email, "password": registration["password"]},
            401,
        )
        post(c, "/session/login", {"login": email, "password": reset["password"]})
        post(
            c,
            "/members",
            {
                "name": "Reviewer",
                "login": "reviewer",
                "role": "Reviewer",
                "password": "member-secret",
            },
        )
        post(
            other, "/session/login", {"login": "reviewer", "password": "member-secret"}
        )
        assert other.get(api + "/workspace").json()["user"]["role"] == "Reviewer"
        post(
            c,
            "/members",
            {
                "name": "Reviewer",
                "login": "member@example.test",
                "password": "member-secret",
            },
            422,
        )
        legacy_email = "legacy@example.test"
        with Session() as db:
            org = Org(name="原团队")
            db.add(org)
            db.flush()
            db.add(
                User(
                    org=org.id,
                    name="旧用户",
                    login=legacy_email,
                    password=password_hash("legacy-password"),
                )
            )
            db.commit()
        post(other, "/accounts/forgot", {"email": legacy_email}, 202)
        assert not any(
            p.read_text(encoding="utf-8").startswith("To: " + legacy_email)
            for p in OUTBOX.glob("*.txt")
        )
        post(
            other,
            "/session/login",
            {"login": legacy_email, "password": "legacy-password"},
        )
        post(other, "/accounts/link", {}, 202)
        link = {"token": mail(legacy_email, "verify")}
        post(c, "/accounts/link/confirm", link, 400)
        post(other, "/accounts/link/confirm", link)
        post(other, "/accounts/forgot", {"email": legacy_email}, 202)
        post(
            other,
            "/accounts/reset",
            {"token": mail(legacy_email, "reset"), "password": "legacy-new-password"},
        )
        post(
            other,
            "/session/login",
            {"login": legacy_email, "password": "legacy-new-password"},
        )
        for kind in ("contact", "demo"):
            post(
                c,
                "/inquiries",
                {"kind": kind, "name": "测试", "email": email, "message": "测试预约"},
                201,
            )
        with Session() as db:
            assert len(db.scalars(select(Mailbox)).all()) == 2
            assert {row.kind for row in db.scalars(select(Inquiry))} == {
                "contact",
                "demo",
            }
        with TestClient(app) as anon:
            assert anon.post(api + "/accounts/forgot", json=signup).status_code == 403
            assert anon.get(api + "/inquiries").status_code in (404, 405)
            assert (
                anon.get("/private-mail/" + next(OUTBOX.glob("*.txt")).name).status_code
                == 404
            )
        print(
            "PASS: registration/empty organization, login, scoped legacy members, private outbox, expiration, "
            "single use, reset and session revocation, legacy email enrollment, contact and demo inquiries."
        )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as data:
        os.environ["REEL_DATA"] = data
        os.environ.pop("REEL_DATABASE_URL", None)
        os.environ.pop("REEL_ACCOUNT_ORIGIN", None)
        from app.db import engine

        try:
            main()
        finally:
            engine.dispose()
