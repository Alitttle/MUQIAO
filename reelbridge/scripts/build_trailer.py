"""Four versions of the same moving 32-second edit. No generative model needed."""
import argparse
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import media, providers  # noqa: E402
from scripts.localize_samples import caption_english  # noqa: E402
from scripts.publish_media import publish_file  # noqa: E402

SAMPLES = ROOT / "samples"
FILM = SAMPLES / "film"
TIMELINE = json.loads((FILM / "timeline.json").read_text("utf8"))
STARTS, DURATION = TIMELINE["starts"], TIMELINE["duration"]
COLS = {"en-US": 3, "es-MX": 4, "pt-BR": 5, "ja-JP": 6}


def render(work, base, locale, col, output):
    rows = json.loads((SAMPLES / "script.json").read_text("utf-8"))[0]["lines"]
    assert len(rows) == len(STARTS)
    clips = []
    cues = []
    for index, row in enumerate(rows):
        start = STARTS[index]
        end = (STARTS + [DURATION])[index + 1] - 250
        if locale == "en-US":
            # The finished English dialogue and station sound are already in the source.
            display_end = min(end, start + row[1] - row[0])
        else:
            wav = work / f"{locale}-{index}.wav"
            providers.synthesize(row[col], locale, "A" if row[2] == "林夏" else "B", wav)
            spoken = media.probe(wav, "audio")["duration"]
            display_end = min(end, start + max(spoken + 520, 3000))
            clips.append(wav)
        cues.append(
            dict(key=f"t{index}", start=start, end=display_end, lang="en", speaker=row[2],
                 source=row[3], target=row[col])
        )
    providers.validate_translation(cues, locale)
    file = work / f"trailer-{locale}.mp4"
    if locale == "en-US":
        qc = caption_english(base, file, cues, work)
    else:
        qc = media.compose(base, media.probe(base), cues, clips, SAMPLES / "station-rain.m4a",
                           file, work, quality="high", locale=locale)
    media.ffmpeg("-xerror", *media.input_args(file), "-f", "null", "-")
    assert abs(qc["duration"] - DURATION) < 80 and max(qc["fit_rates"]) < 1.25, qc
    publish_file(file, output / file.name)
    publish_file(work / "captions.srt", output / f"trailer-{locale}.srt")
    print(locale, qc["duration"], qc["audio_languages"], qc["fit_rates"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Prepare trailer mixes for scripts/sync_samples.py")
    parser.add_argument("--output", type=Path, default=ROOT / ".qa/sample-mixes")
    output = parser.parse_args().output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        work = Path(tmp)
        for locale, column in COLS.items():
            render(work, FILM / "preview-source.mp4", locale, column, output)
    print("Mixes:", output, "· Next: scripts/sync_samples.py --mix-dir", output)
