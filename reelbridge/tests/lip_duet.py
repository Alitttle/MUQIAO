"""Check the final pixels for manual speaker selection in a two-person shot."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_runtime import temp  # noqa: E402
from app import lipsync, media  # noqa: E402
from app.lipsync.directions import SHOTS  # noqa: E402
from scripts.sync_samples import digest, mix_file, takes  # noqa: E402


def repeats(folder):
    """Use the very same source frames and sound for left, right and narration."""
    shot, source = folder / "clip.mp4", folder / "shared.mp4"
    line, audio = folder / "line.wav", folder / "repeats.wav"
    original, _ = takes("ep03")
    media.ffmpeg(
        "-ss",
        "6",
        *media.input_args(original),
        "-frames:v",
        60,
        "-an",
        "-c:v",
        "libx264",
        "-threads",
        2,
        "-crf",
        14,
        shot,
    )
    media.ffmpeg(
        "-ss",
        "1.96",
        *media.input_args(mix_file("ep03", "ja-JP")),
        "-t",
        "2.5",
        "-vn",
        "-ac",
        1,
        "-ar",
        16000,
        line,
    )
    for part, dest in ((shot, source), (line, audio)):
        media.ffmpeg("-stream_loop", 2, *media.input_args(part), "-c", "copy", dest)
    assert media.probe(audio, "audio")["duration"] == 7500
    return source, audio


def mouths(file):
    import numpy as np

    # Both actors move. Use fixed, separate strips of the *decoded film*, not
    # coordinates or identities from the model under test.
    raw = media.ffmpeg(
        *media.input_args(file),
        "-an",
        "-vf",
        "crop=540:224:0:208",
        "-pix_fmt",
        "gray",
        "-f",
        "rawvideo",
        "pipe:1",
    )
    return np.frombuffer(raw, np.uint8).reshape(3, 60, 224, 540)


def check(folder):
    lipsync.activate()
    import numpy as np
    from app.lipsync.pipeline import render

    source, audio = repeats(folder)
    key = digest(source)
    assert key not in SHOTS
    meta = media.probe(source)
    assert meta["fps"] == 24 and meta["duration"] == 7500
    before = mouths(source)
    assert np.array_equal(before[0], before[1]) and np.array_equal(before[0], before[2])

    targets = {"first": "left", "second": "right", "narration": "skip"}
    cues = [
        {"key": name, "start": i * 2500, "end": (i + 1) * 2500}
        for i, name in enumerate(targets)
    ]
    out = folder / "result.mp4"
    qc = render(source, meta, cues, audio, out, targets=targets, digest=key)
    assert digest(source) == key and media.probe(out)["duration"] == 7500
    assert qc["segments"] == 2 and qc["skipped"] == {"narration": "skip"}
    assert all(r["end"] <= 120 for r in qc["ranges"])

    # Ignore small H.264 quantization differences. The third repeat is a control
    # for the exact same encoding, including any GOP and cut effects.
    changed = np.abs(mouths(out).astype(np.int16) - before) > 16

    def active(strip):
        return np.count_nonzero(strip.sum(axis=(2, 3)) >= 55, axis=1).tolist()

    left, right = active(changed[:, :, :, :289]), active(changed[:, :, :, 322:])
    print("Changed frames by repeat", {"left": left, "right": right})
    assert left[0] >= 17 and right[1] >= 17
    assert right[0] == left[1] == left[2] == right[2] == 0
    print("PASS two moving actors, speaker selection and off-screen control")


if __name__ == "__main__":
    try:
        check(Path(temp.name))
    finally:
        temp.cleanup()
