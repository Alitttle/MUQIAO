import hashlib
import html
import json
import os
import shutil
import subprocess
import wave
from fractions import Fraction
from pathlib import Path

from sqlalchemy import event
from sqlalchemy.orm import Session as DbSession

from .db import Asset, DATA, ROOT, uid
from . import infrastructure

MAX_BYTES = 250 * 1024 * 1024
VIDEO_TYPES = {
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mkv": "video/x-matroska",
}
AUDIO_TYPES = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg"}
INPUT_FORMATS = "mov,matroska,webm,wav,mp3,aac,ogg,flac"


class StudioError(ValueError):
    """An actionable message that may be displayed to the operator."""


def tool(name):
    local = ROOT / ".tools" / (name + (".exe" if os.name == "nt" else ""))
    path = os.environ.get("REEL_" + name.upper()) or (
        str(local) if local.is_file() else shutil.which(name)
    )
    if not path:
        raise StudioError(f"找不到 {name}，请安装后加入 PATH。")
    return path


def execute(args, cwd=None, timeout=180):
    try:
        result = subprocess.run(
            [str(x) for x in args],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            cwd=cwd,
            timeout=timeout,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired as exc:
        raise StudioError("媒体处理超时，请检查素材编码、分辨率和时长。") from exc
    if result.returncode:
        raise StudioError(
            "媒体读取或编码失败，请使用可解码的 MP4 视频或 WAV/MP3 音频，并确认 FFmpeg 含 libass 和 libx264。"
        )
    return result.stdout


def ffmpeg(*args, cwd=None, timeout=240):
    return execute(
        [tool("ffmpeg"), "-nostdin", "-hide_banner", "-loglevel", "error", "-y", *args], cwd, timeout
    )


def input_args(path):
    return [
        "-protocol_whitelist",
        "file,pipe",
        "-format_whitelist",
        INPUT_FORMATS,
        "-threads",
        "2",
        "-i",
        str(path),
    ]


def probe(path, kind="video"):
    info = json.loads(
        execute(
            [
                tool("ffprobe"),
                "-v",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-format_whitelist",
                INPUT_FORMATS,
                "-show_streams",
                "-show_format",
                "-of",
                "json",
                path,
            ],
            timeout=25,
        )
    )
    streams = info.get("streams", [])
    videos = [
        s
        for s in streams
        if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")
    ]
    audios = [s for s in streams if s["codec_type"] == "audio"]
    length = round(float(info["format"].get("duration") or 0) * 1000)
    if not 0 < length <= 300_000:
        raise StudioError("素材时长须大于零且不超过 5 分钟。")
    if kind == "video" and not videos or kind == "audio" and not audios:
        raise StudioError("素材中没有对应的视频轨或音频轨。")
    v = videos[0] if videos else {}
    if (
        max(v.get("width", 0), v.get("height", 0)) > 4096
        or v.get("width", 0) * v.get("height", 0) > 9_000_000
    ):
        raise StudioError("本地验证上限为 4K，请缩小源视频后重试。")
    try:
        fps = round(float(Fraction(v.get("avg_frame_rate", "0"))), 3)
    except (ValueError, ZeroDivisionError):
        fps = 0
    rotation = next((d["rotation"] for d in v.get("side_data_list", []) if "rotation" in d), 0)
    return {
        **({"rotation": int(rotation)} if rotation else {}),
        "duration": length,
        "width": v.get("width", 0),
        "height": v.get("height", 0),
        "fps": fps,
        "video_codec": v.get("codec_name"),
        "audio_codecs": [s["codec_name"] for s in audios],
        "audio_languages": [s.get("tags", {}).get("language", "und") for s in audios],
        "audio_tracks": len(audios),
        "subtitle_tracks": sum(s["codec_type"] == "subtitle" for s in streams),
    }


def asset_path(a):
    root = ROOT / "samples" if a.key.startswith("sample/") else DATA / "objects"
    path = (root / a.key.split("/")[-1]).resolve()
    if path.parent != root.resolve():
        raise StudioError("素材路径不属于当前存储目录。")
    if not path.is_file() and not a.key.startswith("sample/"):
        try:
            infrastructure.restore(a, path)
        except (OSError, ValueError) as exc:
            raise StudioError("对象文件恢复失败，请检查存储连接和文件校验值。") from exc
    if not path.is_file():
        raise StudioError("素材文件缺失，请检查本地数据目录。")
    return path


@event.listens_for(DbSession, "after_rollback")
def discard_staged_files(session):
    for path in session.info.pop("new_files", []):
        path.unlink(missing_ok=True)
    for key in session.info.pop("new_objects", []):
        infrastructure.discard_copy(key)
    session.info.pop("jobs_submitted", None)


@event.listens_for(DbSession, "after_commit")
def forget_staged_files(session):
    session.info.pop("new_files", None)
    session.info.pop("new_objects", None)


def store_stream(db, org, project, stream, filename, kind, mime, meta=None):
    folder = DATA / "objects"
    folder.mkdir(exist_ok=True)
    name = Path(filename.replace("\\", "/")).name[:170] or "media"
    out = folder / (uid() + Path(name).suffix.lower())
    digest = hashlib.sha256()
    size = 0
    try:
        with out.open("xb") as f:
            while chunk := stream.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise StudioError("单个文件最大 250 MiB。")
                digest.update(chunk)
                f.write(chunk)
        if not size:
            raise StudioError("文件内容为空。")
        db.info.setdefault("new_files", []).append(out)
        asset = Asset(
            org=org,
            project=project,
            name=name,
            kind=kind,
            mime=mime,
            key=out.name,
            size=size,
            digest=digest.hexdigest(),
            meta=meta or {},
        )
        db.add(asset)
        db.flush()
        key = infrastructure.back_up(asset, out)
        if key:
            db.info.setdefault("new_objects", []).append(key)
        return asset
    except Exception:
        out.unlink(missing_ok=True)
        raise


def store_file(db, org, project, path, name, kind, mime, meta=None):
    with path.open("rb") as f:
        return store_stream(db, org, project, f, name, kind, mime, meta)


def stamp(ms, sep=","):
    sec, milli = divmod(ms, 1000)
    return f"{sec // 3600:02}:{sec // 60 % 60:02}:{sec % 60:02}{sep}{milli:03}"


def captions(cues, fmt, track="target"):
    chunks = []
    for index, cue in enumerate(cues, 1):
        sep = "." if fmt == "vtt" else ","
        line = html.escape("\n".join(part.strip() for part in cue[track].splitlines() if part.strip()), quote=False)
        if not line.strip():
            raise StudioError(f"第 {index} 段字幕为空，请补齐后再导出。")
        chunks.append(f"{index}\n{stamp(cue['start'], sep)} --> {stamp(cue['end'], sep)}\n{line}\n")
    return ("WEBVTT\n\n" if fmt == "vtt" else "") + "\n".join(chunks)


def validate_cues(cues, duration):
    seen = set()
    last = 0
    for c in cues:
        if c["key"] in seen or not last <= c["start"] < c["end"] <= duration:
            raise StudioError("片段编号须唯一，时间须按顺序排列、互不重叠且在剧集时长内。")
        last = c["end"]
        seen.add(c["key"])


def poster(path, dest):
    ffmpeg(
        *input_args(path),
        "-map",
        "0:v:0",
        "-frames:v",
        "1",
        "-vf",
        "scale='min(640,iw)':-2",
        "-q:v",
        "4",
        dest,
    )


def compose(source, metadata, cues, clips, background, output, work, quality="standard", *,
            locale, audition=False, lip_sync=False, lip_targets=None, lip_delays=None,
            source_digest=None, offset=0, progress=None):
    """Fit dialogue to the timeline. Temporary auditions have a distinct, bounded rendition."""
    rate = 24000
    audio = bytearray(round(metadata["duration"] * rate / 1000) * 2)
    fitted = []
    for index, (cue, clip) in enumerate(zip(cues, clips, strict=True), 1):
        length = probe(clip, "audio")["duration"]
        slot = cue["end"] - cue["start"]
        speed = max(1.0, length / slot)
        if speed > 2.0:
            raise StudioError(
                f"第 {index} 段（{cue['speaker'] or '未指定角色'}）的配音超过片段时长两倍，请缩短台词或调整时间轴。"
            )
        pcm = ffmpeg(
            *input_args(clip),
            "-vn",
            "-af",
            f"atempo={speed:.6f}",
            "-ac",
            "1",
            "-ar",
            str(rate),
            "-f",
            "s16le",
            "pipe:1",
        )
        start = round(cue["start"] * rate / 1000) * 2
        limit = min(len(audio), round(cue["end"] * rate / 1000) * 2) - start
        audio[start : start + min(limit, len(pcm))] = pcm[:limit]
        fitted.append(round(speed, 3))
    with wave.open(str(work / "dialogue.wav"), "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes(audio)
    (work / "captions.srt").write_text(captions(cues, "srt"), encoding="utf-8")
    sync_qc = None
    if lip_sync:
        from .lipsync import synchronize

        synced = work / "lips.mp4"
        absolute = [{**c, "start": c["start"] + offset, "end": c["end"] + offset} for c in cues]
        sync_qc = synchronize(
            source, metadata, absolute, work / "dialogue.wav", synced,
            targets=lip_targets, delays=lip_delays, digest=source_digest, offset=offset,
            preview=audition, progress=progress,
        )
        if sync_qc["frames"]:
            source = synced
        elif audition:
            if len(cues) > 1:
                raise StudioError("没有找到清晰的说话人。可先试听配音，确认字幕后再逐句选人。")
            raise StudioError("这句没有找到清晰的说话人。请指定人物位置或换一句试试，画外音可选跳过。")
    args = [*input_args(source), "-i", "dialogue.wav"]
    if background:
        args += [
            *input_args(background),
            "-filter_complex",
            "[2:a:0]volume=0.22[bed];[1:a][bed]amix=inputs=2:duration=first:normalize=0[m]",
            "-map",
            "0:v:0",
            "-map",
            "[m]",
        ]
    else:
        args += ["-map", "0:v:0", "-map", "1:a:0"]
    language = {"ja-JP": "jpn", "en-US": "eng", "pt-BR": "por", "es-MX": "spa"}[locale]
    if os.name == "nt":
        font = "Yu Gothic" if locale == "ja-JP" else "Microsoft YaHei"
    else:
        font = "Noto Sans CJK JP" if locale == "ja-JP" else "Noto Sans"
    # SRT is rendered in libass's virtual coordinates. Reserve the lower part
    # of the frame for the player controls and the phone's gesture area.
    portrait = (metadata["height"] > metadata["width"]) != (abs(metadata.get("rotation", 0)) % 180 == 90)
    style = (f"FontName={font},FontSize={15 if portrait else 16},Bold=-1,"
             f"Outline=1.2,Shadow=0.5,MarginV={52 if portrait else 46},MarginL=12,MarginR=12")
    vf = f"scale=trunc(iw/2)*2:trunc(ih/2)*2,subtitles=captions.srt:force_style='{style}'"
    closeup = audition and lip_sync and len(cues) == 1 and metadata["duration"] <= 6000
    if audition:
        limit = 1080 if closeup else 720
        (work / "preview.srt").write_text(
            "1\n00:00:00,000 --> 00:05:00,000\nMUQIAO   /   PREVIEW\n", encoding="utf-8"
        )
        vf = (
            f"scale='min(iw,{limit})':'min(ih,{limit})':force_original_aspect_ratio=decrease:force_divisible_by=2,"
            f"subtitles=captions.srt:force_style='{style}',"
            "subtitles=preview.srt:force_style='Alignment=7,FontSize=9,MarginV=9,MarginL=9,Outline=1,Shadow=0'"
        )
    ffmpeg(
        *args,
        "-vf",
        vf,
        "-c:v",
        "libx264",
        "-threads",
        "2",
        "-preset",
        "veryfast",
        "-crf",
        "17" if closeup else {"preview": "28", "standard": "22", "high": "18"}[quality],
        *(["-maxrate", "4M" if closeup else "900k", "-bufsize", "8M" if closeup else "1800k"] if audition else []),
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-metadata:s:a:0",
        f"language={language}",
        "-movflags",
        "+faststart",
        output,
        cwd=work,
        timeout=420,
    )
    qc = probe(output)
    if (
        qc["video_codec"] != "h264"
        or "aac" not in qc["audio_codecs"]
        or qc["audio_languages"] != [language]
        or abs(qc["duration"] - metadata["duration"]) > 300
    ):
        raise StudioError("成片音视频轨或时长未通过技术检查。")
    ffmpeg(*input_args(output), "-frames:v", "1", "-f", "null", "-")
    if sync_qc:
        qc["lip_sync"] = sync_qc
    return {**qc, "frame_decoded": True, "fit_rates": fitted}
