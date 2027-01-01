"""Cut three new, vertical storyboards using original stills. Leave legacy episodes intact."""

import argparse
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import media  # noqa: E402

SAMPLES = ROOT / "samples"
FILM = SAMPLES / "film"
FPS = 24
SECONDS = 90
# Portrait extractions are static shots. No facial warping or generated movement.
PANELS = {
    "book": ("keepsakes", 0),
    "window": ("keepsakes", 1),
    "portrait": ("keepsakes", 2),
    "recognition": ("platform", 0),
    "memory": ("platform", 1),
    "exit": ("platform", 2),
    "ticket": ("recording", 0),
    "tape": ("recording", 1),
    "listening": ("recording", 2),
}
# Original 1536x1024 location plates. Widths are multiples of nine.
PLATES = {
    "arrival": (SAMPLES / "station.png", 576, 504, 0),
    "signal": (SAMPLES / "station.png", 540, 840, 40),
    "lin": (FILM / "lin.png", 576, 256, 0),
    "zhou": (FILM / "zhou.png", 576, 736, 0),
    "clock": (FILM / "clock.png", 576, 342, 0),
    "tracks": (FILM / "tracks.png", 576, 652, 0),
    "bench": (FILM / "tracks.png", 540, 64, 64),
    "lamp": (FILM / "tracks.png", 486, 1040, 130),
}
SHOTS = [
    [
        (0, "arrival"),
        (2.25, "lin"),
        (8, "tracks"),
        (12, "signal"),
        (15, "zhou"),
        (20.5, "ticket"),
        (26, "book"),
        (30, "lin"),
        (34, "book"),
        (40, "ticket"),
        (44, "bench"),
        (46.5, "zhou"),
        (53, "tracks"),
        (58, "clock"),
        (62.5, "lin"),
        (66, "clock"),
        (72.5, "lamp"),
        (77.5, "zhou"),
        (83, "tracks"),
    ],
    [
        (0, "window"),
        (3, "lin"),
        (8.5, "window"),
        (13, "bench"),
        (17, "zhou"),
        (22, "window"),
        (27, "portrait"),
        (33, "recognition"),
        (39, "portrait"),
        (45.5, "memory"),
        (51, "zhou"),
        (56, "recognition"),
        (62, "window"),
        (66, "portrait"),
        (71, "recognition"),
        (76, "memory"),
        (81.5, "portrait"),
        (86, "tape"),
    ],
    [
        (0, "clock"),
        (2, "zhou"),
        (6.5, "clock"),
        (11.5, "tape"),
        (17, "lin"),
        (22, "tape"),
        (28, "portrait"),
        (35, "memory"),
        (40, "recognition"),
        (46, "clock"),
        (51, "tape"),
        (55, "listening"),
        (61.5, "portrait"),
        (67, "memory"),
        (74, "listening"),
        (80.5, "exit"),
    ],
]


def frame(name):
    if name in PANELS:
        strip, index = PANELS[name]
        return FILM / (strip + "-strip.png"), f"crop=522:928:{[18, 574, 1132][index]}:6"
    path, width, x, y = PLATES[name]
    return path, f"crop={width}:{width // 9 * 16}:{x}:{y}"


def record(path, meta=None):
    with path.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    return {"file": path.name, "size": path.stat().st_size, "hash": digest, "meta": meta or {}}


def soundtrack(path):
    return media.ffmpeg("-i", path, "-map", "0:a:0", "-c:a", "copy", "-f", "adts", "pipe:1")


def make_cut(index, output, work):
    edits = SHOTS[index - 1]
    source = SAMPLES / f"ep{index}.mp4"
    result = output / f"cinema-ep{index}.mp4"
    thumbs = output / f"cinema-ep{index}.jpg"
    inputs = []
    for i, (at, name) in enumerate(edits):
        end = edits[i + 1][0] if i + 1 < len(edits) else SECONDS
        count = (end - at) * FPS
        assert count == int(count) and count > 0
        still, crop = frame(name)
        shot = work / f"cut-{name}-{int(count)}.mp4"
        if not shot.exists():
            vf = f"{crop},scale=540:960:flags=lanczos,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop={int(count) - 1}"
            media.ffmpeg(
                "-framerate",
                str(FPS),
                "-i",
                still,
                "-vf",
                vf,
                "-c:v",
                "libx264",
                "-crf",
                "17",
                "-preset",
                "veryfast",
                "-threads",
                "2",
                "-an",
                shot,
            )
        inputs.append(f"file '{shot.name}'")
    (work / "shots.txt").write_text("\n".join(inputs) + "\n", encoding="ascii")
    media.ffmpeg(
        "-f",
        "concat",
        "-safe",
        "1",
        "-i",
        "shots.txt",
        "-i",
        source,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        "-metadata:s:a:0",
        "language=eng",
        result,
        cwd=work,
    )
    qc = media.probe(result)
    assert (qc["width"], qc["height"], qc["fps"], qc["duration"]) == (540, 960, FPS, 90_000), qc
    assert soundtrack(result) == soundtrack(source), "Dialogue packets changed"
    media.ffmpeg("-xerror", "-i", result, "-f", "null", "-")
    media.ffmpeg("-i", result, "-frames:v", "1", "-q:v", "2", thumbs)
    print(f"{result.name}: {len(edits)} shots, 90 seconds, identical English audio", flush=True)
    return {"video": record(result, qc), "poster": record(thumbs), "shots": edits}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=SAMPLES)
    destination = parser.parse_args().output.resolve()
    destination.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="muqiao-film-") as folder:
        chapters = [make_cut(i + 1, destination, Path(folder)) for i in range(len(SHOTS))]
    (destination / "storyboards.json").write_text(
        json.dumps(chapters, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
