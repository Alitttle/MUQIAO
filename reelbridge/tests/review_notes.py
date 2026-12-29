"""Isolated regression for timecoded review notes on two immutable cut versions."""

import os
from pathlib import Path
import sys
import tempfile


def main():
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    with tempfile.TemporaryDirectory(prefix="reelbridge-review-") as tmp:
        os.environ["REEL_DATA"] = tmp
        os.environ.pop("REEL_DATABASE_URL", None)
        from fastapi.testclient import TestClient
        from sqlalchemy import select
        from app.db import Episode, Job, Localization, Media, Revision, Session, engine
        from app.main import app
        from app.schema import upgrade

        upgrade()
        headers = {"X-Reel-Request": "studio"}
        with TestClient(app, headers=headers) as owner, TestClient(app, headers=headers) as viewer:
            base = "/api/v1"
            assert owner.post(base + "/session/start").is_success
            ep = owner.get(base + "/workspace").json()["episodes"][0]
            with Session() as db:
                episode = db.get(Episode, ep["id"])
                loc = db.scalar(select(Localization).where(Localization.episode == episode.id))
                rev = db.scalar(select(Revision).where(Revision.loc == loc.id))
                ids = []
                for number in (1, 2):
                    job = Job(
                        org=episode.org,
                        episode=episode.id,
                        loc=loc.id,
                        kind="render",
                        dedupe=str(number),
                        state="succeeded",
                        actor="验收",
                        payload={},
                    )
                    db.add(job)
                    db.flush()
                    cut = Media(
                        org=episode.org,
                        loc=loc.id,
                        revision=rev.id,
                        asset=episode.original,
                        job=job.id,
                        number=number,
                        manifest={"qc": {"duration": 90000}},
                    )
                    db.add(cut)
                    db.flush()
                    ids.append(cut.id)
                db.commit()
            url = f"{base}/media/{ids[0]}/notes"
            issue = {"at_ms": 2400, "category": "subtitle", "text": "字幕出得太早"}
            res = owner.post(url, json=issue)
            assert res.status_code == 201, res.text
            nid = res.json()["id"]
            assert owner.post(url, json={**issue, "text": " "}).status_code == 422
            assert owner.post(url, json={**issue, "at_ms": 90001}).status_code == 422
            assert owner.post(url, json={**issue, "category": "comment", "at_ms": 1250}).status_code == 201
            rows = owner.get(url).json()
            assert [r["at_ms"] for r in rows] == [1250, 2400]
            assert owner.post(f"{url}/{rows[0]['id']}/resolve").status_code == 422
            assert owner.get(f"{base}/media/{ids[1]}/notes").json() == []
            assert owner.post(f"{base}/media/{ids[1]}/notes/{nid}/resolve").status_code == 404

            credentials = {"login": "review-viewer", "password": "review-fixture-pw"}
            assert owner.post(
                base + "/members", json={"name": "只读", "role": "Viewer", **credentials}
            ).is_success
            assert viewer.post(base + "/session/login", json=credentials).is_success
            assert viewer.get(url).json() == rows
            assert viewer.post(url, json=issue).status_code == 403
            assert viewer.post(f"{url}/{nid}/resolve").status_code == 403
            with TestClient(app, headers=headers) as other:
                assert other.post(base + "/session/start").is_success
                assert other.get(url).status_code == 404
            project = f"{base}/projects/{ep['project']}/archive"
            assert owner.post(project, params={"archived": "true"}).is_success
            assert owner.post(url, json=issue).status_code == 409
            assert owner.post(f"{url}/{nid}/resolve").status_code == 409
            assert viewer.get(url).json() == rows
            assert owner.post(project, params={"archived": "false"}).is_success
            assert owner.post(f"{url}/{nid}/resolve").is_success
            assert owner.post(f"{url}/{nid}/resolve").status_code == 409
            resolved = viewer.get(url).json()[-1]
            assert resolved["resolved_at"] and resolved["resolved_by"]
            assert resolved["text"] == issue["text"] and resolved["author"] == rows[-1]["author"]
            assert owner.post(f"{base}/media/{ids[0]}/review", json={"decision": "approved"}).is_success
            assert viewer.get(url).json()[-1] == resolved
        engine.dispose()
    print(
        "PASS time bounds, per-version isolation, cross-session comments, readonly roles, archive/restore, issue resolution and review history"
    )


if __name__ == "__main__":
    main()
