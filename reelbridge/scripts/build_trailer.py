"""Produce the 32-second site preview without touching original episode media."""

import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import media, providers

SAMPLES = ROOT / "samples"
FILM = SAMPLES / "film"
# Timeline is shared by all four editions, including the site's interactive cue list.
STARTS = [0, 4000, 10250, 16250, 21500, 26750]
DURATION = 32000
SHOTS = [
    (0, "station"),
    (1.5, "lin"),
    (4, "zhou"),
    (10.25, "lin"),
    (14.5, "station"),
    (16.25, "zhou"),
    (20, "clock"),
    (24, "lin"),
    (26.75, "zhou"),
    (28.5, "tracks"),
]
COLS = {"en-US": 3, "es-MX": 4, "pt-BR": 5, "ja-JP": 6}


def picture_track(work):
    # Hard cuts on the dialogue. No face animation or synthetic lip movement.
    tracks = []
    for i, (start, shot) in enumerate(SHOTS):
        source = SAMPLES / "station.png" if shot == "station" else FILM / (shot + ".png")
        length = (SHOTS[i + 1][0] if i + 1 < len(SHOTS) else DURATION / 1000) - start
        mp4 = work / f"shot-{i}.mp4"
        media.ffmpeg(
            "-loop",
            "1",
            "-framerate",
            "24",
            "-i",
            source,
            "-t",
            str(length),
            "-vf",
            "scale=1152:768:flags=lanczos,setsar=1,format=yuv420p",
            "-threads",
            "4",
            "-c:v",
            "libx264",
            "-crf",
            "16",
            "-preset",
            "veryfast",
            "-an",
            mp4,
        )
        tracks.append(f"file '{mp4.name}'")
    (work / "list.txt").write_text("\n".join(tracks) + "\n", encoding="ascii")
    picture = work / "picture.mp4"
    media.ffmpeg("-f", "concat", "-safe", "1", "-i", "list.txt", "-c", "copy", picture, cwd=work)
    return picture


def render(work, base, locale, col):
    rows = json.loads((SAMPLES / "script.json").read_text("utf-8"))[0]["lines"]
    clips = []
    cues = []
    for index, row in enumerate(rows):
        start = STARTS[index]
        end = (STARTS + [DURATION])[index + 1] - 250
        wav = work / f"{locale}-{index}.wav"
        providers.synthesize(row[col], locale, "A" if row[2] == "林夏" else "B", wav)
        spoken = media.probe(wav, "audio")["duration"]
        # Keep the speech onset aligned while leaving a short tail for reading.
        display_end = min(end, start + max(spoken + 520, 3000))
        cues.append(
            dict(
                key=f"t{index}",
                start=start,
                end=display_end,
                lang="en",
                speaker=row[2],
                source=row[3],
                target=row[col],
            )
        )
        clips.append(wav)
    providers.validate_translation(cues, locale)
    file = work / f"trailer-{locale}.mp4"
    qc = media.compose(base, media.probe(base), cues, clips, None, file, work, quality="high", locale=locale)
    media.ffmpeg("-xerror", *media.input_args(file), "-f", "null", "-")
    assert abs(qc["duration"] - DURATION) < 80 and max(qc["fit_rates"]) < 1.25, qc
    file.replace(FILM / file.name)
    (work / "captions.srt").replace(FILM / f"trailer-{locale}.srt")
    print(locale, qc["duration"], qc["audio_languages"], qc["fit_rates"], flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(dir=FILM) as tmp:
        work = Path(tmp)
        picture = picture_track(work)
        for locale, column in COLS.items():
            render(work, picture, locale, column)
    (FILM / "timeline.json").write_text(
        json.dumps({"starts": STARTS, "duration": DURATION}) + "\n", encoding="utf-8"
    )
