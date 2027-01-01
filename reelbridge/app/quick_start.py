"""Bind timed text to a new video without guessing the language of its audio."""

from typing import Literal

from pydantic import ValidationError

from . import media, providers
from .contracts import ImportTranslation, JobInput
from .db import Localization, User, log
from .ops_models import OpsSwitch
from .workflow import inputs_for_job, new_revision, submit


class AttachedSubtitles(ImportTranslation):
    action: Literal["translate", "import"]


def parse_subtitles(raw, target):
    try:
        upload = AttachedSubtitles.model_validate_json(raw)
    except ValidationError as exc:
        raise media.StudioError("请检查字幕格式、原文和原声语言，每集最多 500 段。") from exc
    if upload.base is not None:
        raise media.StudioError("新项目不能指定已有字幕版本。")
    cues = [{**c.model_dump(), "lang": upload.source} for c in upload.segments]
    if sum(len(c["source"]) for c in cues) > 25000:
        raise media.StudioError("单次最多导入 25,000 个原文字符，请拆分字幕文件。")
    media.validate_cues(cues, 300000)
    if upload.action == "translate":
        if upload.source == target.split("-")[0]:
            raise media.StudioError("字幕和目标语言相同，请直接导入或选择其他目标语言。")
        if any(c["target"] for c in cues):
            raise media.StudioError("原文字幕中含有译文，请选择保存现有译稿，避免覆盖。")
    else:
        providers.validate_translation(cues, target)
    return {**upload.model_dump(exclude={"base", "segments"}), "segments": cues}


def check_duration(asset, subtitles):
    # Validate the pairing before committing files or a new project. Browser
    # metadata is only a convenience and may be unavailable for some containers.
    asset.meta = media.probe(media.asset_path(asset))
    for i, cue in enumerate(subtitles["segments"], 1):
        if cue["end"] > asset.meta["duration"]:
            raise media.StudioError(f"第 {i} 段字幕超出视频时长，请确认文件是否对应同一集。")


def after_inspection(db, job, episode, info, result):
    start = job.payload.get("start")
    if not start or not (start["transcribe"] or start.get("subtitles")):
        return
    owner = db.get(User, start["user"], populate_existing=True)
    track = db.get(Localization, job.payload["target_track"])
    if not (owner and owner.active and owner.org == episode.org and owner.role in {"Owner", "Editor"}
            and track and track.episode == episode.id and track.org == episode.org
            and track.locale == start["target"]):
        result["notice"] = "提交人的编辑权限已变更，请联系项目所有者。"
        return
    if start["transcribe"]:
        paused = db.get(OpsSwitch, "provider:asr")
        if not info.get("audio_tracks"):
            result["notice"] = "视频没有音轨，请导入字幕或手动添加对白。"
        elif paused and not paused.enabled:
            result["notice"] = "转录服务已暂停，可导入字幕或稍后手动转录。"
        else:
            queued = submit(db, episode, track, "asr", "asr:" + job.id, {"original": episode.original}, owner)
            result["transcription"] = queued.id
        return

    text = start["subtitles"]
    # Do not replace the subtitle language with the original soundtrack language.
    episode.source = text["original_language"]
    episode.transcript = [{**c, "target": ""} for c in text["segments"]]
    episode.detection = {"subtitle_language": text["source"]}
    log(db, episode.org, owner.name, "确认剧集源语言", episode.id, episode.source)
    log(db, episode.org, owner.name, "随视频导入字幕", episode.id, f'{text["source"]} · {len(episode.transcript)} 段')
    result["subtitles"] = len(episode.transcript)
    origin = f'随片字幕 · {text["source"]} → {track.locale}'
    if text["action"] == "import":
        rev = new_revision(db, track, episode, text["segments"], None, owner.name, origin)
        result["revision"] = rev.id
        return

    paused = db.get(OpsSwitch, "provider:translate")
    if paused and not paused.enabled:
        result["notice"] = "原文已导入。翻译服务已暂停，可先校对或手动填写译文。"
        return
    request = JobInput(kind="translate", key="paired:" + job.id)
    payload = inputs_for_job(db, track, episode, request, owner)
    payload.update(translation_origin=origin, request=request.model_dump())
    result["translation"] = submit(db, episode, track, "translate", request.key, payload, owner).id
