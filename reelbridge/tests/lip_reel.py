"""Compare all moving frames and the 48 kHz speech of a portable lip-sync reel."""

import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import lipsync, media  # noqa: E402
from scripts.sync_samples import COMPARISONS, LANGS, digest  # noqa: E402

lipsync.activate()
import numpy as np  # noqa: E402


def gray(path, movie=False):
    picture = "crop=1080:608:0:164" if movie else "scale=1080:608:flags=lanczos"
    frames = media.ffmpeg(
        "-threads",
        "2",
        *media.input_args(path),
        "-an",
        "-filter_threads",
        "2",
        "-vf",
        picture + ",scale=432:244:flags=area,format=gray",
        "-threads",
        "1",
        "-f",
        "rawvideo",
        "pipe:1",
    )
    return np.frombuffer(frames, np.uint8).reshape(-1, 244, 432)


def sound(path):
    samples = media.ffmpeg(
        *media.input_args(path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "48000",
        "-f",
        "f32le",
        "pipe:1",
    )
    return np.frombuffer(samples, "<f4")


def audio_match(reference, reel):
    # Search +/- 50 ms. Also measure correlation at zero to catch reordered dialogue.
    n = 1 << (2 * len(reference) - 1).bit_length()
    a = np.fft.rfft(reference, n)
    b = np.fft.rfft(reel, n)
    curve = np.fft.irfft(a * b.conj(), n)
    offsets = np.arange(-2400, 2401)
    lag = int(offsets[np.argmax(curve[offsets])])
    corr = float(curve[0] / (np.linalg.norm(reference) * np.linalg.norm(reel)))
    return lag, corr


def check(path, receipt=None):
    manifest = json.loads((receipt or path.with_suffix(".mp4.json")).read_bytes())
    assert manifest["sha256"] == digest(path)
    meta = media.probe(path)
    assert (meta["width"], meta["height"], meta["duration"], meta["fps"]) == (
        1080,
        1080,
        29000,
        24,
    )
    assert meta["audio_tracks"] == 1 and meta["video_codec"] == "h264"
    pictures = gray(path, True)
    samples = sound(path)
    assert len(pictures) == 696 and 696 * 2000 <= len(samples) < 696 * 2000 + 1024
    expected = [
        (f"{prefix}{lang}.mp4", size)
        for prefix, (_, size, _, _) in COMPARISONS.items()
        for lang in LANGS
    ]
    index = 0
    for rec, (name, count) in zip(manifest["clips"], expected, strict=True):
        source = ROOT / "public" / "lips" / name
        assert rec["file"] == name and rec["sha256"] == digest(source)
        assert rec["frames"] == count and rec["start"] == index
        full = gray(source).astype(np.int16)
        section = pictures[index : index + count].astype(np.int16)
        assert len(full) == count

        # Exclude the added centre divider. A one-frame shift must not fit better.
        def error(pictures, reference):
            delta = np.abs(pictures - reference)
            return float((delta[:, :, :212].mean() + delta[:, :, 220:].mean()) / 2)

        errors = [
            error(section[1:-1], ref) for ref in (full[:-2], full[1:-1], full[2:])
        ]
        absolute = error(section, full)
        assert min(errors) == errors[1] and absolute < 2.5, (name, errors, absolute)
        lag, corr = audio_match(
            sound(source)[: count * 2000],
            samples[index * 2000 : (index + count) * 2000],
        )
        assert abs(lag) <= 2 and corr > 0.97, (name, lag, corr)
        print(
            "PASS",
            name,
            "frames",
            count,
            "luma MAE",
            round(absolute, 3),
            "lag",
            lag,
            "samples, correlation",
            round(corr, 4),
            flush=True,
        )
        index += count
    assert index == len(pictures) == manifest["frames"]
    print("PASS 29 s reel, both actors, all languages, positions and audio verified")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("video", type=Path)
    parser.add_argument("--receipt", type=Path, help="Path to the stored lip-reel.json")
    args = parser.parse_args()
    check(args.video.resolve(), args.receipt)
