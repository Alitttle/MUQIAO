"""Listen to the final MP4 audio independently of track names and synthesis metadata."""

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import media, providers  # noqa: E402


def inspect(model, path, expected, duration=36_000):
    meta = media.probe(path)
    assert meta["video_codec"] == "h264" and meta["audio_codecs"] == ["aac"], meta
    assert abs(meta["duration"] - duration) < 100, meta
    assert meta["audio_languages"] == [{"ja": "jpn", "en": "eng", "es": "spa", "pt": "por"}[expected]], meta
    media.ffmpeg("-xerror", *media.input_args(path), "-f", "null", "-")
    pcm = media.ffmpeg(
        *media.input_args(path), "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"
    )
    signal = np.frombuffer(pcm, dtype="<i2").astype("float32") / 32768
    parts, info = model.transcribe(signal, beam_size=3, vad_filter=True, condition_on_previous_text=False)
    recognized = [part.text.strip() for part in parts if part.text.strip()]
    result = dict(
        group=path.parent.name,
        name=path.name,
        expected=expected,
        detected=info.language,
        confidence=round(info.language_probability, 3),
        text=recognized,
        **meta,
    )
    print(path.name, info.language, result["confidence"], len(recognized), flush=True)
    return result


def check_movement(path, cuts, count):
    """Catch accidental frozen runs inside shots, excluding cuts and the caption area."""
    pixels = media.ffmpeg(
        *media.input_args(path), "-vf", "scale=90:120", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1"
    )
    frames = np.frombuffer(pixels, np.uint8).reshape(-1, 120, 90)
    assert len(frames) == count and cuts == sorted(set(cuts)) and cuts[0] == 0
    for start, end in zip(cuts, cuts[1:] + [len(frames)], strict=True):
        shot = frames[start:end, 9:96, 9:-9].astype(np.int16)
        assert len(shot) >= 24
        adjacent = np.abs(np.diff(shot, axis=0)).mean(axis=(1, 2))
        changed = np.abs(shot[10:] - shot[:-10]) > 8
        assert (adjacent > 0.4).mean() > 0.95 and changed.mean() > 0.12, (path.name, start, end)
    print(path.name, len(cuts), "shots,", count, "decoded frames, no frozen shots", flush=True)


def check_motion():
    samples = ROOT / "samples"
    editions = json.loads((samples / "motion.json").read_text(encoding="utf-8"))
    edit = json.loads((samples / "film/edit-list.json").read_text(encoding="utf-8"))
    stories = json.loads((samples / "script.json").read_text(encoding="utf-8"))
    assert len(editions) == len(edit["episodes"]) == len(stories) == 3
    assert editions[0]["background"]["meta"]["duration"] == 36_000
    for number, entry in enumerate(editions, 1):
        for key in ("video", "poster", "background"):
            if key == "background" and key not in entry:
                continue
            item = entry[key]
            path = samples / item["file"]
            assert path.stat().st_size == item["size"]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == item["hash"]
        path = samples / entry["video"]["file"]
        assert path.name == f"motion-ep{number}.mp4"
        meta = media.probe(path)
        assert meta == entry["video"]["meta"] and meta["duration"] == 36_000
        assert (meta["width"], meta["height"], meta["fps"]) == (540, 960, 24)
        cuts = [(round(seconds * 24), label) for seconds, label in entry["shots"]]
        assert cuts == [(s[0], s[1]) for s in edit["episodes"][number - 1]]
        assert len(cuts) == (13, 13, 12)[number - 1]
        check_movement(path, [s for s, _ in cuts], 36 * 24)
        previous = 0
        for start, end, *texts in stories[number - 1]["lines"]:
            assert previous <= start < end <= meta["duration"] and len(texts) == 5 and all(texts)
            previous = end
    check_movement(samples / "film/preview-source.mp4", [s[0] for s in edit["trailer"]], 32 * 24)
    check_movement(ROOT / "public/platform-motion.mp4", [0], 117)


def check_storyboards():
    samples = ROOT / "samples"
    editions = json.loads((samples / "storyboards.json").read_text(encoding="utf-8"))
    assert len(editions) == 3
    for number, episode in enumerate(editions, 1):
        for key in ("video", "poster"):
            data = episode[key]
            path = samples / data["file"]
            assert path.stat().st_size == data["size"]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == data["hash"]
        video = samples / episode["video"]["file"]
        original = samples / f"ep{number}.mp4"
        timeline = [shot[0] for shot in episode["shots"]]
        assert len(timeline) >= 10 and timeline[0] == 0 and max(timeline) < 90
        assert sorted(set(timeline)) == timeline
        audio = ["-map", "0:a:0", "-c:a", "copy", "-f", "adts", "pipe:1"]
        assert media.ffmpeg("-i", video, *audio) == media.ffmpeg("-i", original, *audio)
        metadata = media.probe(video)
        assert metadata["duration"] == 90_000 and metadata["height"] == 960 and metadata["fps"] == 24
        print(video.name, "verified with", len(timeline), "shots and original dialogue", flush=True)


def check_localized_lips():
    from scripts.sync_samples import PLAYS, LANGS, FILM, digest, mix_file, takes

    manifest = json.loads((FILM / "lip-sync.json").read_bytes())
    assert len(manifest) == len(PLAYS) * len(LANGS)
    for play in PLAYS:
        source, lines = takes(play)
        for locale in LANGS:
            video = mix_file(play, locale)
            item = manifest[video.name]
            assert item["locale"] == locale and item["source_sha256"] == digest(source)
            assert item["video_sha256"] == digest(video)
            assert item["caption_sha256"] == digest(video.with_suffix(".srt"))
            lip = item["lip_sync"]
            assert lip["segments"] == len(lines) == lip["total"]
            assert sum(r["end"] - r["start"] for r in lip["ranges"]) == lip["frames"]
            assert lip["frames"] + sum(p["preserved"] for p in lip["partial"].values()) == lip["planned"]
    print("PASS published shots, localized masters, captions and lip coverage", flush=True)


if __name__ == "__main__":
    check_localized_lips()
    check_storyboards()
    check_motion()
    parser = argparse.ArgumentParser()
    parser.add_argument("clips", type=Path, nargs="*")
    parser.add_argument("--matrix-dir", type=Path)
    args = parser.parse_args()
    files = sorted((ROOT / "samples/localized").glob("ep*-*.mp4"))
    assert len(files) == 12
    model = WhisperModel(
        str(providers.ASR_PATH), device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True
    )
    results = [inspect(model, f, f.stem.split("-")[1]) for f in files]
    folder = args.matrix_dir or ROOT / "evidence"
    matrix = sorted(folder.glob("ep??-??-??.mp4"))
    if args.matrix_dir:
        manifest = json.loads((folder / "acceptance.json").read_text(encoding="utf-8"))
        by_name = {row["file"]: row["sha256"] for row in manifest["renders"]}
        assert len(matrix) == len(by_name) == 12, "Current matrix missing a freshly produced master"
        for path in matrix:
            assert hashlib.sha256(path.read_bytes()).hexdigest() == by_name[path.name]
    if len(matrix) == 12:
        # The optional, archived evidence folder can still contain the original 90-second cut.
        for f in matrix:
            duration = 36_000 if args.matrix_dir or media.probe(f)["duration"] < 60_000 else 90_000
            results.append(inspect(model, f, f.stem.split("-")[1], duration))
    previews = sorted((ROOT / "samples/film").glob("trailer-*.mp4"))
    assert len(previews) == 4
    results.extend(inspect(model, f, f.stem.split("-")[1], 32_000) for f in previews)
    for extra in args.clips:
        results.append(inspect(model, extra.resolve(), "ja"))
    output = Path(os.environ.get("REEL_AUDIO_EVIDENCE", ROOT / ".qa/audio-verification.json"))
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    unexpected = [r for r in results if r["detected"] != r["expected"] or not r["text"]]
    assert not unexpected, unexpected
