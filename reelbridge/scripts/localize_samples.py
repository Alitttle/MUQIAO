"""Build the published examples from the original screenplay, never a QA export."""

import argparse
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import media, providers  # noqa: E402
from app.sample import sample_files  # noqa: E402
from scripts.publish_media import publish_file  # noqa: E402


def caption_english(src, dest, cues, work):
    """Retain the two performances, the tape message and the ambience in the source."""
    (work / "captions.srt").write_text(media.captions(cues, "srt"), encoding="utf8")
    meta = media.probe(src)
    portrait = meta["height"] > meta["width"]
    style = (f"FontName=Arial,FontSize={15 if portrait else 16},Bold=-1,Outline=1.2,"
             f"Shadow=0.5,MarginV={52 if portrait else 46},MarginL=12,MarginR=12")
    media.ffmpeg(*media.input_args(src), "-map", "0:v:0", "-map", "0:a:0",
                 "-vf", f"subtitles=captions.srt:force_style='{style}'",
                 "-c:v", "libx264", "-threads", "3", "-preset", "fast", "-crf", "19",
                 "-c:a", "copy", "-movflags", "+faststart", dest, cwd=work)
    qc = media.probe(dest)
    assert qc["audio_languages"] == ["eng"] and abs(qc["duration"] - meta["duration"]) < 90
    return {**qc, "fit_rates": [1.0 for _ in cues]}


def station_message(text, locale, dest):
    """Give the mother's recording its own voice and the sound of the old station speaker."""
    dry = dest.with_suffix(".dry.wav")
    if locale == "ja-JP":
        engine = providers.mei_speech(text, "A", dry, 0.95)
    else:
        engine = providers.synthesize(text, locale, "A", dry, 0.93)
    media.ffmpeg(
        *media.input_args(dry), "-af",
        "aresample=24000,asetrate=23040,aresample=24000,highpass=f=370,lowpass=f=3500,"
        "acompressor=threshold=0.08:ratio=3:attack=10:release=80:makeup=1.7,"
        "aecho=0.88:0.87:80|148:0.24|0.10", dest,
    )
    return engine


def build(episode, chapter, locale, column, output):
    folder = ROOT / "samples"
    output.mkdir(exist_ok=True, parents=True)
    src = folder / sample_files()[episode - 1]["video"]["file"]
    name = f"ep{episode:02d}-{locale}"
    cues = [
        dict(start=row[0], end=row[1], speaker=row[2], source=row[3], target=row[column])
        for row in chapter["lines"]
    ]
    providers.validate_translation(cues, locale)
    with tempfile.TemporaryDirectory(dir=output) as temp:
        work = Path(temp)
        dest = work / "example.mp4"
        if locale == "en-US":
            engine = "English picture mix"
            qc = caption_english(src, dest, cues, work)
        else:
            clips = []
            for i, cue in enumerate(cues):
                voice = "B" if cue["speaker"] == "周叔" else "A"
                clips.append(work / f"{i}.wav")
                if cue["speaker"] == "母亲":
                    engine = station_message(cue["target"], locale, clips[-1])
                else:
                    engine = providers.synthesize(cue["target"], locale, voice, clips[-1])
            qc = media.compose(src, media.probe(src), cues, clips, folder / "station-rain.m4a",
                               dest, work, quality="high", locale=locale)
        media.ffmpeg(*media.input_args(dest), "-f", "null", "-")
        publish_file(dest, output / (name + ".mp4"))
        publish_file(work / "captions.srt", output / (name + ".srt"))
        print(name, engine, qc["duration"], "ms", qc["fit_rates"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("locales", nargs="*")
    parser.add_argument("--output", type=Path, default=ROOT / ".qa/sample-mixes")
    opts = parser.parse_args()
    story = json.loads((ROOT / "samples/script.json").read_text("utf-8"))
    for locale, col in [("ja-JP", 6), ("es-MX", 4), ("pt-BR", 5), ("en-US", 3)]:
        if not opts.locales or locale in opts.locales:
            for episode, chapter in enumerate(story, 1):
                build(episode, chapter, locale, col, opts.output.resolve())
    print("Mixes:", opts.output.resolve(), "· Next: scripts/sync_samples.py --mix-dir", opts.output.resolve())
