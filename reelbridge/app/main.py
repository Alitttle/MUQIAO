import os
import tempfile
from threading import BoundedSemaphore
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import infrastructure, media, providers, workflow as flow
from .auth import actor, database, router as identity
from .accounts import router as accounts
from .account_models import Mailbox
from .project_resources import router as resources
from .ops import router as operations
from .reviews import router as review_notes
from .distribution import router as distribution_routes
from .contracts import (
    ChangeRequest,
    DubPreview,
    FileTranslation,
    ImportTranslation,
    JobInput,
    MARKETS,
    PLATFORMS,
    PreviewSpeech,
    ProjectInput,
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
        raise HTTPException(404, "请先运行 scripts/localize_samples.py 生成示例成片。")
    return FileResponse(clip, media_type="video/mp4")


def mouth_sample(extension, mime):
    path = ROOT / "evidence" / f"ep01-es-MX-mouth.{extension}"
    if not path.is_file():
        raise HTTPException(404, "尚未生成西语首集的二维口型实验样片。")
    return FileResponse(path, media_type=mime)


@api.get("/examples/lipsync-demo")
def lipsync_demo(user=Depends(actor)):
    return mouth_sample("mp4", "video/mp4")


@api.get("/examples/lipsync-cues")
def lipsync_cues(user=Depends(actor)):
    return mouth_sample("json", "application/json")


@api.get("/workspace")
def workspace(db=Depends(database), user=Depends(actor)):
    return flow.snapshot(db, user)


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
def edit_project(pid: str, body: ProjectInput, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    p = flow.own(db, Project, pid, user)
    flow.writable(p)
    episodes = db.scalars(select(Episode).where(Episode.project == p.id)).all()
    if episodes and set(p.locales) - set(body.locales):
        raise HTTPException(409, "已有剧集的项目需要保留原目标市场，可继续增加市场。")
    for ep in episodes:
        for loc in set(body.locales) - set(p.locales):
            db.add(Localization(org=p.org, episode=ep.id, locale=loc))
    for k, v in body.model_dump().items():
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
    flow.writable(p)
    suffix = Path(file.filename or "").suffix.lower()
    if not rights or suffix not in media.VIDEO_TYPES:
        raise media.StudioError("请确认素材授权，并选择 MP4、MOV、MKV 或 WebM 文件。")
    a = media.store_stream(
        db, p.org, pid, file.file, file.filename, "original", media.VIDEO_TYPES[suffix]
    )
    number = (db.scalar(select(func.max(Episode.number)).where(Episode.project == pid)) or 0) + 1
    ep = Episode(
        org=p.org, project=pid, title=title.strip() or Path(a.name).stem, original=a.id, number=number
    )
    db.add(ep)
    db.flush()
    for locale in p.locales:
        db.add(Localization(org=p.org, episode=ep.id, locale=locale))
    log(db, user.org, user.name, "上传并确认素材授权", ep.id, a.name)
    j = flow.submit(db, ep, None, "inspect", uid(), {"original": a.id}, user)
    db.commit()
    return {"episode": ep.id, "job": j.id}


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


@api.post("/localizations/{lid}/dub-preview")
def preview_track(lid: str, body: DubPreview, db=Depends(database), user=Depends(actor)):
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
                path = work / f"line-{index}.wav"
                providers.synthesize(cue["target"], loc.locale, project.voices.get(cue["speaker"], "A"), path)
                clips.append(path)
            dest = work / "preview.mp4"
            media.compose(media.asset_path(original), original.meta, cues, clips, None, dest, work,
                          "preview", locale=loc.locale, audition=True)
            return Response(dest.read_bytes(), media_type="video/mp4",
                            headers={"Content-Language": loc.locale})
    except (OSError, ImportError) as exc:
        raise media.StudioError("试配未完成，请检查本机配音模型和媒体文件。") from exc
    finally:
        _preview_voice.release()


@api.post("/subtitles/translate")
def translate_file(body: FileTranslation, db=Depends(database), user=Depends(actor)):
    """Translate a file without creating a dummy episode or retaining its contents."""
    from .ops_models import OpsSwitch

    flow.role(user, "Editor")
    switch = db.get(OpsSwitch, "provider:translate")
    if switch is not None and not switch.enabled:
        raise HTTPException(409, "运营方已暂停翻译服务。")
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
        translated, provider = providers.translate(cues, body.source, body.target, "", "", body.translation_mode)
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
        data = "\n\n".join(
            f"{media.stamp(c['start'])} – {media.stamp(c['end'])}  {c['speaker']}\n{c[track]}"
            for c in rev.segments
        )
    else:
        data = media.captions(rev.segments, format, track)
    ext = "txt" if format == "script" else format
    return PlainTextResponse(data, media_type="text/vtt" if format == "vtt" else "text/plain",
                             headers={"Content-Disposition": f'attachment; filename="subtitles-{label}-V{rev.number}.{ext}"'})


def decide_input(db, user, model, key, reason=None):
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
    db.commit()
    return {"id": key}


@api.post("/revisions/{rid}/approve")
def approve_subs(rid: str, db=Depends(database), user=Depends(actor)):
    return decide_input(db, user, Revision, rid)


@api.post("/revisions/{rid}/request-changes")
def return_subs(rid: str, body: ChangeRequest, db=Depends(database), user=Depends(actor)):
    return decide_input(db, user, Revision, rid, body.comment)


@api.post("/localizations/{lid}/jobs", status_code=202)
def job(lid: str, req: JobInput, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Editor")
    loc = flow.own(db, Localization, lid, user)
    existing = db.scalar(select(Job).where(Job.org == user.org, Job.dedupe == req.key))
    if existing:
        prior = existing.payload.get("request") or {}
        if existing.loc != lid or {"speed": 1.0, "from_revision": None, "translation_mode": "auto", **prior} != req.model_dump():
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
    if not background and (rev.review != "approved" or cue not in {c["key"] for c in rev.segments}):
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
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="studio")
