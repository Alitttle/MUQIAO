"""Build original, ninety-second animatics from the project still and dialogue."""

import hashlib
import json
import sys
import tempfile
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.db import ROOT
from app.media import ffmpeg, poster, probe

SAMPLES = ROOT / "samples"


def info(path, meta=None):
    return {
        "file": path.name,
        "size": path.stat().st_size,
        "hash": hashlib.file_digest(path.open("rb"), "sha256").hexdigest(),
        "meta": meta or {},
    }


if __name__ == "__main__":
    story = json.loads((SAMPLES / "script-legacy.json").read_text("utf-8"))
    manifest = []
    with tempfile.TemporaryDirectory() as td:
        work = Path(td)
        for i, chapter in enumerate(story, 1):
            raw = bytearray(90000 * 24 * 2)
            for start, end, speaker, source, *_ in chapter["lines"]:
                (work / "line.txt").write_text(source, encoding="utf-8")
                voice = "slt" if speaker == "林夏" else "rms"
                speech = ffmpeg(
                    "-f",
                    "lavfi",
                    "-i",
                    f"flite=textfile=line.txt:voice={voice}",
                    "-ar",
                    "24000",
                    "-ac",
                    "1",
                    "-f",
                    "s16le",
                    "pipe:1",
                    cwd=work,
                )
                offset = start * 48
                raw[offset : offset + len(speech)] = speech
            with wave.open(str(work / "dialogue.wav"), "wb") as f:
                f.setparams((1, 2, 24000, 0, "NONE", "not compressed"))
                f.writeframes(raw)
            video = SAMPLES / f"ep{i}.mp4"
            crop_x = [0.46, 0.66, 0.78][i - 1]
            vf = f"crop=ih*9/16:ih:(iw-ow)*{crop_x}:0,scale=540:960,zoompan=z='1+0.00005*on':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1620:s=360x640:fps=18"
            ffmpeg(
                "-i",
                SAMPLES / "station.png",
                "-i",
                work / "dialogue.wav",
                "-vf",
                vf,
                "-t",
                "90",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "25",
                "-threads",
                "2",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-movflags",
                "+faststart",
                video,
            )
            thumb = SAMPLES / f"ep{i}.jpg"
            poster(video, thumb)
            manifest.append({"video": info(video, probe(video)), "poster": info(thumb)})
    (SAMPLES / "manifest.json").write_text(json.dumps(manifest, indent=2), "utf-8")
    print("Built 3 original animatics with dialogue.")
