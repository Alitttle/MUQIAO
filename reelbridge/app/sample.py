import json
from .db import Asset, Episode, Localization, Project, Revision, ROOT, log


def seed(db, user):
    folder = ROOT / "samples"
    if not (folder / "manifest.json").exists():
        return
    files = json.loads((folder / "manifest.json").read_text("utf-8"))
    story = json.loads((folder / "script.json").read_text("utf-8"))
    p = Project(
        org=user.org,
        name="末班站台",
        context="悬疑短剧。林夏拿着母亲留下的旧车票，回到一座停运二十年的车站。周叔认出了票上的字迹。",
        source="en",
        locales=["es-MX", "en-US", "pt-BR", "ja-JP"],
        glossary="es-MX | Last Platform = Último Andén\npt-BR | Last Platform = Última Plataforma\nja-JP | Lin Xia = リン・シア",
        voices={"林夏": "A", "周叔": "B"},
    )
    db.add(p)
    db.flush()
    for i, (chapter, media) in enumerate(zip(story, files, strict=True), 1):

        def asset(key, kind, mime):
            item = media[key]
            a = Asset(
                org=user.org,
                project=p.id,
                name=item["file"],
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
                    {**c, "target": row[col]}
                    for c, row in zip(source_cues, chapter["lines"], strict=True)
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
    log(db, user.org, user.name, "载入原创分镜样片", p.id, "3 集 × 90 秒，英文对白，四个目标市场。")
