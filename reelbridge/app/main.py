import asyncio
import json
import os
import tempfile
from threading import BoundedSemaphore, Event
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import delivery, infrastructure, lipsync, media, providers, quick_start, sample, workflow as flow
from .auth import actor, database, router as identity
from .accounts import router as accounts
from .account_models import Mailbox
from .project_resources import router as resources
from .ops import router as operations
from .reviews import router as review_notes
from .distribution import router as distribution_routes
from .contracts import (
    ChangeRequest,
    ConfirmStep,
    DubPreview,
    FileTranslation,
    ImportTranslation,
    JobInput,
    LipPreview,
    MARKETS,
    PLATFORMS,
    PreviewSpeech,
    ProjectInput,
    ProjectUpdate,
    Receipt,
    ReviewInput,
    SourceInput,
    Subtitles,
)
from .db import (
    Asset,
    Episode,
    Job,
    Localization,
    Media,
    Project,
    Publication,
    Revision,
    ROOT,
    Take,
    User,
    engine,
    fields,
    log,
    now,
    uid,
)

app = FastAPI(title="幕桥 MUQIAO", version="0.2.0")
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "[::1]", "testserver"]
)
app.include_router(identity)
app.include_router(accounts)
app.include_router(resources)
app.include_router(operations)
app.include_router(review_notes)
api = APIRouter(prefix="/api/v1")


@app.middleware("http")
async def local_requests(request: Request, call_next):
    if request.url.path.startswith("/api/") and request.method not in {"GET", "HEAD"}:
        if request.headers.get("x-reel-request") != "studio":
            return JSONResponse({"detail": "需要工作台请求标记。"}, 403)
        try:
            length = int(request.headers.get("content-length") or 0)
        except ValueError:
            return JSONResponse({"detail": "无效的请求长度。"}, 400)
        if length > media.MAX_BYTES + 1024 * 1024:
            return JSONResponse({"detail": "文件超过 250 MiB。"}, 413)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["X-Frame-Options"] = "DENY"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "private, no-store"
    return response


@app.exception_handler(media.StudioError)
def studio_error(_, exc):
    return JSONResponse({"detail": str(exc)}, 422)


@app.exception_handler(infrastructure.ObjectStoreError)
def storage_error(_, exc):
    return JSONResponse({"detail": str(exc)}, 503)


@app.exception_handler(IntegrityError)
def conflict(_, exc):
    return JSONResponse({"detail": "记录已存在或被另一操作更新，请刷新后重试。"}, 409)


@api.get("/health")
def health():
    return {"name": "ReelBridge Studio", "product": "MUQIAO", "version": app.version, "status": "ok"}


@api.get("/examples/es-MX")
def verified_example(user=Depends(actor)):
    return example_version(1, "es-MX", user)


@api.get("/examples/{number}/{locale}")
def example_version(number: int, locale: str, user=Depends(actor)):
    if number not in (1, 2, 3) or locale not in MARKETS:
        raise HTTPException(404, "示例版本不存在。")
    clip = ROOT / "samples" / "localized" / f"ep{number:02d}-{locale}.mp4"
    if not clip.is_file():
        raise HTTPException(404, "未找到此语种的预制样片，请检查 samples/localized 目录。")
    return FileResponse(clip, media_type="video/mp4")


def mouth_sample(extension, mime):
    path = ROOT / "samples" / "film" / f"ep01-es-MX-mouth.{extension}"
    if not path.is_file():
        raise HTTPException(404, "尚未生成西语首集的二维口型实验样片。")
    return FileResponse(path, media_type=mime)


@api.get("/examples/lipsync-demo", deprecated=True)
def lipsync_demo(user=Depends(actor)):
    return mouth_sample("mp4", "video/mp4")


@api.get("/examples/lipsync-cues", deprecated=True)
def lipsync_cues(user=Depends(actor)):
    return mouth_sample("json", "application/json")


@api.get("/workspace")
def workspace(db=Depends(database), user=Depends(actor)):
    return {**flow.snapshot(db, user), "sample_edition": sample.current_edition()}


@api.post("/samples/current")
def load_sample(db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    project = sample.add_current(db, user)
    if not project:
        raise HTTPException(404, "本机暂时缺少体验样片。")
    if project.archived:
        raise HTTPException(409, "样片已归档，请在项目管理中恢复后继续。")
    db.commit()
    return {"project": project.id}


@api.get("/settings")
def settings(db=Depends(database), user=Depends(actor)):
    rows = db.scalars(select(User).where(User.org == user.org))
    return {
        "members": [fields(u, "id name role") for u in rows],
        "email_verified": db.get(Mailbox, user.id) is not None,
        "database": engine.dialect.name,
        "asr": (providers.ASR_PATH / "model.bin").is_file(),
        "translation": providers.installed_pairs(),
        "japanese_tts": providers.japanese_available(),
        "multilingual": providers.multilingual_ready(),
        "context_mt": providers.context_mt.available(),
        "ollama": os.getenv("REEL_OLLAMA_MODEL") or "",
        "neural": providers.neural_locales(),
        "cast": providers.cast_locales(),
        "platforms": {p: u for p, (u, _) in PLATFORMS.items()},
    }


@api.post("/projects", status_code=201)
def create_project(body: ProjectInput, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    p = Project(org=user.org, **body.model_dump())
    db.add(p)
    db.flush()
    log(db, user.org, user.name, "创建项目", p.id, p.name)
    db.commit()
    return {"id": p.id}


@api.put("/projects/{pid}")
def edit_project(pid: str, body: ProjectUpdate, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    p = flow.own(db, Project, pid, user)
    flow.writable(p)
    if body.previous is not None:
        db.refresh(p, with_for_update=True)
        flow.writable(p)
        if any(getattr(p, k) != v for k, v in body.previous.model_dump().items()):
            raise HTTPException(409, "项目资料已在别处更新，尚未覆盖你的输入。请核对最新资料再保存。")
    episodes = db.scalars(select(Episode).where(Episode.project == p.id)).all()
    if episodes and set(p.locales) - set(body.locales):
        raise HTTPException(409, "已有剧集的项目需要保留原目标市场，可继续增加市场。")
    for ep in episodes:
        for loc in set(body.locales) - set(p.locales):
            db.add(Localization(org=p.org, episode=ep.id, locale=loc))
    for k, v in body.model_dump(exclude={"previous"}).items():
        setattr(p, k, v)
    log(db, user.org, user.name, "更新项目", p.id, p.name)
    db.commit()
    return {"id": pid}


@api.post("/projects/{pid}/archive")
def archive(pid: str, archived: bool, db=Depends(database), user=Depends(actor)):
    flow.role(user)
    p = flow.own(db, Project, pid, user)
    p.archived = archived
    log(db, user.org, user.name, "归档项目" if archived else "恢复项目", pid)
    db.commit()
    return {"id": pid}


@api.post("/projects/{pid}/episodes", status_code=202)
def upload(
    pid: str,
    file: UploadFile = File(...),
    rights: bool = Form(...),
    title: str = Form("", max_length=160),
    db=Depends(database),
    user=Depends(actor),
):
    flow.role(user, "Editor")
    p = flow.own(db, Project, pid, user)
    ep, job, _ = import_episode(db, user, p, file, title, rights)
    db.commit()
    return {"episode": ep.id, "job": job.id}


def import_episode(db, user, p, file, title, rights, *, key=None, start=None):
    """Stage the file, episode, language tracks and inspection in the same transaction."""
    pid = p.id
    flow.writable(p)
    suffix = Path(file.filename or "").suffix.lower()
    if not rights or suffix not in media.VIDEO_TYPES:
        raise media.StudioError("请确认素材授权，并选择 MP4、MOV、MKV 或 WebM 文件。")
    a = media.store_stream(
        db, p.org, pid, file.file, file.filename, "original", media.VIDEO_TYPES[suffix]
    )
    if start and start.get("subtitles"):
        quick_start.check_duration(a, start["subtitles"])
    number = (db.scalar(select(func.max(Episode.number)).where(Episode.project == pid)) or 0) + 1
    ep = Episode(org=p.org, project=pid, title=title.strip() or Path(a.name).stem[:160],
                 original=a.id, number=number)
    db.add(ep)
    db.flush()
    tracks = {locale: Localization(org=p.org, episode=ep.id, locale=locale) for locale in p.locales}
    db.add_all(tracks.values())
    db.flush()
    log(db, user.org, user.name, "上传并确认素材授权", ep.id, a.name)
    spec = {"original": a.id}
    if start:
        spec.update(start=start, target_track=tracks[start["target"]].id)
    j = flow.submit(db, ep, None, "inspect", key or uid(), spec, user)
    return ep, j, tracks


@api.post("/start", status_code=202)
def start_video(
    file: UploadFile = File(...),
    rights: bool = Form(...),
    name: str = Form(..., max_length=140),
    target: str = Form(..., max_length=12),
    transcribe: bool = Form(True),
    subtitles: str = Form("", max_length=750000),
    key: str = Form(..., min_length=8, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$"),
    db=Depends(database),
    user=Depends(actor),
):
    """One video, one new project. Retries can re-open the same import."""
    flow.role(user, "Editor")
    if not name.strip() or target not in MARKETS or not rights:
        raise media.StudioError("请填写项目名称，选择目标语言并确认素材授权。")
    dedupe = "start:" + key
    start = {"user": user.id, "name": name.strip(), "target": target, "transcribe": transcribe,
             "file": (file.filename or "")[:255], "size": file.size}
    if subtitles:
        if transcribe:
            raise media.StudioError("请选择自动识别或随片导入字幕，不能同时使用。")
        start["subtitles"] = quick_start.parse_subtitles(subtitles, target)
    previous = db.scalar(select(Job).where(Job.org == user.org, Job.dedupe == dedupe))
    if previous:
        if previous.kind != "inspect" or previous.payload.get("start") != start:
            raise HTTPException(409, "导入请求已使用，请重新选择视频。")
        ep = flow.own(db, Episode, previous.episode, user)
        return {"project": ep.project, "episode": ep.id, "job": previous.id,
                "loc": previous.payload["target_track"]}
    p = Project(org=user.org, name=name.strip(), locales=[target])
    db.add(p)
    db.flush()
    log(db, user.org, user.name, "创建项目", p.id, p.name)
    ep, job, tracks = import_episode(db, user, p, file, "", rights, key=dedupe, start=start)
    db.commit()
    return {"project": p.id, "episode": ep.id, "job": job.id, "loc": tracks[target].id}


@api.put("/episodes/{eid}/source")
def source(eid: str, body: SourceInput, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    ep = flow.own(db, Episode, eid, user)
    flow.writable(db.get(Project, ep.project))
    if ep.state != "ready":
        raise HTTPException(409, "请先完成媒体检测。")
    ep.source = body.source
    log(db, ep.org, user.name, "确认剧集源语言", ep.id, body.source)
    db.commit()
    return {"id": eid}


@api.get("/assets/{aid}")
def asset(aid: str, download: bool = False, db=Depends(database), user=Depends(actor)):
    a = flow.own(db, Asset, aid, user)
    return FileResponse(
        media.asset_path(a),
        media_type=a.mime,
        filename=a.name,
        content_disposition_type="attachment" if download else "inline",
    )


@api.get("/localizations/{lid}")
def localization(lid: str, revision: str | None = None, db=Depends(database), user=Depends(actor)):
    return flow.studio(db, flow.own(db, Localization, lid, user), revision, user)


@api.post("/localizations/{lid}/revisions", status_code=201)
def revision(lid: str, body: Subtitles, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    loc = flow.own(db, Localization, lid, user)
    ep = db.get(Episode, loc.episode)
    flow.writable(db.get(Project, ep.project))
    rev = flow.new_revision(
        db, loc, ep, [c.model_dump() for c in body.segments], body.base, user.name, "人工编辑"
    )
    db.commit()
    return {"id": rev.id, "number": rev.number}


_file_translator = BoundedSemaphore(1)
_preview_voice = BoundedSemaphore(1)


@api.post("/subtitles/audition")
def audition(body: PreviewSpeech, db=Depends(database), user=Depends(actor)):
    """Transient listening aid. It never becomes a take and cannot be used to render."""
    from .ops_models import OpsSwitch

    flow.role(user, "Editor", "Reviewer")
    switch = db.get(OpsSwitch, "provider:tts")
    if switch is not None and not switch.enabled:
        raise HTTPException(409, "运营方已暂停配音服务。")
    providers.validate_translation([{"target": body.text}], body.target)
    if not _preview_voice.acquire(blocking=False):
        raise HTTPException(429, "正在准备其他试听，请稍后重试。")
    try:
        with tempfile.TemporaryDirectory(prefix="muqiao-audio-") as folder:
            wav = Path(folder) / "sample.wav"
            providers.synthesize(body.text, body.target, body.voice, wav)
            return Response(wav.read_bytes(), media_type="audio/wav",
                            headers={"Content-Language": body.target})
    except (OSError, ImportError) as exc:
        raise media.StudioError("试听组件不可用，请检查本机语音模型。") from exc
    finally:
        _preview_voice.release()


async def preview_stop(request: Request):
    """Only disposable previews follow the client connection. Render jobs persist."""
    # FastAPI has parsed the JSON body. The only further event is a disconnect.
    stop = Event()

    async def listen():
        while not stop.is_set():
            if (await request.receive())["type"] == "http.disconnect":
                stop.set()

    listener = asyncio.create_task(listen())
    try:
        yield stop
    finally:
        stop.set()
        listener.cancel()
        await asyncio.gather(listener, return_exceptions=True)


@api.post("/localizations/{lid}/dub-preview")
def preview_track(lid: str, body: DubPreview, db=Depends(database), user=Depends(actor),
                  stop=Depends(preview_stop)):
    """Listen to the current editor contents, including unsaved changes. Never publish a take."""
    from .ops_models import OpsSwitch

    flow.role(user, "Editor", "Reviewer")
    loc = flow.own(db, Localization, lid, user)
    ep = flow.own(db, Episode, loc.episode, user)
    project = flow.own(db, Project, ep.project, user)
    flow.writable(project)
    if ep.state != "ready" or not ep.source:
        raise HTTPException(409, "请先完成媒体检测并确认源语言。")
    for kind in ("tts", "render"):
        switch = db.get(OpsSwitch, "provider:" + kind)
        if switch is not None and not switch.enabled:
            raise HTTPException(409, "配音或合成服务已暂停，暂时无法整集试配。")
    original = flow.own(db, Asset, ep.original, user)
    if body.lip_sync:
        check = lipsync.status()
        if not check["available"]:
            raise media.StudioError(check["reason"])
    cues = [c.model_dump() for c in body.segments]
    if sum(len(c["target"]) for c in cues) > 5000:
        raise media.StudioError("整集试配最多 5,000 个字符，长稿请逐句试听。")
    media.validate_cues(cues, original.meta["duration"])
    providers.validate_translation(cues, loc.locale)
    if not _preview_voice.acquire(blocking=False):
        raise HTTPException(429, "正在准备其他试听，请稍后重试。")
    try:
        with tempfile.TemporaryDirectory(prefix="muqiao-audition-") as folder:
            work = Path(folder)
            clips = []
            for index, cue in enumerate(cues):
                if stop.is_set():
                    raise media.StudioError("已停止试配。")
                path = work / f"line-{index}.wav"
                providers.synthesize(cue["target"], loc.locale, project.voices.get(cue["speaker"], "A"), path)
                clips.append(path)
            dest = work / "preview.mp4"
            bed = sample.ambience(db, ep)
            headers = {"Content-Language": loc.locale, "Cache-Control": "private, no-store"}
            ambience = media.asset_path(bed) if bed else None
            if body.lip_sync:
                from .lipsync.preview import draft

                info = draft(work, media.asset_path(original), original.meta, original.digest,
                             clips, cues, ambience, loc.locale, stop)
                headers["X-Lip-Frames"] = str(info["frames"])
            else:
                media.compose(media.asset_path(original), original.meta, cues, clips, ambience,
                              dest, work, "preview", locale=loc.locale, audition=True)
            return Response(dest.read_bytes(), media_type="video/mp4", headers=headers)
    except (OSError, ImportError) as exc:
        raise media.StudioError("试配未完成，请检查本机配音模型和媒体文件。") from exc
    finally:
        _preview_voice.release()


_preview_lip = BoundedSemaphore(1)


@api.post("/localizations/{lid}/lip-preview")
def preview_lips(lid: str, body: LipPreview, db=Depends(database), user=Depends(actor),
                 stop=Depends(preview_stop)):
    from .lipsync.preview import create
    from .ops_models import OpsSwitch

    flow.role(user, "Editor", "Reviewer")
    loc = flow.own(db, Localization, lid, user)
    ep = flow.own(db, Episode, loc.episode, user)
    flow.writable(flow.own(db, Project, ep.project, user))
    rev = flow.expect_base(db, loc, body.base)
    if ep.state != "ready" or rev.review != "approved" or not ep.source or rev.language != ep.source:
        raise HTTPException(409, "请先确认当前版本字幕。")
    cue = next((c for c in rev.segments if c["key"] == body.cue), None)
    take = flow.own(db, Take, body.take, user)
    if (not cue or take.revision != rev.id or take.cue != body.cue or take.return_reason
            or flow.obsolete_japanese_take(take)):
        raise HTTPException(409, "这条录音已退回或与当前对白不匹配，请重新选择。")
    if body.target == "skip":
        raise media.StudioError("画外音保留原画，不生成口型。")
    switch = db.get(OpsSwitch, "provider:render")
    if switch is not None and not switch.enabled:
        raise HTTPException(409, "合成服务已暂停，暂时无法生成口型。")
    check = lipsync.status()
    if not check["available"]:
        raise media.StudioError(check["reason"])
    original = flow.own(db, Asset, ep.original, user)
    recording = flow.own(db, Asset, take.asset, user)
    if not _preview_lip.acquire(blocking=False):
        raise HTTPException(429, "正在处理另一段口型，请稍后重试。")
    try:
        clip, info = create(media.asset_path(original), original.meta, original.digest, cue,
                            media.asset_path(recording), body.target, loc.locale, stop, body.delay_ms)
        return Response(clip, media_type="video/mp4", headers={
            "Content-Language": loc.locale, "X-Clip-Start": str(info["start"]),
            "X-Lip-Crop": json.dumps(info["crop"], separators=(",", ":")),
            "Cache-Control": "private, no-store",
            "X-Lip-Frames": str(info["frames"]),
        })
    finally:
        _preview_lip.release()


@api.post("/subtitles/translate")
def translate_file(body: FileTranslation, db=Depends(database), user=Depends(actor)):
    """Translate a file without creating a dummy episode or retaining its contents."""
    from .ops_models import OpsSwitch

    flow.role(user, "Editor")
    switch = db.get(OpsSwitch, "provider:translate")
    if switch is not None and not switch.enabled:
        raise HTTPException(409, "运营方已暂停翻译服务。")
    project = flow.own(db, Project, body.project, user) if body.project else None
    if project:
        flow.writable(project)
    if body.source == body.target.split("-")[0]:
        raise media.StudioError("请选择与原文不同的目标语言。")
    cues = [{**c.model_dump(), "lang": body.source, "target": ""} for c in body.segments]
    if sum(len(c["source"]) for c in cues) > 25000:
        raise media.StudioError("单次最多翻译 25,000 个字符，请拆分字幕文件。")
    if any(c["start"] >= c["end"] for c in cues):
        raise media.StudioError("字幕结束时间必须晚于开始时间。")
    if not _file_translator.acquire(blocking=False):
        raise HTTPException(429, "正在翻译其他文件，请稍后再试。")
    try:
        translated, provider = providers.translate(
            cues, body.source, body.target, project.context if project else "",
            project.glossary if project else "", body.translation_mode,
        )
        return {"segments": translated, "provider": provider}
    finally:
        _file_translator.release()


@api.get("/revisions/{rid}/export")
def export(rid: str, format: str = "srt", track: str = "target", db=Depends(database), user=Depends(actor)):
    rev = flow.own(db, Revision, rid, user)
    if format not in {"srt", "vtt", "script"}:
        raise media.StudioError("支持 SRT、VTT 或录音台本。")
    if track not in {"source", "target"}:
        raise media.StudioError("请选择原文或译文。")
    locale = db.get(Localization, rev.loc).locale
    if track == "target":
        providers.validate_translation(rev.segments, locale)
    label = locale if track == "target" else "source"
    if format == "script":
        data = delivery.script(rev.segments, track)
    else:
        data = media.captions(rev.segments, format, track)
    ext = "txt" if format == "script" else format
    return PlainTextResponse(data, media_type="text/vtt" if format == "vtt" else "text/plain",
                             headers={"Content-Disposition": f'attachment; filename="subtitles-{label}-V{rev.number}.{ext}"'})


def decide_input(db, user, model, key, reason=None, *, commit=True):
    flow.role(user, "Reviewer")
    item = flow.own(db, model, key, user)
    values = {"reviewer": user.name, "return_reason": reason}
    if model is Revision:
        ep = db.get(Episode, db.get(Localization, item.loc).episode)
        flow.writable(db.get(Project, ep.project))
        if reason is None and (
            not ep.source or item.language != ep.source or any(not c["target"] for c in item.segments)
        ):
            raise HTTPException(409, "请核对源语言并补齐所有译文，再审核字幕。")
        pending = Revision.review == "draft"
        if reason is None:
            providers.validate_translation(item.segments, db.get(Localization, item.loc).locale)
        values["review"] = "changes" if reason else "approved"
        label, note = "字幕", f"V{item.number}"
    else:
        flow.writable(db.get(Project, db.get(Asset, item.asset).project))
        if reason is None and flow.obsolete_japanese_take(item):
            raise media.StudioError("此录音来自旧版日语引擎。请重新配音，不可继续审核。")
        pending = Take.approved.is_(False) & Take.return_reason.is_(None)
        values["approved"] = reason is None
        label, note = "配音", item.cue
    changed = db.execute(update(model).where(model.id == key, pending).values(**values)).rowcount
    if not changed:
        db.refresh(item)
        approved = item.review == "approved" if model is Revision else item.approved
        if reason is None and approved:
            return {"id": key}
        raise HTTPException(409, "此版本已有审核结论，请修改后提交新版本。")
    log(db, user.org, user.name, ("退回" if reason else "审核通过") + label, key, reason or note)
    if commit:
        db.commit()
    return {"id": key}


@api.post("/revisions/{rid}/approve")
def approve_subs(rid: str, db=Depends(database), user=Depends(actor)):
    return decide_input(db, user, Revision, rid)


@api.post("/revisions/{rid}/request-changes")
def return_subs(rid: str, body: ChangeRequest, db=Depends(database), user=Depends(actor)):
    return decide_input(db, user, Revision, rid, body.comment)


@api.post("/localizations/{lid}/confirm")
def confirm_step(lid: str, body: ConfirmStep, db=Depends(database), user=Depends(actor)):
    """Keep the explicit review, optional new revision and next job in one transaction."""
    flow.role(user, "Reviewer")
    if (body.lip_sync or body.lip_targets or body.lip_delays) and (body.stage != "voices" or not body.start_next):
        raise media.StudioError("请在确认配音并合成成片时设置口型。")
    if body.background and (body.stage != "voices" or not body.start_next):
        raise media.StudioError("请在合成成片时选择背景声音。")
    if body.start_next or body.segments is not None:
        flow.role(user, "Editor")
    loc = flow.own(db, Localization, lid, user)
    ep = flow.own(db, Episode, loc.episode, user)
    flow.writable(db.get(Project, ep.project))
    existing = db.scalar(select(Job).where(Job.org == user.org, Job.dedupe == body.key))
    if existing:
        prior = existing.payload.get("confirmation") or {}
        defaults = {"background": None, "lip_sync": False, "lip_targets": {}, "lip_delays": {}}
        if existing.loc != loc.id or {**defaults, **prior} != body.model_dump():
            raise HTTPException(409, "该提交编号已用于不同任务。")
        return {"job": existing.id, "revision": existing.payload["revision"]}
    rev = flow.expect_base(db, loc, body.base)
    if not ep.source or rev.language != ep.source or ep.state != "ready":
        raise HTTPException(409, "原片或语言有变化，请重新核对字幕。")
    if body.stage == "subtitles":
        if body.takes:
            raise media.StudioError("请在试听后单独确认配音。")
        if body.segments:
            rev = flow.new_revision(
                db, loc, ep, [c.model_dump() for c in body.segments], body.base, user.name, "字幕校对"
            )
        if rev.review != "draft":
            raise HTTPException(409, "字幕已有审核结论，请查看最新版本。")
        decide_input(db, user, Revision, rev.id, commit=False)
        kind = "tts"
    else:
        if body.segments or rev.review != "approved":
            raise HTTPException(409, "请先审核通过本版字幕，再确认配音。")
        if set(body.takes) != {c["key"] for c in rev.segments}:
            raise HTTPException(409, "每句对白都需要一条配音。")
        takes = db.scalars(select(Take).where(
            Take.org == user.org, Take.revision == rev.id, Take.id.in_(body.takes.values())
        )).all()
        if len(takes) != len(body.takes) or any(
            body.takes.get(t.cue) != t.id or t.return_reason or flow.obsolete_japanese_take(t)
            for t in takes
        ):
            raise HTTPException(409, "录音已退回或与当前字幕不匹配，请重新试听。")
        for take in takes:
            if not take.approved:
                decide_input(db, user, Take, take.id, commit=False)
        kind = "render"
    task = None
    if body.start_next:
        running = db.scalar(select(Job.id).where(
            Job.loc == lid, Job.kind == kind, Job.state.in_(("queued", "running"))
        ))
        if running:
            raise HTTPException(409, "本集正在制作，请等待当前任务完成。")
        req = JobInput(kind=kind, key=body.key, base=rev.id, takes=body.takes, background=body.background,
                       lip_sync=body.lip_sync, lip_targets=body.lip_targets, lip_delays=body.lip_delays)
        data = flow.inputs_for_job(db, loc, ep, req, user)
        payload = {**data, "request": req.model_dump(), "confirmation": body.model_dump()}
        task = flow.submit(db, ep, loc, kind, body.key, payload, user)
    db.commit()
    return {"revision": rev.id, "job": task.id if task else None}


@api.post("/localizations/{lid}/jobs", status_code=202)
def job(lid: str, req: JobInput, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    loc = flow.own(db, Localization, lid, user)
    existing = db.scalar(select(Job).where(Job.org == user.org, Job.dedupe == req.key))
    if existing:
        prior = existing.payload.get("request") or {}
        defaults = {"speed": 1.0, "from_revision": None, "translation_mode": "auto",
                    "lip_sync": False, "lip_targets": {}, "lip_delays": {}}
        if existing.loc != lid or {**defaults, **prior} != req.model_dump():
            raise HTTPException(409, "此请求编号已用于另一项任务。")
        return {"id": existing.id, "state": existing.state}
    ep = db.get(Episode, loc.episode)
    data = flow.inputs_for_job(db, loc, ep, req, user)
    item = flow.submit(db, ep, loc, req.kind, req.key, {**data, "request": req.model_dump()}, user)
    db.commit()
    return {"id": item.id, "state": item.state}


def ensure_track(db, user, ep, locale):
    """Add a market and episode tracks in the caller's transaction."""
    if locale not in MARKETS:
        raise media.StudioError("请选择目标市场。")
    p = db.scalar(select(Project).where(Project.id == ep.project).with_for_update())
    flow.writable(p)
    if locale not in p.locales:
        p.locales = [*p.locales, locale]
        for episode in db.scalars(select(Episode).where(Episode.project == p.id)):
            db.add(Localization(org=p.org, episode=episode.id, locale=locale))
        log(db, user.org, user.name, "增加项目语言", p.id, locale)
        db.flush()
    loc = db.scalar(select(Localization).where(
        Localization.episode == ep.id, Localization.locale == locale
    ))
    if not loc:
        raise HTTPException(409, "语言版本未就绪，请刷新项目后重试。")
    return loc


@api.post("/episodes/{eid}/subtitles/{locale}", status_code=201)
def save_file_translation(eid: str, locale: str, body: ImportTranslation,
                          db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    ep = flow.own(db, Episode, eid, user)
    if ep.state != "ready":
        raise HTTPException(409, "请先完成媒体检测。")
    if ep.source and ep.source != body.original_language:
        raise HTTPException(409, "剧集原声语言已更新，请刷新后重试。")
    segments = [{**c.model_dump(), "lang": body.source} for c in body.segments]
    providers.validate_translation(segments, locale)
    loc = ensure_track(db, user, ep, locale)
    if not ep.source:
        ep.source = body.original_language
        log(db, ep.org, user.name, "确认剧集源语言", ep.id, ep.source)
    version = flow.new_revision(
        db, loc, ep, segments, body.base, user.name, f"字幕快译 · {body.source} → {locale}"
    )
    db.commit()
    return {"loc": loc.id, "id": version.id, "number": version.number}


@api.post("/episodes/{eid}/translate/{locale}", status_code=202)
def convert_revision(eid: str, locale: str, req: JobInput, db=Depends(database), user=Depends(actor)):
    """Create a language track if needed and queue the conversion in one transaction."""
    flow.role(user, "Editor")
    if req.kind != "translate" or not req.from_revision:
        raise media.StudioError("请选择已有的字幕版本和目标市场。")
    ep = flow.own(db, Episode, eid, user)
    loc = ensure_track(db, user, ep, locale)
    return {**job(loc.id, req, db, user), "loc": loc.id}


@api.post("/jobs/{jid}/{action}")
def change_job(jid: str, action: str, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    j = flow.own(db, Job, jid, user)
    ep = db.get(Episode, j.episode)
    flow.writable(db.get(Project, ep.project))
    if action == "retry" and j.state == "failed" and j.attempts < 3:
        allowed, new = ["failed"], "queued"
    elif action == "cancel" and j.state in ("queued", "running"):
        allowed, new = ["queued", "running"], "cancelled"
    else:
        raise HTTPException(409, "任务状态已改变或达到三次尝试上限。")
    changed = db.execute(
        update(Job)
        .where(Job.id == jid, Job.state.in_(allowed))
        .values(state=new, error="", attempt_token=None, finished=now() if new == "cancelled" else None)
    ).rowcount
    if not changed:
        raise HTTPException(409, "任务状态已更新，请刷新。")
    if new == "queued":
        db.info["jobs_submitted"] = True
    if j.kind == "inspect":
        ep.state = "inspecting" if new == "queued" else "failed"
    log(db, user.org, user.name, "重试任务" if action == "retry" else "取消任务", jid)
    db.commit()
    return {"id": jid}


@api.post("/revisions/{rid}/recordings", status_code=201)
def recording(
    rid: str,
    file: UploadFile = File(...),
    cue: str = Form(""),
    rights: bool = Form(...),
    background: bool = Form(False),
    db=Depends(database),
    user=Depends(actor),
):
    flow.role(user, "Editor")
    rev = flow.own(db, Revision, rid, user)
    ep = db.get(Episode, db.get(Localization, rev.loc).episode)
    flow.writable(db.get(Project, ep.project))
    suffix = Path(file.filename or "").suffix.lower()
    if not rights or suffix not in media.AUDIO_TYPES:
        raise media.StudioError("请确认录音授权，并选择 WAV、MP3、M4A 或 OGG。")
    segment = next((c for c in rev.segments if c["key"] == cue), None)
    if not background and (rev.review != "approved" or rev.language != ep.source or not segment):
        raise HTTPException(409, "请先审核字幕，再选择对应片段。")
    a = media.store_stream(
        db,
        user.org,
        ep.project,
        file.file,
        file.filename,
        "background" if background else "human",
        media.AUDIO_TYPES[suffix],
    )
    a.meta = media.probe(media.asset_path(a), "audio")
    if not background:
        if a.meta["duration"] > 2 * (segment["end"] - segment["start"]):
            raise media.StudioError("录音超过本段时长的两倍，请缩短录音或重新调整字幕时间。")
        db.add(Take(org=user.org, revision=rid, cue=cue, asset=a.id, mode="human", voice="授权录音"))
    log(db, user.org, user.name, "导入已授权音轨", a.id, a.name)
    db.commit()
    return {"id": a.id}


@api.post("/takes/{tid}/approve")
def take_approval(tid: str, db=Depends(database), user=Depends(actor)):
    return decide_input(db, user, Take, tid)


@api.post("/takes/{tid}/request-changes")
def return_take(tid: str, body: ChangeRequest, db=Depends(database), user=Depends(actor)):
    return decide_input(db, user, Take, tid, body.comment)


@api.get("/media/{mid}/package")
def package(mid: str, db=Depends(database), user=Depends(actor)):
    return delivery.export_package(db, user, mid)


@api.post("/media/{mid}/review")
def review(mid: str, body: ReviewInput, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Reviewer")
    m = flow.own(db, Media, mid, user)
    flow.writable(db.get(Project, db.get(Asset, m.asset).project))
    if body.decision != "approved" and not body.comment:
        raise media.StudioError("请填写返工或拒绝的原因。")
    changed = db.execute(
        update(Media)
        .where(Media.id == mid, Media.review == "pending")
        .values(review=body.decision, comment=body.comment)
    ).rowcount
    if not changed:
        raise HTTPException(409, "此版本已有审核结论，请为改动生成新版本。")
    log(db, user.org, user.name, "审核成片 " + body.decision, mid, body.comment)
    db.commit()
    return {"id": mid}


@api.put("/publications/{pid}")
def receipt(pid: str, body: Receipt, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Publisher")
    item = flow.own(db, Publication, pid, user)
    master = db.get(Media, item.media)
    project = db.get(Project, db.get(Asset, master.asset).project)
    flow.writable(project)
    if item.status == "published":
        raise HTTPException(409, "发布回执已登记。")
    if body.url or body.status == "published":
        parsed = urlsplit(body.url)
        hosts = PLATFORMS[item.platform][1]
        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or parsed.username
            or not any(parsed.hostname == host or parsed.hostname.endswith("." + host) for host in hosts)
            or parsed.path in ("", "/")
        ):
            raise media.StudioError("请填写对应平台作品的完整 HTTPS 链接。")
    active_project = select(Project.id).where(Project.id == project.id, Project.archived.is_(False)).exists()
    changed = db.execute(update(Publication).where(
        Publication.id == pid, Publication.status != "published", active_project,
    ).values(status=body.status, url=body.url)).rowcount
    if not changed:
        db.refresh(project)
        flow.writable(project)
        raise HTTPException(409, "发布回执已登记。")
    log(db, user.org, user.name, "登记人工发布状态", item.id, body.status)
    db.commit()
    return {"id": pid}


app.include_router(distribution_routes)
app.include_router(api)
if (ROOT / "dist/index.html").is_file():
    # The old footer linked straight to the TXT. Browser bookmarks should
    # open the readable notice. Preserve file downloads and API consumers.
    @app.get("/voice-credits.txt", include_in_schema=False)
    def legacy_mei_notice(request: Request, download: bool = False):
        headers = {"Vary": "Sec-Fetch-Dest", "Cache-Control": "no-cache"}
        if not download and request.headers.get("sec-fetch-dest") == "document":
            return RedirectResponse("/voice-credits.html", status_code=302, headers=headers)
        return FileResponse(
            ROOT / "dist/voice-credits.txt",
            media_type="text/plain",
            filename="voice-credits.txt" if download else None,
            headers=headers,
        )

    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="studio")
