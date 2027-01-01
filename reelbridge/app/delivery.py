"""Export exactly the subtitle revision bound to an approved cut. No staging copy of the video."""

from pathlib import Path
from typing import Iterator
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

from fastapi import HTTPException
from fastapi.responses import StreamingResponse

from . import media, providers, workflow
from .contracts import MARKETS
from .db import Asset, Episode, Localization, Media, Project, Revision


def script(cues, track="target"):
    return "\n\n".join(
        f"{media.stamp(c['start'])} – {media.stamp(c['end'])}  {c['speaker']}\n{c[track]}"
        for c in cues
    )


class _Output:
    """Non-seekable destination. ZipFile uses data descriptors for streamed members."""

    def __init__(self):
        self.data = bytearray()

    def write(self, buf):
        self.data.extend(buf)
        return len(buf)

    def flush(self):
        pass

    def drain(self):
        chunk = bytes(self.data)
        self.data.clear()
        return chunk


def archive(video: Path, name: str, documents: dict[str, str]) -> Iterator[bytes]:
    out = _Output()
    with ZipFile(out, "w", allowZip64=True) as bundle:
        # Skip re-compressing the master. Limit buffering even on slow downloads.
        info = ZipInfo.from_file(video, arcname=name + ".mp4", strict_timestamps=False)
        info.compress_type = ZIP_STORED
        with video.open("rb") as src, bundle.open(info, "w") as dst:
            while data := src.read(512 * 1024):
                dst.write(data)
                yield out.drain()
        for filename, text in documents.items():
            bundle.writestr(filename, text.encode("utf-8"), compress_type=ZIP_DEFLATED)
            yield out.drain()
    yield out.drain()


def export_package(db, user, mid):
    cut = workflow.own(db, Media, mid, user)
    if cut.review != "approved":
        raise HTTPException(409, "这版成片还未通过审核。请先在成片审核中确认交付版本。")
    rev = workflow.own(db, Revision, cut.revision, user)
    loc = workflow.own(db, Localization, cut.loc, user)
    ep = workflow.own(db, Episode, loc.episode, user)
    project = workflow.own(db, Project, ep.project, user)
    asset = workflow.own(db, Asset, cut.asset, user)
    if rev.loc != loc.id or asset.project != ep.project or loc.locale not in MARKETS:
        raise HTTPException(409, "成片与制作记录不匹配，请核对版本。")
    video = media.asset_path(asset)
    providers.validate_translation(rev.segments, loc.locale)
    stem = f"EP{ep.number:02d}-{loc.locale}-V{cut.number}"
    captions = f"{stem}-sub{rev.number}"
    dual = [{**cue, "target": cue["target"].strip() + "\n" + cue["source"].strip()} for cue in rev.segments]
    documents = {
        captions + ".srt": media.captions(rev.segments, "srt"),
        captions + ".vtt": media.captions(rev.segments, "vtt"),
        captions + "-dual.srt": media.captions(dual, "srt"),
        captions + "-script.txt": script(rev.segments),
        "README.txt": (
            f"幕桥 MUQIAO · {project.name}\n"
            f"第 {ep.number} 集　{ep.title}\n"
            f"目标语言　{loc.locale}\n"
            f"已审核成片 V{cut.number}　配套字幕 V{rev.number}　{len(rev.segments)} 段对白\n\n"
            "MP4 为此次审核通过的成片。SRT 和 VTT 为同一稿的目标语言字幕。\n"
            "dual.srt 的上行为译文，下行为原文。script.txt 按时间码和角色排列台词。\n"
        ),
    }
    return StreamingResponse(
        archive(video, stem, documents),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="MUQIAO-{stem}.zip"'},
    )
