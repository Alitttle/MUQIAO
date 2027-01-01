"""Assemble the original generated motion takes and the English mix.

For the editor who has the source clips. End users only need the finished MP4s.
The edit list uses 24 fps frame numbers, inclusive in / exclusive out.
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app import media  # noqa: E402
from scripts.build_storyboards import record  # noqa: E402

FILM = ROOT / "samples" / "film"
PLAN = json.loads((FILM / "edit-list.json").read_text("utf8"))
FPS = 24


def picture(takes, shots, audio, target, wide=False):
    width, height, length = (1152, 768, 32) if wide else (540, 960, 36)
    inputs, filters = [], []
    for i, (at, name, offset) in enumerate(shots):
        end = shots[i + 1][0] if i + 1 < len(shots) else length * FPS
        count = end - at
        assert count > 0 and offset >= 0 and offset + count <= PLAN["takes"][name]["frames"], name
        inputs += ["-threads", "1", "-i", takes / (name + ".mp4")]
        filters.append(
            f"[{i}:v]trim=start_frame={offset}:end_frame={offset + count},"
            f"setpts=PTS-STARTPTS,scale={width}:{height}:flags=lanczos,setsar=1[v{i}]"
        )
    streams = "".join(f"[v{i}]" for i in range(len(shots)))
    filters.append(streams + f"concat=n={len(shots)}:v=1:a=0,fps={FPS},format=yuv420p[film]")
    temp = target.with_suffix(".tmp.mp4")
    media.ffmpeg(
        "-y", "-filter_complex_threads", "2", *inputs, "-i", audio,
        "-filter_complex", ";".join(filters), "-map", "[film]", "-map", f"{len(shots)}:a:0",
        "-c:v", "libx264", "-threads", "4", "-preset", "medium", "-crf", "16",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-c:a", "aac", "-b:a", "160k", "-metadata:s:a:0", "language=eng",
        "-movflags", "+faststart", temp,
    )
    meta = media.probe(temp)
    assert (meta["duration"], meta["width"], meta["height"], meta["fps"]) == (
        length * 1000, width, height, FPS
    ), meta
    assert meta["audio_languages"] == ["eng"] and meta["audio_tracks"] == 1
    media.ffmpeg("-v", "error", "-xerror", "-i", temp, "-f", "null", "-")
    temp.replace(target)
    print(target.name, len(shots), "shots", target.stat().st_size, flush=True)
    return record(target, meta)


def edit(takes, mix, output):
    output.mkdir(parents=True, exist_ok=True)
    films = output / "film"
    films.mkdir(exist_ok=True)
    bed = output / "station-rain.m4a"
    media.ffmpeg("-y", "-i", mix / "station-bed.wav", "-c:a", "aac", "-b:a", "128k", bed)
    manifest = []
    for num, shots in enumerate(PLAN["episodes"], 1):
        name = f"motion-ep{num}"
        path = output / (name + ".mp4")
        still = output / (name + ".jpg")
        video = picture(takes, shots, mix / f"episode-{num}.wav", path)
        # Use a real frame near a story beat in each episode.
        media.ffmpeg(
            "-y", "-ss", ["3.26", "4.68", "6.41"][num - 1], "-i", path,
            "-frames:v", "1", "-q:v", "2", still,
        )
        item = dict(video=video, poster=record(still), shots=[[x / FPS, s] for x, s, _ in shots])
        if num == 1:
            item["background"] = record(bed, media.probe(bed, "audio"))
        manifest.append(item)
    picture(takes, PLAN["trailer"], mix / "trailer.wav", films / "preview-source.mp4", True)
    media.ffmpeg(
        "-y", "-i", takes / (PLAN["hero"] + ".mp4"), "-an", "-frames:v", "117", "-vf", "format=yuv420p",
        "-c:v", "libx264", "-crf", "20", "-threads", "4", "-preset", "slow",
        "-movflags", "+faststart", output / "platform-motion.mp4",
    )
    (output / "motion.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--takes", type=Path, required=True)
    parser.add_argument("--mix", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    edit(args.takes, args.mix, args.output)
