"""Create a movable, offline-only presentation. No database, user uploads or model files."""

import argparse
from collections import Counter
import hashlib
import json
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.publish_media import publish_file  # noqa: E402
from scripts.lip_showcase import (  # noqa: E402
    check_reel,
    demo_page,
    read_alignment,
    read_gallery,
    script as gallery_script,
)

OUTPUT = ROOT.parent / "outputs"
SHOW = OUTPUT / "幕桥体验升级"
NAME = "幕桥动态短剧"
CONTENTS = "演示资料"
LOCALES = ("ja-JP", "es-MX", "pt-BR", "en-US")
ENTRY = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="0;url=演示资料/index.html">
<title>幕桥 · 末班站台</title>
<style>body{display:grid;place-items:center;min-height:90vh;background:#0a0c0e;color:white;
font:16px/1.8 system-ui;text-align:center}a{color:#b5e4da}main{max-width:28em;padding:2rem}</style>
</head>
<body><main><h1>末班站台</h1><a href="演示资料/index.html">进入幕桥演示</a>
<p>如果打不开，请先完整解压，再双击「打开演示.html」。</p></main></body></html>
"""


def local_content():
    fixed = [
        "index.html",
        "review.css",
        "review.js",
        "series.js",
        "voice-credits.html",
        "lip-sync.html",
        "lips/brand.png",
        "lips/compare.mp4",
        *(f"lips/{prefix}{code}.mp4" for prefix in ("", "zhou-") for code in LOCALES),
        "icon.png",
        "night.webp",
        "opener.mp4",
        "cover.jpg",
        "converted-ja.mp4",
        "delivery-ja.zip",
        "试译样例.es-MX.srt",
        "dual.srt",
        "translated-ja.srt",
        "translated-ja.vtt",
    ]
    evidence = [
        "approved-script",
        "audio",
        "credits",
        "guided",
        "import",
        "journey",
        "languages",
        "lip-sync",
        "lip-journey",
        "lip-reel",
        "studio-alignment",
        "launcher",
        "layout",
        "motion",
        "onboarding",
        "package-check",
        "proofreading",
        "renders",
        "summary",
        "timing",
    ]
    gallery = ("home", "dashboard", "projects", "convert", "text", "voice", "make")
    tools = (
        "start",
        "editor-text-top",
        "synced",
        "timing",
        "draft",
        "compare",
        "render",
        "language",
        "dashboard-guide",
        "dashboard-search",
        "check",
        "replace",
    )
    for file in fixed:
        yield file, SHOW / file
    for report in evidence:
        path = f"evidence/{report}.json"
        yield path, SHOW / path
    for page in (*gallery, *(f"before-{p}" for p in gallery), *tools):
        for width in (1440, 390):
            path = f"screens/{page}-{width}.jpg"
            yield path, SHOW / path
    for i in (1, 2, 3):
        poster = f"motion-ep{i}.jpg"
        yield "media/" + poster, ROOT / "samples" / poster
        for locale in LOCALES:
            for extension in ("mp4", "srt"):
                film = f"localized/ep{i:02d}-{locale}.{extension}"
                yield "media/" + film, ROOT / "samples" / film
    for locale in LOCALES:
        path = f"film/trailer-{locale}.mp4"
        yield "media/" + path, ROOT / "samples" / path


def verify_studio_renders(folder=SHOW):
    proof = folder / "evidence"
    renders = json.loads((proof / "renders.json").read_bytes())
    assessment = json.loads((proof / "studio-alignment.json").read_bytes())
    studio = assessment["videos"]
    adjustment = assessment.get("manual_timing", {})
    if (
        adjustment.get("requested_delay_ms") != 160
        or abs(adjustment.get("observed_delay_ms", 0) - 160) > 40
        or len(adjustment.get("previews", [])) != 2
        or len(adjustment.get("aac_sha256", "")) != 64
    ):
        raise ValueError("Missing measurement of the manual lip timing control")
    recorded = {
        f"ep{item['episode']:02d}-{item['locale']}.mp4": item["sha256"]
        for item in renders
    }
    expected = {f"ep{i:02d}-{lang}.mp4" for i in (1, 2, 3) for lang in LOCALES}
    if recorded.keys() != expected or len(renders) != len(expected):
        raise ValueError("Missing or duplicate studio render receipts")
    with (folder / "converted-ja.mp4").open("rb") as stream:
        recorded["converted-ja.mp4"] = hashlib.file_digest(stream, "sha256").hexdigest()
    if (
        len(studio) != len(recorded)
        or {item["video"]: item["sha256"] for item in studio} != recorded
    ):
        raise ValueError("Refresh the independent checks on the latest studio renders")
    return {k: adjustment[k] for k in ("requested_delay_ms", "observed_delay_ms")}


def snapshot():
    adjustment = verify_studio_renders()
    check_reel(SHOW / "lips/compare.mp4", SHOW / "evidence/lip-reel.json")
    data = read_gallery(SHOW)
    if data.get("timingCheck") != adjustment:
        raise ValueError("Stale timing check in gallery")
    if not data["summary"]["tests"] or any(
        row["code"] for row in data["summary"]["tests"]
    ):
        raise ValueError("Only a complete, passing test record may be included")
    if data["summary"] != json.loads((SHOW / "evidence/summary.json").read_bytes()):
        raise ValueError("Stale summary")
    for filename, value in data["captionFiles"].items():
        if filename != Path(filename).name:
            raise ValueError(filename)
        src = (
            ROOT / "samples/localized" if filename.startswith("ep") else SHOW
        ) / filename
        if src.read_bytes() != value.encode("utf8"):
            raise ValueError(f"Captions changed, refresh the gallery: {filename}")
    report = read_alignment(SHOW / "evidence/lip-sync.json")
    if data.get("lips") != report["videos"]:
        raise ValueError("Refresh the comparison metrics before packaging")
    if (SHOW / "lip-sync.html").read_text(encoding="utf8") != demo_page():
        raise ValueError("Refresh the comparison page with scripts/lip_showcase.py")
    for path, src in local_content():
        if path.startswith("lips/"):
            public = (
                ROOT
                / "public"
                / ("muqiao-logo.png" if path == "lips/brand.png" else path)
            )
            if public.read_bytes() != src.read_bytes():
                raise ValueError("Stale comparison asset: " + path)
    data["mediaRoot"] = "media/"
    return gallery_script(data)


def package(output, extract_to=None):
    entry = f"{NAME}/打开演示.html"
    prefix = f"{NAME}/{CONTENTS}/"
    items = list(local_content())
    files = dict(items)
    if len(files) != len(items):
        raise ValueError("Duplicate name in the demo inventory")
    # Count the allow-listed groups before adding the entry point and data.js.
    # A missing report must not be masked by an extra screenshot.
    counts = Counter(
        path.partition("/")[0] if "/" in path else "root" for path in files
    )
    expected_counts = {
        "root": 16,
        "screens": 52,
        "media": 31,
        "evidence": 20,
        "lips": 10,
    }
    if counts != expected_counts:
        raise ValueError(f"Unexpected demo inventory {dict(counts)}")
    if extract_to is not None and extract_to.exists():
        raise FileExistsError("Use a new directory for the extraction check")
    script = snapshot()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as staging:
        archive = Path(staging) / "demo.zip"
        with zipfile.ZipFile(
            archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6
        ) as zf:
            zf.writestr(entry, ENTRY)
            zf.writestr(prefix + "data.js", script)
            for rel, path in files.items():
                if path.is_symlink() or not path.is_file() or not path.stat().st_size:
                    raise ValueError(path)
                binary = path.suffix in (".mp4", ".jpg", ".webp", ".zip", ".png")
                zf.write(
                    path,
                    prefix + rel,
                    compress_type=zipfile.ZIP_STORED
                    if binary
                    else zipfile.ZIP_DEFLATED,
                )
        with zipfile.ZipFile(archive) as zf:
            expected = {entry, prefix + "data.js"} | {prefix + name for name in files}
            if len(zf.namelist()) != len(expected) or set(zf.namelist()) != expected:
                raise ValueError("Invalid file inventory")
            if zf.testzip() is not None:
                raise ValueError("Corrupt ZIP member")
            for rel, path in files.items():
                with path.open("rb") as src, zf.open(prefix + rel) as member:
                    if (
                        hashlib.file_digest(src, "sha256").digest()
                        != hashlib.file_digest(member, "sha256").digest()
                    ):
                        raise ValueError(f"Mismatch: {rel}")
            if extract_to is not None:
                zf.extractall(extract_to)
                print("Open", extract_to / entry)
        publish_file(archive, output)
    with output.open("rb") as f:
        print(
            output.name,
            len(files) + 2,
            "files",
            output.stat().st_size,
            "bytes",
            hashlib.file_digest(f, "sha256").hexdigest(),
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT / (NAME + "体验版.zip"))
    parser.add_argument("--extract-to", type=Path)
    args = parser.parse_args()
    if args.output.suffix.lower() != ".zip":
        parser.error("Output must be a .zip file")
    package(args.output, args.extract_to)
