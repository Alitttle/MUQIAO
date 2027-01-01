"""Regression checks for project references, assignments, versions and file access."""
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

with TemporaryDirectory() as folder:
    os.environ["REEL_DATA"] = folder
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from fastapi.testclient import TestClient
    from app.main import app
    from app.db import engine
    from app.schema import upgrade

    upgrade()
    headers = {"X-Reel-Request": "studio"}
    with TestClient(app, headers=headers) as team, TestClient(app, headers=headers) as other:
        api = "/api/v1"
        user = team.post(api + "/session/start").json()
        other_user = other.post(api + "/session/start").json()
        first = team.get(api + "/workspace").json()["projects"][0]["id"]
        route = api + "/projects/" + first
        assert team.patch(api + "/organization", json={"name": "制作团队"}).is_success
        member = team.post(api+"/members", json={"name":"审核员","login":"project-reader","password":"only-for-test","role":"Viewer"}).json()
        assert team.patch(api+"/members/"+member["id"]+"/role",json={"role":"Reviewer"}).is_success
        assert other.patch(api+"/members/"+member["id"]+"/role",json={"role":"Publisher"}).status_code == 404
        assert team.patch(api+"/members/"+user["id"]+"/role",json={"role":"Viewer"}).status_code == 409
        assert team.put(route + "/team", json={"member": user["id"], "responsibility": "译审"}).status_code == 200
        assert team.put(route + "/team", json={"member": other_user["id"], "responsibility": "发行"}).status_code == 404
        assert other.get(route + "/resources").status_code == 404
        assert team.patch(route + "/references", json={"voices": {"林夏": "B"}, "glossary": "站台 = andén"}).is_success
        stored = team.get(api + "/workspace").json()["projects"][0]
        prior = {k: stored[k] for k in ("name", "context", "source", "locales", "glossary", "voices")}
        assert team.put(route, json={**prior, "previous": prior}).is_success
        assert team.patch(route + "/references", json={
            "voices": {"林夏": "A"}, "previous": {"voices": {}}
        }).status_code == 409
        assert team.patch(route + "/references", json={
            "glossary": "新词", "previous": {"glossary": "旧词"}
        }).status_code == 409
        assert team.patch(route + "/references", json={
            "glossary": "ja-JP | 駅 = 駅", "previous": {"glossary": prior["glossary"]}
        }).is_success
        assert team.put(route, json={**prior, "previous": prior}).status_code == 409
        latest = team.get(api + "/workspace").json()["projects"][0]
        assert latest["glossary"] == "ja-JP | 駅 = 駅" and latest["voices"] == {"林夏": "B"}
        materials = route + "/resources"

        def upload(content, name="剧本.txt", kind="script", previous=""):
            return team.post(materials, data={"kind": kind, "previous": previous}, files={"file": (name, content)})

        a = upload("第一稿".encode()).json()["id"]
        b = upload("第二稿".encode(), previous=a)
        assert b.status_code == 201 and b.json()["version"] == 2
        assert upload(b"obsolete", previous=a).status_code == 409
        assert upload(b"invalid", name="role.png", kind="character").status_code == 422
        records = team.get(materials).json()
        assert len(records["files"]) == 2 and len(records["team"]) == 1
        assert team.get(api + "/assets/" + a).content.decode() == "第一稿"
        assert other.get(api + "/assets/" + a).status_code == 404
        assert team.delete(route + "/team/" + user["id"]).status_code == 200
        assert not team.get(materials).json()["team"]
        assert team.post(route + "/archive?archived=true").is_success
        assert upload(b"new").status_code == 409
        assert team.get(api + "/assets/" + b.json()["id"]).content.decode() == "第二稿"
        print("PASS project assignments, glossary/voices, two immutable versions, stale update, invalid image, tenant file isolation and archived access")
    engine.dispose()
