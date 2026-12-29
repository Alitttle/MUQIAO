"""Organization-scoped manual publishing plans and approved per-channel variants."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from . import workflow as flow
from .auth import actor, database
from .contracts import ChannelInput, PublicationBatch, PublicationSchedule, PublishInput
from .db import Asset, ChannelAccount, Localization, Media, Project, Publication, log, now, uid
from .media import StudioError
from .ops_models import OpsSwitch

router = APIRouter(prefix="/api/v1")


def channel_for(db, user, platform, account):
    switch = db.get(OpsSwitch, "platform:" + platform)
    if switch is not None and not switch.enabled:
        raise HTTPException(409, "运营方已暂停该平台的新渠道和发布计划。")
    # Concurrent requests for the same account share one identity.
    insert = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    values = {"org": user.org, "platform": platform, "account": account}
    db.execute(
        insert(ChannelAccount)
        .values(id=uid(), created=now(), **values)
        .on_conflict_do_nothing(index_elements=["org", "platform", "account"])
    )
    return db.scalar(select(ChannelAccount.id).filter_by(**values))


@router.post("/channels", status_code=201)
def register_channel(body: ChannelInput, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Publisher")
    channel = channel_for(db, user, body.platform, body.account)
    db.commit()
    return {"id": channel}


def prepare_variants(variants, db, user):
    flow.role(user, "Publisher")
    items = []
    episode = None
    for body in variants:
        master = flow.own(db, Media, body.media, user)
        project = db.get(Project, db.get(Asset, master.asset).project)
        flow.writable(project)
        if master.review != "approved":
            raise HTTPException(409, "仅审核通过的成片可以准备发布。")
        source_episode = db.get(Localization, master.loc).episode
        if episode is not None and source_episode != episode:
            raise StudioError("同一组平台稿件应选用同一剧集的成片。")
        episode = source_episode
        if body.cover:
            cover = flow.own(db, Asset, body.cover, user)
            if cover.project != project.id or cover.kind != "poster":
                raise StudioError("请选择当前项目中的剧集封面。")
        channel = channel_for(db, user, body.platform, body.account)
        item = Publication(id=uid(), org=user.org, channel_id=channel, **body.model_dump())
        db.add(item)
        log(db, user.org, user.name, "准备人工发布", item.id, body.platform)
        items.append(item.id)
    db.commit()
    return items


@router.post("/publications", status_code=201)
def prepare(body: PublishInput, db=Depends(database), user=Depends(actor)):
    return {"id": prepare_variants([body], db, user)[0]}


@router.post("/publication-batches", status_code=201)
def prepare_batch(body: PublicationBatch, db=Depends(database), user=Depends(actor)):
    return {"ids": prepare_variants(body.variants, db, user)}


@router.put("/publications/{pid}/schedule")
def reschedule(pid: str, body: PublicationSchedule, db=Depends(database), user=Depends(actor)):
    flow.role(user, "Publisher")
    item = flow.own(db, Publication, pid, user)
    master = db.get(Media, item.media)
    project = db.get(Project, db.get(Asset, master.asset).project)
    flow.writable(project)
    active = select(Project.id).where(Project.id == project.id, Project.archived.is_(False)).exists()
    changed = db.execute(
        update(Publication)
        .where(
            Publication.id == pid,
            Publication.status != "published",
            Publication.scheduled_at == body.previous,
            active,
        )
        .values(scheduled_at=body.scheduled_at)
    ).rowcount
    if not changed:
        raise HTTPException(409, "发布计划已更新或已锁定，请刷新后重试。")
    log(db, user.org, user.name, "调整发布排期", pid)
    db.commit()
    return {"id": pid}
