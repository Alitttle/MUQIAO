from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import insert, literal, select, update

from . import workflow
from .auth import actor, database
from .contracts import Input
from .db import Asset, Media, Project, fields, log, now, uid
from .review_models import ReviewNote

router = APIRouter(prefix="/api/v1/media")
NOTE_FIELDS = "id media at_ms category text author created resolved_at resolved_by"


class NoteInput(Input):
    at_ms: int = Field(ge=0)
    category: Literal["comment", "subtitle", "audio", "picture"] = "comment"
    text: str = Field(min_length=1, max_length=2000)


@router.get("/{mid}/notes")
def notes(mid: str, db=Depends(database), user=Depends(actor)):
    workflow.own(db, Media, mid, user)
    rows = db.scalars(
        select(ReviewNote)
        .where(ReviewNote.media == mid, ReviewNote.org == user.org)
        .order_by(ReviewNote.at_ms, ReviewNote.created, ReviewNote.id)
    )
    return [fields(row, NOTE_FIELDS) for row in rows]


def active_project(db, media, user):
    project = db.get(Asset, media.asset).project
    return (
        select(Project.id)
        .where(Project.id == project, Project.org == user.org, Project.archived.is_(False))
        .exists()
    )


@router.post("/{mid}/notes", status_code=201)
def add_note(mid: str, body: NoteInput, db=Depends(database), user=Depends(actor)):
    workflow.role(user, "Reviewer")
    media = workflow.own(db, Media, mid, user)
    limit = (media.manifest.get("qc") or {}).get("duration")
    if limit is None:
        limit = db.get(Asset, media.asset).meta.get("duration")
    if limit is None or body.at_ms > limit:
        raise HTTPException(422, "评论时间须位于成片时长内。")
    values = dict(id=uid(), created=now(), org=user.org, media=mid, author=user.name, **body.model_dump())
    # Evaluate the archive condition when inserting, even if the form was opened before archiving.
    row = select(*(literal(v) for v in values.values())).where(active_project(db, media, user))
    changed = db.execute(insert(ReviewNote).from_select(list(values), row)).rowcount
    if not changed:
        raise HTTPException(409, "项目已归档，审核批注只读。")
    log(db, user.org, user.name, "添加成片批注", mid, f"{body.at_ms} ms · {body.category}")
    db.commit()
    return {"id": values["id"]}


@router.post("/{mid}/notes/{nid}/resolve")
def resolve_note(mid: str, nid: str, db=Depends(database), user=Depends(actor)):
    workflow.role(user, "Reviewer")
    media = workflow.own(db, Media, mid, user)
    note = workflow.own(db, ReviewNote, nid, user)
    if note.media != mid:
        raise HTTPException(404, "该成片没有这条批注。")
    if note.category == "comment":
        raise HTTPException(422, "仅质量问题可标记为已解决。")
    changed = db.execute(
        update(ReviewNote)
        .where(ReviewNote.id == nid, ReviewNote.resolved_at.is_(None), active_project(db, media, user))
        .values(resolved_at=now(), resolved_by=user.name)
    ).rowcount
    if not changed:
        raise HTTPException(409, "项目已归档或问题已解决，请刷新查看。")
    log(db, user.org, user.name, "解决成片质量问题", mid, nid)
    db.commit()
    return {"id": nid}
