from fastapi import HTTPException
from sqlalchemy import func, select

from . import context_mt, lipsync
from .contracts import Cue, MARKETS
from .db import (
    Asset,
    Audit,
    Episode,
    Job,
    Localization,
    Media,
    Org,
    Project,
    Publication,
    ChannelAccount,
    Revision,
    Take,
    fields,
    log,
)
from .media import StudioError, validate_cues
from .ops_models import OpsSwitch


def own(db, model, key, user):
    row = db.get(model, key) if key else None
    if row is None or row.org != user.org:
        raise HTTPException(404, "资源不存在。")
    return row


def role(user, *allowed):
    if user.role != "Owner" and user.role not in allowed:
        raise HTTPException(403, "当前成员角色没有此操作权限。")


def writable(project):
    if project.archived:
        raise HTTPException(409, "项目已归档，请先恢复项目。")


def latest(db, loc):
    return db.scalar(
        select(Revision).where(Revision.loc == loc.id).order_by(Revision.number.desc()).limit(1)
    )


def expect_base(db, loc, key):
    r = latest(db, loc)
    if (r.id if r else None) != key:
        raise HTTPException(409, "字幕已产生新版本，请先查看最新版本，再提交改动。")
    return r


def new_revision(db, loc, episode, cues, base, actor, origin):
    previous = expect_base(db, loc, base)
    if not episode.source or episode.state != "ready":
        raise StudioError("请完成媒体检测并确认本集源语言。")
    data = [Cue.model_validate(c).model_dump() for c in cues]
    if not 1 <= len(data) <= 500:
        raise StudioError("字幕版本应包含 1–500 个片段。")
    validate_cues(data, db.get(Asset, episode.original).meta["duration"])
    rev = Revision(
        org=loc.org,
        loc=loc.id,
        number=1 + (previous.number if previous else 0),
        segments=data,
        language=episode.source,
        author=actor,
        origin=origin,
    )
    db.add(rev)
    db.flush()
    log(db, loc.org, actor, "保存字幕版本", rev.id, f"{loc.locale} · V{rev.number} · {origin}")
    return rev


def submit(db, ep, loc, kind, key, payload, user):
    existing = db.scalar(select(Job).where(Job.org == user.org, Job.dedupe == key))
    if existing:
        if (existing.episode, existing.loc, existing.kind, existing.payload) != (
            ep.id,
            loc.id if loc else None,
            kind,
            payload,
        ):
            raise HTTPException(409, "该提交编号已用于不同任务。")
        return existing
    switch = db.get(OpsSwitch, "provider:" + kind)
    if switch is not None and not switch.enabled:
        raise HTTPException(409, "运营方已暂停此能力的新任务。")
    j = Job(
        org=user.org,
        episode=ep.id,
        loc=loc.id if loc else None,
        kind=kind,
        dedupe=key,
        payload=payload,
        actor=user.name,
    )
    db.add(j)
    db.flush()
    db.info["jobs_submitted"] = True
    log(db, user.org, user.name, "提交制作任务", j.id, kind)
    return j


def obsolete_japanese_take(take):
    # Older builds rendered Japanese characters as spoken English glyph names.
    # Keep those immutable assets for provenance but do not reuse them.
    return take.mode == "synthetic" and take.voice.startswith("eSpeak NG / ja-JP /")


def confirmed_transcript(ep):
    """The human's source selection supersedes an ASR language guess, never saved cues."""
    if ep.source in {"", "mixed", "und"} or (ep.detection or {}).get("subtitle_language"):
        return ep.transcript
    return [{**cue, "lang": ep.source} for cue in ep.transcript]


def inputs_for_job(db, loc, ep, req, user):
    if (req.lip_sync or req.lip_targets or req.lip_delays) and req.kind != "render":
        raise StudioError("请在合成成片时设置口型。")
    if (req.lip_targets or req.lip_delays) and not req.lip_sync:
        raise StudioError("请先开启数字人口型同步。")
    if req.from_revision and req.kind != "translate":
        raise StudioError("只有翻译任务可以指定其他语言的字幕版本。")
    if ep.state != "ready":
        raise StudioError("请先完成媒体检测。")
    pr = db.get(Project, ep.project)
    writable(pr)
    if req.kind == "asr":
        return {"original": ep.original}
    if not ep.source:
        raise StudioError("请确认本集的源语言。")
    if req.kind == "translate":
        rev = expect_base(db, loc, req.base)
        data = rev.segments if rev else confirmed_transcript(ep)
        origin = ""
        if req.from_revision:
            # Pin a saved translation, including its timing and speakers. A later edit
            # must not silently change the submitted job's input.
            source_rev = own(db, Revision, req.from_revision, user)
            source_loc = own(db, Localization, source_rev.loc, user)
            if source_loc.episode != ep.id or source_loc.id == loc.id:
                raise StudioError("请选择同一集的另一种语言版本。")
            if not source_rev.segments or any(not c["target"].strip() for c in source_rev.segments):
                raise StudioError("来源版本仍有空译文，请先补齐并保存。")
            from .providers import validate_translation
            validate_translation(source_rev.segments, source_loc.locale)
            data = [
                {**c, "source": c["target"], "lang": source_loc.locale, "target": ""}
                for c in source_rev.segments
            ]
            origin = f"{source_loc.locale} V{source_rev.number} → {loc.locale}"
        if not data:
            raise StudioError("请先转录视频，或导入、保存原文字幕。")
        if req.translation_mode == "context" and not context_mt.available():
            raise StudioError("当前设备未安装语境翻译模型，请选择快速翻译。")
        return {
            "base": req.base,
            "segments": data,
            "translation_origin": origin,
            "source": ep.source,
            "context": pr.context,
            "glossary": pr.glossary,
        }
    rev = own(db, Revision, req.base, user)
    if rev.loc != loc.id or rev.review != "approved" or rev.language != ep.source:
        raise HTTPException(409, "配音及合成必须引用本语言版本已审核的字幕。")
    from .providers import validate_translation

    validate_translation(rev.segments, loc.locale)
    known = {c["key"] for c in rev.segments}
    if req.kind == "tts":
        selected = list(dict.fromkeys(req.cues)) or [c["key"] for c in rev.segments]
        if set(selected) - known:
            raise StudioError("片段不属于本字幕版本。")
        return {
            "revision": rev.id,
            "cues": selected,
            "speed": req.speed,
            "voices": {
                c["key"]: pr.voices.get(c["speaker"], "A") if req.voice == "project" else req.voice
                for c in rev.segments
                if c["key"] in selected
            },
        }
    if req.lip_sync:
        if (req.lip_targets.keys() | req.lip_delays.keys()) - known:
            raise StudioError("口型设置中有片段不属于当前字幕。")
        if any(req.lip_targets.get(k) == "skip" for k in req.lip_delays):
            raise StudioError("画外音保留原画，无需微调口型。")
        check = lipsync.status()
        if not check["available"]:
            raise StudioError(check["reason"] + " 可关闭口型同步后继续合成。")
    if set(req.takes) != known:
        raise HTTPException(409, "每个片段都需选择已审核的配音。")
    for key, ident in req.takes.items():
        take = own(db, Take, ident, user)
        if obsolete_japanese_take(take):
            raise StudioError("旧版日语合成音轨不可用于成片。请重新配音并审核。")
        if take.revision != rev.id or take.cue != key or not take.approved:
            raise HTTPException(409, "所选配音和字幕不匹配，或配音尚未审核。")
    if req.background:
        bg = own(db, Asset, req.background, user)
        if bg.project != pr.id or bg.kind != "background":
            raise StudioError("请选择当前项目的独立背景音轨。")
    return {
        "original": ep.original,
        "revision": rev.id,
        "takes": req.takes,
        "background": req.background,
        "quality": req.quality,
        "lip_sync": req.lip_sync,
        "lip_targets": req.lip_targets,
        "lip_delays": req.lip_delays,
    }


def episode_dict(db, ep):
    a = db.get(Asset, ep.original)
    return {
        **fields(ep, "id project number title original poster state source detection created"),
        "transcript_count": len(ep.transcript or []),
        "meta": a.meta,
        "filename": a.name,
        "bytes": a.size,
        "sample": a.key.startswith("sample/"),
    }


def snapshot(db, user):
    def all_rows(model):
        return db.scalars(
            select(model).where(model.org == user.org).order_by(model.created, model.id)
        ).all()

    projects = all_rows(Project)
    episodes = sorted(all_rows(Episode), key=lambda e: (e.project, e.number))
    # Load only the latest scripts. Earlier revision bodies can be large, and the
    # overview only needs counts for the currently editable language versions.
    latest_number = (
        select(Revision.loc, func.max(Revision.number).label("number"))
        .where(Revision.org == user.org).group_by(Revision.loc).subquery()
    )
    current_scripts = select(Revision).join(
        latest_number, (Revision.loc == latest_number.c.loc) & (Revision.number == latest_number.c.number)
    ).where(Revision.org == user.org)
    last_revs = {r.loc: r for r in db.scalars(current_scripts)}
    takes = select(Take.revision, Take.cue, Take.approved, Take.mode, Take.voice, Take.return_reason).where(
        Take.org == user.org, Take.revision.in_(current_scripts.with_only_columns(Revision.id))
    )
    voices, passed, pending = {}, {}, {}
    for take in db.execute(takes):
        if not obsolete_japanese_take(take) and not take.return_reason:
            voices.setdefault(take.revision, set()).add(take.cue)
            if take.approved:
                passed.setdefault(take.revision, set()).add(take.cue)
            else:
                pending.setdefault(take.revision, []).append(take.cue)
    media = sorted(all_rows(Media), key=lambda m: m.number)
    last_media = {m.revision: m for m in media}
    locals_ = []
    for loc in all_rows(Localization):
        rev = last_revs.get(loc.id)
        m = last_media.get(rev.id) if rev else None
        keys = {c["key"] for c in rev.segments} if rev else set()
        stage = (
            (
                "成片已通过"
                if m.review == "approved"
                else "待成片审核"
                if m.review == "pending"
                else "成片待返工"
            )
            if m
            else ("配音制作" if rev and rev.review == "approved" else "字幕校对" if rev else "待制作")
        )
        locals_.append(
            {**fields(loc, "id episode locale"), "stage": stage, "version": rev.number if rev else 0,
             "latest": rev.id if rev else None,
             "review": rev.review if rev else None,
             "script_language": rev.language if rev else None,
             "segments": len(keys),
             "recorded": len(keys & voices.get(rev.id, set())) if rev else 0,
             "pending_takes": sum(c in keys for c in pending.get(rev.id, [])) if rev else 0,
             "approved_takes": len(keys & passed.get(rev.id, set())) if rev else 0,
             "complete": bool(rev and all(c["target"].strip() for c in rev.segments))}
        )

    def recent(model, count):
        return db.scalars(
            select(model)
            .where(model.org == user.org)
            .order_by(model.created.desc(), model.id.desc())
            .limit(count)
        )

    totals = db.execute(
        select(Job.episode, Job.state, func.count(Job.id), func.sum(Job.elapsed))
        .where(Job.org == user.org)
        .group_by(Job.episode, Job.state)
    )
    usage = {}
    for eid, state, count, elapsed in totals:
        row = usage.setdefault(eid, {"completed": 0, "failed": 0, "seconds": 0.0})
        if state in {"succeeded", "failed"}:
            row["completed" if state == "succeeded" else "failed"] += count
            row["seconds"] += elapsed or 0
    return {
        "user": fields(user, "id name role login"),
        "organization": db.get(Org, user.org).name,
        "job_counts": dict(db.execute(
            select(Job.state, func.count(Job.id)).where(Job.org == user.org).group_by(Job.state)
        ).all()),
        "ai_usage": [
            {"kind": kind, "provider": provider, "calls": count, "seconds": seconds or 0}
            for kind, provider, count, seconds in db.execute(
                select(Job.kind, Job.provider, func.count(Job.id), func.sum(Job.elapsed))
                .where(Job.org == user.org, Job.kind.in_(["asr", "translate", "tts"]),
                       Job.provider.is_not(None), Job.state.in_(["succeeded", "failed"]))
                .group_by(Job.kind, Job.provider).order_by(Job.kind, Job.provider)
            )
        ],
        "markets": MARKETS,
        "context_mt": context_mt.available(),
        "lip_sync": lipsync.status(),
        "usage": usage,
        "projects": [
            fields(p, "id name context locales source glossary voices archived created")
            for p in projects
        ],
        "episodes": [episode_dict(db, e) for e in episodes],
        "localizations": locals_,
        "jobs": [
            {
                **fields(
                    j, "id episode loc kind state error attempts actor provider created started finished elapsed result",
                ),
                "base": (j.payload.get("request") or {}).get("base"),
                "lip_sync": bool(j.payload.get("lip_sync")),
            }
            for j in recent(Job, 150)
        ],
        "media": [
            fields(m, "id loc number revision asset manifest review comment created")
            for m in reversed(media)
        ],
        "publications": [
            fields(p, "id media cover channel_id platform account scheduled_at title description tags status url created")
            for p in reversed(all_rows(Publication))
        ],
        "channels": [fields(c, "id platform account created") for c in all_rows(ChannelAccount)],
        "audit": [fields(e, "id actor action resource note created") for e in recent(Audit, 80)],
        "backgrounds": [
            {**fields(a, "id project name"), "sample": a.key.startswith("sample/")}
            for a in db.scalars(select(Asset).where(Asset.org == user.org, Asset.kind == "background"))
        ],
    }


def studio(db, loc, selected, user):
    ep = own(db, Episode, loc.episode, user)
    versions = db.scalars(
        select(Revision).where(Revision.loc == loc.id).order_by(Revision.number.desc())
    ).all()
    rev = own(db, Revision, selected, user) if selected else (versions[0] if versions else None)
    if rev and rev.loc != loc.id:
        raise HTTPException(404, "该语言下没有此字幕版本。")
    takes = (
        db.scalars(
            select(Take).where(Take.revision == rev.id).order_by(Take.created.desc(), Take.id.desc())
        ).all()
        if rev
        else []
    )
    replaced = {t.cue for t in takes if not obsolete_japanese_take(t) and not t.return_reason}
    outdated = {t.cue for t in takes if obsolete_japanese_take(t)}
    return {
        "id": loc.id,
        "episode": episode_dict(db, ep),
        "locale": loc.locale,
        "transcript": confirmed_transcript(ep),
        "versions": [fields(v, "id number review reviewer return_reason author origin language created") for v in versions],
        "revision": fields(rev, "id number review reviewer return_reason segments language author origin created")
        if rev
        else None,
        "repair_cues": sorted(outdated - replaced),
        "takes": [fields(t, "id cue asset mode approved reviewer return_reason voice created")
                  for t in takes if not obsolete_japanese_take(t)],
    }
