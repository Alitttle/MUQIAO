"""Build the published examples from the original screenplay, never a QA export."""

import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import media, providers


def build(episode, chapter, locale, column):
    folder = ROOT / "samples"
    output = folder / "localized"
    output.mkdir(exist_ok=True)
    src = folder / f"ep{episode}.mp4"
    name = f"ep{episode:02d}-{locale}"
    cues = [
        dict(start=row[0], end=row[1], speaker=row[2], source=row[3], target=row[column])
        for row in chapter["lines"]
    ]
    providers.validate_translation(cues, locale)
    with tempfile.TemporaryDirectory(dir=output) as temp:
        work = Path(temp)
        clips = []
        for i, cue in enumerate(cues):
            voice = "A" if cue["speaker"] == "林夏" else "B"
            clips.append(work / f"{i}.wav")
            engine = providers.synthesize(cue["target"], locale, voice, clips[-1])
        dest = work / "example.mp4"
        qc = media.compose(src, media.probe(src), cues, clips, None, dest, work, locale=locale)
        media.ffmpeg(*media.input_args(dest), "-f", "null", "-")
        dest.replace(output / (name + ".mp4"))
        (work / "captions.srt").replace(output / (name + ".srt"))
        print(name, engine, qc["duration"], "ms", flush=True)


if __name__ == "__main__":
    story = json.loads((ROOT / "samples/script.json").read_text("utf-8"))
    for locale, col in [("ja-JP", 6), ("es-MX", 4), ("pt-BR", 5), ("en-US", 3)]:
        if len(sys.argv) == 1 or locale in sys.argv[1:]:
            for episode, chapter in enumerate(story, 1):
                build(episode, chapter, locale, col)
