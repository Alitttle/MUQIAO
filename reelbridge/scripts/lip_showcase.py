"""Adapt the lip comparison for the offline showcase (no application or account required)."""

import argparse
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.publish_media import publish_file  # noqa: E402
from scripts.sync_samples import (  # noqa: E402
    COMPARISONS,
    FILM,
    LANGS,
    PLAYS,
    digest,
    mix_file,
    takes,
)


def read_alignment(path):
    """Only pair a report with the exact published video and cue timeline."""
    report = json.loads(path.read_bytes())
    releases = json.loads((FILM / "lip-sync.json").read_bytes())
    rows = {row["video"]: row for row in report["videos"]}
    expected = {mix_file(play, lang).name for play in PLAYS for lang in LANGS}
    if rows.keys() != expected or len(report["videos"]) != len(expected):
        raise ValueError(
            "Missing or duplicate lip-sync checks for a language or episode"
        )
    for play in PLAYS:
        source, cues = takes(play)
        camera = digest(source)
        for lang in LANGS:
            video = mix_file(play, lang)
            row = rows[video.name]
            master = releases[video.name]
            if not (
                row["sha256"] == master["video_sha256"] == digest(video)
                and master["source_sha256"] == camera
                and row["processed_frames"] == master["lip_sync"]["frames"]
            ):
                raise ValueError("Lip-sync report does not match " + video.name)
            lines = row["dialogue"]
            if (
                len(lines) != len(cues)
                or sum(c["windows"] for c in lines) != row["localized"]["n"]
            ):
                raise ValueError("Incomplete dialogue checks for " + video.name)
            for cue, line in zip(cues, lines, strict=True):
                if (
                    (cue["key"], cue["start"], cue["end"])
                    != (line["cue"], line["from_ms"], line["to_ms"])
                    or line["windows"] < 0
                    or (
                        line["windows"]
                        and line.get("offset_ms") not in range(-480, 481, 40)
                    )
                ):
                    raise ValueError("Invalid review position in " + video.name)
    return report


def read_gallery(output):
    source = (output / "data.js").read_text(encoding="utf8")
    return json.loads(source.removeprefix("window.MUQIAO = ").strip().removesuffix(";"))


def script(data):
    return "window.MUQIAO = " + json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def refresh_metrics(output, path):
    data = read_gallery(output)
    report = read_alignment(path)
    data["lips"] = report["videos"]
    evidence = output / "evidence"
    evidence.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as temp:
        records = Path(temp) / "lip-sync.json"
        records.write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n",
            encoding="utf8",
            newline="\n",
        )
        js = Path(temp) / "data.js"
        js.write_text(script(data), encoding="utf8", newline="\n")
        publish_file(records, evidence / records.name)
        publish_file(js, output / js.name)


def check_reel(movie, receipt):
    data = json.loads(receipt.read_bytes())
    expected = [
        (f"{prefix}{lang}.mp4", frames)
        for prefix, (_, frames, _, _) in COMPARISONS.items()
        for lang in LANGS
    ]
    if data["sha256"] != digest(movie) or data["fps"] != 24 or data["duration"] != 29:
        raise ValueError("Unexpected comparison reel")
    first = 0
    for info, (filename, count) in zip(data["clips"], expected, strict=True):
        if (info["file"], info["frames"], info["start"], info["sha256"]) != (
            filename,
            count,
            first,
            digest(ROOT / "public/lips" / filename),
        ):
            raise ValueError("Regenerate the portable reel for " + filename)
        first += count
    if data["frames"] != first or first != 696:
        raise ValueError("Wrong frame count for the comparison")


def publish_reel(path):
    receipt = path.with_suffix(".mp4.json")
    check_reel(path, receipt)
    publish_file(path, ROOT / "public/lips/compare.mp4")
    publish_file(receipt, FILM / "lip-reel.json")


def copy_demo(output):
    public = ROOT / "public"
    output.mkdir(parents=True, exist_ok=True)
    folder = output / "lips"
    folder.mkdir(exist_ok=True)
    for code in LANGS:
        for prefix in COMPARISONS:
            name = f"{prefix}{code}.mp4"
            publish_file(public / "lips" / name, folder / name)
    movie = public / "lips/compare.mp4"
    receipt = FILM / "lip-reel.json"
    check_reel(movie, receipt)
    (output / "evidence").mkdir(exist_ok=True)
    publish_file(movie, folder / "compare.mp4")
    publish_file(receipt, output / "evidence/lip-reel.json")
    publish_file(public / "muqiao-logo.png", folder / "brand.png")
    with tempfile.TemporaryDirectory(dir=output) as temp:
        staged = Path(temp) / "lip-sync.html"
        staged.write_text(demo_page(), encoding="utf8", newline="\n")
        publish_file(staged, output / staged.name)


def demo_page():
    text = (ROOT / "public" / "lip-sync.html").read_text("utf-8")
    for old, new in (
        ('href="./"', 'href="index.html"'),
        ('href="./app/"', 'href="index.html#watch"'),
        ('href="./app/?demo=1#/sample"', 'href="index.html#watch"'),
        ("用第一集试做", "播放完整剧集"),
        ("返回工作台", "返回演示"),
        ("muqiao-logo.png", "lips/brand.png"),
        ("muqiao-icon.png", "icon.png"),
        ("在自己的视频中使用", "在工作台中使用"),
        (
            "播放本页的对照片段无需安装模型。",
            "本页可离线播放，实际生成需要运行幕桥工作台。",
        ),
    ):
        if old not in text:
            raise ValueError("Check the comparison page: " + old)
        text = text.replace(old, new)
    return text


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--alignment",
        type=Path,
        help="Complete tests/lip_alignment.py report matching the published masters",
    )
    parser.add_argument(
        "--reel",
        type=Path,
        help="29 second reel with the matching .mp4.json from scripts/lip_reel.mjs",
    )
    args = parser.parse_args()
    if args.reel:
        publish_reel(args.reel)
    output = ROOT.parent / "outputs" / "幕桥体验升级"
    if args.alignment:
        refresh_metrics(output, args.alignment)
    copy_demo(output)
