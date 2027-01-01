"""Re-render localised samples from clean camera masters and approved audio mixes."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import lipsync, media  # noqa: E402
from scripts.publish_media import publish_file  # noqa: E402

SAMPLES = ROOT / "samples"
FILM = SAMPLES / "film"
LANGS = {"ja-JP": "jpn", "es-MX": "spa", "pt-BR": "por", "en-US": "eng"}
PLAYS = ("ep01", "ep02", "ep03", "trailer")
# Two actors at the same scale, with a single soundtrack shared by both halves.
# All in/out points are whole frames on the original 24 fps timeline.
COMPARISONS = {
    "": (57, 78, 112, 124),
    "zhou-": (426, 96, 132, 172),
}


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def takes(play):
    if play == "trailer":
        path = FILM / "preview-source.mp4"
        edit = json.loads((FILM / "timeline.json").read_bytes())
        starts = edit["starts"]
        slots = zip(starts, [t - 250 for t in starts[1:]] + [edit["duration"]])
    else:
        episode = int(play[-1])
        path = SAMPLES / f"motion-ep{episode}.mp4"
        script = json.loads((SAMPLES / "script.json").read_bytes())
        slots = [line[:2] for line in script[episode - 1]["lines"]]
    cues = [
        dict(key=str(i), start=start, end=end)
        for i, (start, end) in enumerate(slots, 1)
    ]
    return path, cues


def mix_file(play, locale):
    return (
        FILM if play == "trailer" else SAMPLES / "localized"
    ) / f"{play}-{locale}.mp4"


def grade(path, code, duration):
    info = media.probe(path)
    if (
        info["audio_languages"] != [LANGS[code]]
        or info["fps"] != 24
        or abs(info["duration"] - duration) > 80
    ):
        raise ValueError(f"Unexpected video properties: {path.name} {info}")
    media.ffmpeg("-xerror", *media.input_args(path), "-f", "null", "-")


def captions(sync, mix, locale, dest, work, portrait):
    # Render the checked SRT on top of the new picture. Stream-copy the approved
    # dialogue and ambience. Re-running this script never reprocesses generated lips.
    shutil.copyfile(mix.with_suffix(".srt"), work / "captions.srt")
    font = {"ja-JP": "Yu Gothic", "en-US": "Arial"}.get(locale, "Microsoft YaHei")
    style = (
        f"FontName={font},FontSize={15 if portrait else 16},Bold=-1,"
        f"Outline=1.2,Shadow=0.5,MarginV={52 if portrait else 46},MarginL=12,MarginR=12"
    )
    media.ffmpeg(
        *media.input_args(sync),
        *media.input_args(mix),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-vf",
        f"subtitles=captions.srt:force_style='{style}'",
        "-c:v",
        "libx264",
        "-crf",
        "17",
        "-pix_fmt",
        "yuv420p",
        "-threads",
        "3",
        "-preset",
        "fast",
        "-c:a",
        "copy",
        "-movflags",
        "+faststart",
        dest,
        cwd=work,
    )


def comparison(source, sync, mix, locale, dest, prefix=""):
    start, length, left, top = COMPARISONS[prefix]

    # Both crops stay above the caption band. Also works with a published master.
    def shot(path):
        return ["-ss", str(start / 24), *media.input_args(path)]

    zoom = f"crop=360:404:{left}:{top},scale=432:486:flags=lanczos,setsar=1"
    media.ffmpeg(
        *shot(source),
        *shot(sync),
        *shot(mix),
        "-filter_complex",
        f"[0:v]{zoom}[a];[1:v]{zoom}[b];[a][b]hstack=inputs=2[v]",
        "-map",
        "[v]",
        "-map",
        "2:a:0",
        "-t",
        str(length / 24),
        "-c:v",
        "libx264",
        "-crf",
        "15",
        "-pix_fmt",
        "yuv420p",
        "-threads",
        "3",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-metadata:s:a:0",
        f"language={LANGS[locale]}",
        "-movflags",
        "+faststart",
        dest,
    )
    grade(dest, locale, round(length * 1000 / 24))


def generate(folder, plays=PLAYS, mixes=None):
    from app.lipsync.pipeline import Video, prepare, report, encode
    from app.lipsync.inference import Animator

    model = Animator()
    for play in plays:
        source, cues = takes(play)
        video = Video.load(source, media.probe(source))
        key = digest(source)
        plan = prepare(video, cues, {}, key)
        qc = report(video, cues, {}, plan)
        print(play, qc["segments"], "lines,", qc["frames"], "frames", flush=True)
        if qc["segments"] != len(cues) or qc["frames"] < 200:
            raise ValueError(f"Check speaker selection: {play}")
        for locale in LANGS:
            start = time.monotonic()
            mix = mix_file(play, locale)
            if mixes:
                mix = mixes / mix.name
            dest = folder / mix.name
            if mix.resolve() == dest.resolve():
                raise ValueError(
                    "Keep the approved mix and candidate video in separate folders."
                )
            with tempfile.TemporaryDirectory(dir=folder) as temp:
                work = Path(temp)
                sync = work / "speech.mp4"
                encode(video, plan[1], mix, sync, model)
                captions(sync, mix, locale, work / mix.name, work, play != "trailer")
                grade(work / mix.name, locale, video.duration)
                if play == "ep01":
                    for prefix in COMPARISONS:
                        sample = work / f"{prefix}{locale}.mp4"
                        comparison(source, sync, mix, locale, sample, prefix)
                        publish_file(sample, folder / sample.name)
                publish_file(work / mix.name, dest)
                publish_file(work / "captions.srt", dest.with_suffix(".srt"))
            record = {
                "caption_sha256": digest(dest.with_suffix(".srt")),
                "source_sha256": key,
                "video_sha256": digest(dest),
                "locale": locale,
                "duration_ms": video.duration,
                "lip_sync": qc,
            }
            dest.with_suffix(".json").write_text(
                json.dumps(record, ensure_ascii=False, indent=2), encoding="utf8"
            )
            print(dest.name, round(time.monotonic() - start, 2), "s", flush=True)


def publish(folder):
    records, items = {}, []
    for play in PLAYS:
        source, cues = takes(play)
        key = digest(source)
        for locale in LANGS:
            output = mix_file(play, locale)
            src = folder / output.name
            record = json.loads(src.with_suffix(".json").read_bytes())
            if (
                record["video_sha256"] != digest(src)
                or record["caption_sha256"] != digest(src.with_suffix(".srt"))
                or record["source_sha256"] != key
                or record["locale"] != locale
                or record["lip_sync"]["segments"] != len(cues)
            ):
                raise ValueError("Stale or incomplete release: " + output.name)
            grade(src, locale, 32000 if play == "trailer" else 36000)
            records[output.name] = record
            items.append((src, output))
            items.append((src.with_suffix(".srt"), output.with_suffix(".srt")))
    comparisons = ROOT / "public/lips"
    comparisons.mkdir(exist_ok=True)
    for locale in LANGS:
        for prefix, (_, frames, _, _) in COMPARISONS.items():
            path = folder / f"{prefix}{locale}.mp4"
            grade(path, locale, round(frames * 1000 / 24))
            items.append((path, comparisons / path.name))
    log = folder / "lip-sync.json"
    log.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf8")
    items.append((log, FILM / log.name))
    for file, target in items:
        publish_file(file, target)
    print(
        f"Published {len(records)} versions and {len(LANGS) * len(COMPARISONS)} comparisons."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=ROOT / ".qa/lip-release")
    parser.add_argument(
        "--publish",
        action="store_true",
        help="Publish only an already checked, complete set",
    )
    parser.add_argument("--play", nargs="+", choices=PLAYS, default=PLAYS)
    parser.add_argument(
        "--mix-dir",
        type=Path,
        help="Use regenerated audio mixes and captions from this directory",
    )
    args = parser.parse_args()
    folder = args.output.resolve()
    folder.mkdir(exist_ok=True, parents=True)
    if folder in (SAMPLES, FILM, SAMPLES / "localized"):
        raise ValueError("Choose a separate staging folder.")
    if args.publish:
        publish(folder)
    else:
        if not lipsync.status()["available"]:
            raise RuntimeError(lipsync.status()["reason"])
        lipsync.activate()
        generate(folder, args.play, args.mix_dir.resolve() if args.mix_dir else None)
