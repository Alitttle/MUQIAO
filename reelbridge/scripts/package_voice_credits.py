"""Publish the same Chinese Mei notice to the offline presentations without a web server."""

import base64
import mimetypes
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = ROOT / "public"
OUTPUT = ROOT.parent / "outputs"


def embedded(name):
    payload = base64.b64encode((FILES / name).read_bytes()).decode("ascii")
    mime = {".mp3": "audio/mpeg", ".webp": "image/webp"}.get(
        Path(name).suffix, mimetypes.guess_type(name)[0]
    )
    if not mime:
        raise ValueError(name)
    return f"data:{mime};base64,{payload}"


def standalone(home):
    page = (FILES / "voice-credits.html").read_text(encoding="utf8")
    css = (FILES / "mei/credits.css").read_text(encoding="utf8")
    js = (FILES / "mei/credits.js").read_text(encoding="utf8")
    page = page.replace('<link rel="stylesheet" href="mei/credits.css" />', f"<style>{css}</style>")
    page = page.replace('href="./"', f'href="{home}"').replace("返回幕桥", "返回演示")
    for name in ("mei/recorder.webp", "mei/line.mp3", "muqiao-icon.png", "muqiao-logo.png"):
        page = page.replace(f'"{name}"', f'"{embedded(name)}"')
    page = page.replace('href="voice-credits.txt"', 'href="' + embedded("voice-credits.txt") + '"')
    page = page.replace('<script src="mei/credits.js"></script>', f"<script>{js}</script>")
    if 'src="mei/' in page or 'href="mei/' in page or "id=\"original\"" not in page:
        raise ValueError("Check offline asset names")
    return page


if __name__ == "__main__":
    for folder, entry in (("幕桥体验升级", "index.html"), ("幕桥重构验收", "打开验收.html")):
        dest = OUTPUT / folder
        if (dest / entry).is_file():
            (dest / "voice-credits.html").write_text(standalone(entry), encoding="utf8", newline="\n")
            print("Updated", folder)
