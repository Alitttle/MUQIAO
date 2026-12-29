"""Listen to the final MP4 audio independently of track names and synthesis metadata."""

import json
import os
import sys
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import media, providers


def inspect(model, path, expected):
    meta = media.probe(path)
    assert meta["video_codec"] == "h264" and meta["audio_codecs"] == ["aac"], meta
    assert abs(meta["duration"] - (32_000 if path.name.startswith("trailer") else 90_000)) < 100, meta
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


if __name__ == "__main__":
    files = sorted((ROOT / "samples/localized").glob("ep*-*.mp4"))
    assert len(files) == 12
    model = WhisperModel(
        str(providers.ASR_PATH), device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True
    )
    results = [inspect(model, f, f.stem.split("-")[1]) for f in files]
    matrix = sorted((ROOT / "evidence").glob("ep??-??-??.mp4"))
    if len(matrix) == 12:
        results.extend(inspect(model, f, f.stem.split("-")[1]) for f in matrix)
    previews = sorted((ROOT / "samples/film").glob("trailer-*.mp4"))
    assert len(previews) == 4
    results.extend(inspect(model, f, f.stem.split("-")[1]) for f in previews)
    for extra in sys.argv[1:]:
        results.append(inspect(model, Path(extra).resolve(), "ja"))
    output = Path(os.environ.get("REEL_AUDIO_EVIDENCE", ROOT / ".qa/audio-verification.json"))
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    unexpected = [r for r in results if r["detected"] != r["expected"] or not r["text"]]
    assert not unexpected, unexpected
