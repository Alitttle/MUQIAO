"""Check the downloaded archive against the browser's rendered revision, without using the export code."""

import hashlib
import html
import json
import re
import sys
from pathlib import Path
from zipfile import ZipFile


def read_time(value):
    h, m, s, ms = map(int, re.split("[:,.]", value))
    return ((h * 60 + m) * 60 + s) * 1000 + ms


def entries(data, vtt=False):
    text = data.decode("utf-8")
    if vtt:
        assert text.startswith("WEBVTT\n\n")
        text = text[8:]
    result = []
    for i, block in enumerate(text.strip().split("\n\n"), 1):
        number, times, content = block.split("\n", 2)
        assert int(number) == i
        assert ("," not in times) if vtt else ("." not in times)
        start, end = map(read_time, times.split(" --> "))
        result.append((start, end, html.unescape(content)))
    return result


def check(folder):
    script = json.loads((folder / "approved-script.json").read_text(encoding="utf-8"))
    cues = script["segments"]
    assert len(cues) == 6 and script["number"] == 2
    assert cues[0]["source"] == "El tren sale mañana."
    video = (folder / "converted-ja.mp4").read_bytes()
    with ZipFile(folder / "delivery-ja.zip") as bundle:
        assert bundle.testzip() is None
        names = bundle.namelist()
        assert len(names) == 6
        stem = next(name[:-4] for name in names if name.endswith(".mp4"))
        assert re.fullmatch(r"EP01-ja-JP-V\d+", stem)
        base = stem + "-sub2"
        assert bundle.read(stem + ".mp4") == video
        srt = bundle.read(base + ".srt")
        assert srt == (folder / "project.srt").read_bytes()
        vtt = bundle.read(base + ".vtt")
        dual = bundle.read(base + "-dual.srt")
        play = bundle.read(base + "-script.txt").decode("utf-8")
        readme = bundle.read("README.txt").decode("utf-8")
        assert "配套字幕 V2" in readme and "ja-JP" in readme
        expected = [(c["start"], c["end"], c["target"]) for c in cues]
        assert entries(srt) == entries(vtt, vtt=True) == expected
        assert entries(dual) == [(c["start"], c["end"], c["target"] + "\n" + c["source"]) for c in cues]
        lines = play.split("\n\n")
        assert len(lines) == len(cues)
        for c, line in zip(cues, lines):
            header, words = line.split("\n", 1)
            times, speaker = header.split("  ", 1)
            assert c["target"] == words and c["speaker"] == speaker
            assert list(map(read_time, times.split(" – "))) == [c["start"], c["end"]]
    report = dict(
        files=names, version=script["number"], lines=len(cues), sha256=hashlib.sha256(video).hexdigest()
    )
    (folder / "package-check.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("Verified MP4, SRT, VTT, bilingual captions, speaker script and README against Japanese V2.")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
