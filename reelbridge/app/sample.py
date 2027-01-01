import json
from sqlalchemy import select, update
from .db import Asset, Episode, Localization, Org, Project, Revision, ROOT, log


def sample_files():
    folder = ROOT / "samples"
    # Existing sample/ep*.mp4 references must keep resolving to the old, immutable files.
    # Only a newly created demo uses the new edition and its matching content hashes.
    for name in ("motion.json", "storyboards.json", "manifest.json"):
        path = folder / name
        if path.is_file():
            return json.loads(path.read_text("utf-8"))
    return []


def sample_script():
    folder = ROOT / "samples"
    name = "script.json" if (folder / "motion.json").exists() else "script-legacy.json"
    return json.loads((folder / name).read_text("utf-8"))


def ambience(db, ep):
    if not db.get(Asset, ep.original).key.startswith("sample/"):
        return None
    return db.scalar(select(Asset).where(
        Asset.project == ep.project, Asset.org == ep.org,
        Asset.kind == "background", Asset.key.startswith("sample/"),
    ))


def current_edition():
    files = sample_files()
    return files[0]["video"]["file"] if files else ""


def add_current(db, user):
    """Explicit opt-in for older workspaces. Keep their previous edits and originals."""
    filename = current_edition()
    if not filename:
        return None
    # Serialize two tabs adding the same edition in SQLite as well as Postgres.
    db.execute(update(Org).where(Org.id == user.org).values(name=Org.name))
    existing = db.scalar(
        select(Project).join(Asset, Asset.project == Project.id).where(
            Project.org == user.org, Asset.key == "sample/" + filename, Asset.org == user.org
        )
    )
    if existing:
        return existing
    return seed(db, user, "末班站台 · 体验样片")


def seed(db, user, title="末班站台"):
    files = sample_files()
    if not files:
        return
    story = sample_script()
    p = Project(
        org=user.org,
        name=title,
        context="悬疑短剧。林夏拿着母亲留下的旧车票，回到一座停运二十年的车站。林夏从照片背面认出了周叔的笔迹，又在零点听到了母亲的留言。",
        source="en",
        locales=["es-MX", "en-US", "pt-BR", "ja-JP"],
        glossary="es-MX | Last Platform = Último Andén\npt-BR | Last Platform = Última Plataforma\nja-JP | Lin Xia = リン・シア",
        voices={"林夏": "A", "周叔": "B", "母亲": "A"},
    )
    db.add(p)
    db.flush()
    for i, (chapter, media) in enumerate(zip(story, files, strict=True), 1):

        def asset(key, kind, mime):
            item = media[key]
            a = Asset(
                org=user.org,
                project=p.id,
                name="站台雨声 · 样片" if key == "background" else item["file"],
                kind=kind,
                key="sample/" + item["file"],
                size=item["size"],
                mime=mime,
                meta=item["meta"],
                digest=item["hash"],
            )
            db.add(a)
            db.flush()
            return a.id

        if i == 1 and "background" in media:
            asset("background", "background", "audio/mp4")

        source_cues = [
            dict(
                key=f"s{j}",
                start=row[0],
                end=row[1],
                speaker=row[2],
                lang="en",
                source=row[3],
                target="",
            )
            for j, row in enumerate(chapter["lines"], 1)
        ]
        ep = Episode(
            org=user.org,
            project=p.id,
            number=i,
            title=chapter["title"],
            original=asset("video", "original", "video/mp4"),
            poster=asset("poster", "poster", "image/jpeg"),
            state="ready",
            source="en",
            transcript=source_cues,
        )
        db.add(ep)
        db.flush()
        for locale in p.locales:
            loc = Localization(org=user.org, episode=ep.id, locale=locale)
            db.add(loc)
            db.flush()
            if i == 1 or (i == 2 and locale in ("es-MX", "en-US")):
                col = {"en-US": 3, "es-MX": 4, "pt-BR": 5, "ja-JP": 6}[locale]
                cues = [
                    {**c, "target": row[col]} for c, row in zip(source_cues, chapter["lines"], strict=True)
                ]
                db.add(
                    Revision(
                        org=user.org,
                        loc=loc.id,
                        number=1,
                        language="en",
                        segments=cues,
                        author="示例编剧",
                        origin="原创示例译稿",
                        review="draft",
                    )
                )
    log(db, user.org, user.name, "载入原创短剧样片", p.id, "3 集英文对白，四个目标市场。")
    return p
