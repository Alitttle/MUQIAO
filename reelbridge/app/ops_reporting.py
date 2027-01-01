"""Read-only operator views. Aggregates use persisted jobs, assets and customer records."""

import os
from importlib.util import find_spec

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, null, or_, select

from . import providers
from .account_models import Inquiry
from .auth import database
from .contracts import PLATFORMS
from .db import Asset, ChannelAccount, Job, Media, Org, Project, Publication, User
from .ops_models import OpsAudit, OpsConfig, OpsSwitch

reports = APIRouter()
AI_KINDS = ("asr", "translate", "tts")


class Page:
    def __init__(
        self,
        offset: int = Query(0, ge=0),
        limit: int = Query(30, ge=1, le=100),
        q: str = Query("", max_length=160),
    ):
        self.offset, self.limit, self.q = offset, limit, q.strip()

    def result(self, rows, total):
        return {
            "rows": rows,
            "total": total,
            "offset": self.offset,
            "limit": self.limit,
        }

    def query(self, db, statement, search=()):
        if self.q and search:
            pattern = (
                "%"
                + self.q.replace("!", "!!").replace("%", "!%").replace("_", "!_")
                + "%"
            )
            statement = statement.where(
                or_(*(col.ilike(pattern, escape="!") for col in search))
            )
        total = db.scalar(
            select(func.count()).select_from(statement.order_by(None).subquery())
        )
        rows = db.execute(statement.offset(self.offset).limit(self.limit)).mappings()
        return self.result([dict(row) for row in rows], total)

    def items(self, rows):
        return self.result(rows[self.offset : self.offset + self.limit], len(rows))


def count(model, *where):
    return select(func.count()).select_from(model).where(*where).scalar_subquery()


@reports.get("/overview")
def overview(db=Depends(database)):
    numbers = [
        count(model).label(key)
        for key, model in (
            ("organizations", Org),
            ("users", User),
            ("projects", Project),
            ("jobs", Job),
            ("media", Media),
            ("inquiries", Inquiry),
        )
    ]
    numbers += [
        count(Job, Job.state == state).label(state)
        for state in ("queued", "running", "failed")
    ]
    numbers += [
        select(func.coalesce(func.sum(Asset.size), 0))
        .scalar_subquery()
        .label("storage_bytes")
    ]
    return dict(db.execute(select(*numbers)).mappings().one())


@reports.get("/organizations")
def organizations(page=Depends(Page), db=Depends(database)):
    stmt = select(
        Org.id,
        Org.name,
        Org.created,
        Org.active,
        count(User, User.org == Org.id).label("members"),
        count(Project, Project.org == Org.id).label("projects"),
    ).order_by(Org.created.desc(), Org.id)
    return page.query(db, stmt, (Org.id, Org.name))


@reports.get("/users")
def users(page=Depends(Page), db=Depends(database)):
    stmt = (
        select(
            User.id,
            User.name,
            User.login,
            User.org,
            Org.name.label("organization"),
            User.role,
            User.created,
            User.active,
        )
        .join(Org, Org.id == User.org)
        .order_by(User.created.desc(), User.id)
    )
    return page.query(db, stmt, (User.id, User.name, User.login, Org.name))


@reports.get("/inquiries")
def inquiries(page=Depends(Page), db=Depends(database)):
    stmt = select(
        Inquiry.id,
        Inquiry.created,
        Inquiry.kind,
        Inquiry.name,
        Inquiry.email,
        Inquiry.message,
    )
    return page.query(
        db,
        stmt.order_by(Inquiry.created.desc(), Inquiry.id),
        (Inquiry.name, Inquiry.email, Inquiry.kind, Inquiry.message),
    )


@reports.get("/providers")
def provider_status(page=Depends(Page), db=Depends(database)):
    installed_mt = bool(providers.installed_pairs()) or providers.multilingual_ready() or providers.context_mt.available()
    ollama = bool(os.getenv("REEL_OLLAMA_MODEL"))
    voices = providers.neural_locales()
    if providers.japanese_available() and "ja-JP" not in voices:
        voices.append("ja-JP (Open JTalk)")
    fallback = (
        "已安装 eSpeak NG 组件"
        if find_spec("espeakng_loader")
        else "未发现本地语音组件"
    )
    definitions = [
        (
            "asr",
            "语音识别",
            "faster-whisper",
            "已找到本地模型"
            if (providers.ASR_PATH / "model.bin").is_file()
            else "未找到本地模型",
        ),
        (
            "translate",
            "字幕翻译",
            "Ollama" if ollama else " / ".join(filter(None, [
                "Qwen3 4B" if providers.context_mt.available() else "",
                "M2M100" if providers.multilingual_ready() else "",
                "Argos" if providers.installed_pairs() else "",
            ])) or "本机翻译",
            "已配置 Ollama 模型名"
            if ollama
            else "已找到本地模型"
            if installed_mt
            else "未找到本地翻译模型",
        ),
        (
            "tts",
            "语音合成",
            ("Kokoro / " if providers.cast_locales() else "") + "Piper / Open JTalk / eSpeak NG",
            "本地语音包：" + "、".join(voices) if voices else fallback,
        ),
    ]
    completed = dict(
        db.execute(
            select(Job.kind, func.count())
            .where(Job.state == "succeeded", Job.kind.in_(AI_KINDS))
            .group_by(Job.kind)
        ).all()
    )
    rows = [
        {
            "id": key,
            "name": name,
            "engine": engine,
            "availability": available,
            "enabled": db.get(OpsSwitch, "provider:" + key).enabled,
            "completed": completed.get(key, 0),
        }
        for key, name, engine, available in definitions
    ]
    return page.items(rows)


@reports.get("/tasks")
def tasks(page=Depends(Page), db=Depends(database)):
    stmt = select(
        Job.id,
        Job.created,
        Org.name.label("organization"),
        Job.kind,
        Job.state,
        Job.attempts,
        Job.started,
        Job.finished,
        Job.elapsed,
        Job.error,
    ).join(Org, Org.id == Job.org)
    return page.query(
        db,
        stmt.order_by(Job.created.desc(), Job.id),
        (Job.id, Org.name, Job.kind, Job.state),
    )


@reports.get("/media")
def media(page=Depends(Page), db=Depends(database)):
    stmt = select(
        Asset.id,
        Asset.created,
        Org.name.label("organization"),
        Asset.name,
        Asset.kind,
        Asset.mime,
        Asset.size,
    ).join(Org, Org.id == Asset.org)
    return page.query(
        db,
        stmt.order_by(Asset.created.desc(), Asset.id),
        (Asset.id, Org.name, Asset.name, Asset.kind),
    )


@reports.get("/usage")
def usage(page=Depends(Page), db=Depends(database)):
    rate = float(db.get(OpsConfig, 1).hourly_usd)
    data = Job.result["usage"]
    seconds = func.coalesce(data["elapsed_seconds"].as_float(), Job.elapsed)
    duration = data["media_seconds"].as_float()
    chars = data["input_characters"].as_integer()
    api_fee = data["local_api_fee_usd"].as_float()
    metrics = {
        "elapsed_seconds": seconds,
        "media_seconds": duration,
        "input_characters": chars,
        "local_api_fee_usd": api_fee,
        "estimated_usd": seconds * (rate / 3600.0) if rate else null(),
    }
    recorded = (Job.state == "succeeded", Job.kind.in_(AI_KINDS))
    stmt = (
        select(
            Job.id,
            Job.created,
            Org.name.label("organization"),
            Job.kind,
            Job.provider,
            *(col.label(key) for key, col in metrics.items()),
        )
        .join(Org, Job.org == Org.id)
        .where(*recorded)
    )
    result = page.query(db, stmt.order_by(Job.created.desc(), Job.id))
    totals = select(
        func.count(Job.id).label("jobs"),
        func.count(api_fee).label("known_api_fee_jobs"),
        *(func.sum(col).label(key) for key, col in metrics.items()),
    ).where(*recorded)
    return {
        **result,
        "totals": dict(db.execute(totals).mappings().one()),
        "hourly_usd": rate,
    }


@reports.get("/platforms")
def platforms(page=Depends(Page), db=Depends(database)):
    accounts = dict(
        db.execute(
            select(ChannelAccount.platform, func.count()).group_by(
                ChannelAccount.platform
            )
        ).all()
    )
    posts = dict(
        db.execute(
            select(Publication.platform, func.count()).group_by(Publication.platform)
        ).all()
    )
    rows = [
        {
            "id": key,
            "name": key,
            "enabled": db.get(OpsSwitch, "platform:" + key).enabled,
            "mode": "人工发布辅助",
            "accounts": accounts.get(key, 0),
            "publications": posts.get(key, 0),
            "upload_url": url,
        }
        for key, (url, _) in PLATFORMS.items()
    ]
    return page.items(rows)


@reports.get("/audit")
def audits(page=Depends(Page), db=Depends(database)):
    stmt = select(
        OpsAudit.id,
        OpsAudit.created,
        OpsAudit.operator,
        OpsAudit.action,
        OpsAudit.target,
        OpsAudit.reason,
    )
    return page.query(
        db,
        stmt.order_by(OpsAudit.created.desc(), OpsAudit.id),
        (OpsAudit.operator, OpsAudit.action, OpsAudit.target, OpsAudit.reason),
    )
