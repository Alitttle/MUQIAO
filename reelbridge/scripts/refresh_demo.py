"""Refresh the offline gallery from a passing, disposable end-to-end run.

Only named outputs from the bundled test fixtures are published. No database,
account tokens, general upload folders, browser profiles or raw logs are copied.
"""

import argparse
import json
from pathlib import Path
import shutil
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import media  # noqa:E402
from scripts.lip_showcase import read_gallery, script, read_alignment  # noqa:E402
from scripts.package_demo import SHOW, verify_studio_renders  # noqa:E402
from scripts.publish_media import publish_file  # noqa:E402
from scripts.sync_samples import digest  # noqa:E402


def read(file):
    return json.loads(file.read_bytes())


def check(test, message):
    if not test:
        raise ValueError(message)


def stamp(t):
    sec, ms = divmod(t, 1000)
    minutes, sec = divmod(sec, 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours:02d}:{minutes:02d}:{sec:02d},{ms:03d}"


def subtitles(journey, stage, records):
    lines = records["approved-script"]["segments"]
    package = records["package-check"]
    for name in ("converted-ja.mp4", "delivery-ja.zip"):
        shutil.copyfile(journey / name, stage / name)
    film = stage / "converted-ja.mp4"
    check(digest(film) == package["sha256"], "The Japanese movie has changed")
    with zipfile.ZipFile(stage / "delivery-ja.zip") as archive:
        check(
            len(archive.namelist()) == 6
            and set(archive.namelist()) == set(package["files"]),
            "Unexpected delivery files",
        )
        for name in archive.namelist():
            if name.endswith(".mp4"):
                check(
                    archive.read(name) == film.read_bytes(),
                    "Wrong movie inside package",
                )
            elif name.endswith("-dual.srt"):
                (stage / "dual.srt").write_bytes(archive.read(name))
            elif name.endswith(".srt"):
                (stage / "translated-ja.srt").write_bytes(archive.read(name))
            elif name.endswith(".vtt"):
                (stage / "translated-ja.vtt").write_bytes(archive.read(name))
    dual = (stage / "dual.srt").read_text(encoding="utf-8-sig")
    check(
        len(lines) == 6
        and all(
            c["target"] in dual
            and c["source"] in dual
            and stamp(c["start"]) in dual
            and stamp(c["end"]) in dual
            for c in lines
        ),
        "Wrong subtitle text or time codes",
    )
    text = "\n\n".join(
        f"{i}\n{stamp(c['start'])} --> {stamp(c['end'])}\n{c['source']}"
        for i, c in enumerate(lines, 1)
    )
    (stage / "试译样例.es-MX.srt").write_text(
        text + "\n", encoding="utf8", newline="\n"
    )
    media.ffmpeg(
        "-ss",
        "3.25",
        *media.input_args(film),
        "-frames:v",
        "1",
        "-q:v",
        "2",
        stage / "cover.jpg",
    )


def screenshots(run, stage, gallery):
    screens = stage / "screens"
    screens.mkdir()
    sources = {
        "text": ("guided.mjs", "text"),
        "voice": ("guided.mjs", "voice"),
        "make": ("guided.mjs", "download"),
        "language": ("guided-languages.mjs", "language"),
        "synced": ("lip-sync.mjs", "synced"),
        "timing": ("lip-sync.mjs", "timing"),
        "draft": ("guided-languages.mjs", "draft"),
        "compare": ("lip-sync.mjs", "compare"),
        "render": ("browser.mjs", "render"),
        "check": ("proofreading.mjs", "check"),
        "replace": ("proofreading.mjs", "replace"),
    }
    for width in (1440, 390):
        suffix = f"-{width}.jpg"
        for name, (folder, photo) in sources.items():
            shutil.copyfile(run / folder / (photo + suffix), screens / (name + suffix))
        if gallery:
            for name, src in {
                "home": "-zh-top",
                "projects": "library",
                "dashboard": "dashboard",
                "convert": "convert",
                "start": "start",
                "editor-text-top": "editor-text-top",
                "dashboard-guide": "dashboard-guide",
                "dashboard-search": "dashboard-search",
            }.items():
                shutil.copyfile(gallery / (src + suffix), screens / (name + suffix))
    for src, dest in (
        ("platform-night.webp", "night.webp"),
        ("platform-motion.mp4", "opener.mp4"),
        ("muqiao-icon.png", "icon.png"),
    ):
        shutil.copyfile(ROOT / "public" / src, stage / dest)


def layout(run, guided):
    views = read(run / "layout-stress.mjs/layout.json")
    website = read(run / "marketing-pages.mjs/results.json")
    check(not views["issues"] and not views["errors"], "Layout problems")
    check(
        len(guided) >= 32
        and all(x["geom"]["aboveFold"] and not x["geom"]["overlap"] for x in guided),
        "Guided controls clipped or hidden",
    )

    def count(items):
        return len(items) if isinstance(items, (dict, list)) else items

    return dict(
        studio=views["views"],
        pairs=views["pairs"],
        hits=views["hits"],
        browser=views["browser"],
        public=len(website["results"]),
        pages=count(website["routes"]),
        languages=count(website["languages"]),
        widths=website["viewports"],
        accounts=read(run / "accounts-browser.mjs/accounts-browser.json")["views"],
        operations=read(run / "ops_browser.py/ops-browser.json")["views"],
        guided=len(guided),
    )


def collect(run, stage, launcher, gallery):
    summary = read(run / "summary.json")
    suites = summary.get("tests", [])
    check(summary.get("failed") == [], "Verification must finish successfully")
    check(
        len({t["name"] for t in suites}) >= 36 and all(t["code"] == 0 for t in suites),
        "Run all suites with --matrix --lip-sync",
    )
    files = {
        "audio": "audio-verification.json",
        "guided": "guided.mjs/guided-checks.json",
        "languages": "guided-languages.mjs/summary.json",
        "credits": "voice-credits.mjs/notice.json",
        "motion": "hero-motion.mjs/summary.json",
        "lip-journey": "lip-sync.mjs/report.json",
        "studio-alignment": "studio-alignment.json",
        "approved-script": "language-journey.mjs/approved-script.json",
        "package-check": "language-journey.mjs/package-check.json",
    }
    records = {k: read(run / v) for k, v in files.items()}
    records["summary"] = summary
    for k, v in {
        "journey": "language-journey.mjs/checks.json",
        "timing": "timing-tools.mjs/timing.json",
        "proofreading": "proofreading.mjs/report.json",
        "onboarding": "onboarding.mjs/checks.json",
        "import": "subtitle-import.mjs/imports.json",
    }.items():
        details = read(run / v)
        check(details["checks"] and not details["errors"], f"Failed: {k}")
        records[k] = {"checks": details["checks"], "errors": details["errors"]}
    if launcher:
        boot = read(launcher)
        check(
            boot["isolated"]
            and boot["stopped"]
            and boot["support"]["available"]
            and len(boot["lip_workflow"]) >= 11
            and "/lips/compare.mp4" in boot["routes"],
            "Run launcher test with real lip sync",
        )
        records["launcher"] = boot
    live = records["lip-journey"]
    check(
        live["support"]["available"]
        and not live["errors"]
        and len(live["checks"]) >= 11,
        "Missing real lip sync checks",
    )
    review = read(run / "review-progress.mjs/checks.json")
    check(
        review["fixture"] and review["checks"] and not review["errors"],
        "Missing simulated review cases",
    )
    live["review_ui"] = review
    check(
        not records["languages"]["errors"] and len(records["languages"]["passed"]) >= 4,
        "Missing upload trial",
    )
    records["layout"] = layout(run, records["guided"]["results"])
    keys = (
        "episode",
        "locale",
        "duration_ms",
        "size",
        "render_seconds",
        "sha256",
        "lip_sync",
    )
    renders = [
        {k: r[k] for k in keys} for r in read(run / "matrix/acceptance.json")["renders"]
    ]
    check(
        len(renders) == 12 and all(r["lip_sync"]["frames"] > 0 for r in renders),
        "Need 12 lip-synced exports",
    )
    records["renders"] = renders
    audio = records["audio"]
    check(
        len(audio) == 30 and all(a["expected"] == a["detected"] for a in audio),
        "Unexpected language in audio",
    )
    film = next(a for a in audio if a["name"] == "converted-ja.mp4")
    check(
        film["duration"] == 36000 and film["detected"] == "ja",
        "Check converted Japanese audio",
    )
    proof = stage / "evidence"
    proof.mkdir()
    for k, v in records.items():
        (proof / (k + ".json")).write_text(
            json.dumps(v, ensure_ascii=False, indent=2) + "\n",
            encoding="utf8",
            newline="\n",
        )
    subtitles(run / "language-journey.mjs", stage, records)
    adjustment = verify_studio_renders(stage)
    screenshots(run, stage, gallery)
    data = read_gallery(SHOW)
    check(
        data["mediaRoot"] == "../../reelbridge/samples/" and len(data["drama"]) == 3,
        "Use the original gallery",
    )
    captions = [
        *sorted((ROOT / "samples/localized").glob("ep*-*.srt")),
        *sorted(stage.glob("*.srt")),
        stage / "translated-ja.vtt",
    ]
    check(len(captions) == 16, "Check subtitle count")
    data.update(
        timingCheck=adjustment,
        lines=records["approved-script"]["segments"],
        summary=summary,
        totals=records["layout"],
        audioCount=len(audio),
        renderCount=len(renders),
        confidence=film["confidence"],
        matrix=[
            [a["name"], a["detected"], a["duration"], a["confidence"]] for a in audio
        ],
        captionFiles={p.name: p.read_bytes().decode("utf8") for p in captions},
        lips=read_alignment(SHOW / "evidence/lip-sync.json")["videos"],
    )
    (stage / "data.js").write_text(script(data), encoding="utf8", newline="\n")
    return len(suites)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "run",
        type=Path,
        help="Output directory of tests/verify_studio.py --matrix --lip-sync",
    )
    parser.add_argument(
        "--launcher",
        type=Path,
        help="Optional complete launcher report, otherwise preserve the previous one",
    )
    parser.add_argument(
        "--gallery",
        type=Path,
        help="Optional folder with dashboard, library and other 1440/390 screenshots",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Validate and stage without replacing the gallery",
    )
    args = parser.parse_args()
    run = args.run.resolve(strict=True)
    check(
        run.parent == (ROOT / ".qa").resolve() and run.name.startswith("verify-"),
        "Expected .qa/verify-*",
    )
    with tempfile.TemporaryDirectory(prefix="gallery-", dir=run.parent) as temp:
        stage = Path(temp)
        count = collect(run, stage, args.launcher, args.gallery)
        files = sorted(
            (p.relative_to(stage) for p in stage.rglob("*") if p.is_file()),
            key=lambda p: (p.name == "data.js", str(p)),
        )
        if not args.check_only:
            for file in files:
                (SHOW / file).parent.mkdir(exist_ok=True, parents=True)
                publish_file(stage / file, SHOW / file)
        print(
            "Checked" if args.check_only else "Published",
            len(files),
            "files from",
            count,
            "suites",
        )


if __name__ == "__main__":
    main()
