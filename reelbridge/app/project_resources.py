from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select

from . import media
from .auth import actor, database
from .db import Asset, Project, User, fields, log, uid
from .project_models import Assignment, LibraryVersion
from .workflow import own, role, writable

router = APIRouter(prefix="/api/v1/projects")


class Responsibility(BaseModel):
    member: str
    responsibility: Literal["制片", "译审", "配音", "合成", "发行"]


class ReferenceValues(BaseModel):
    glossary: str | None = Field(default=None, max_length=6000)
    voices: dict[str, Literal["A", "B"]] | None = Field(default=None, max_length=100)


class References(ReferenceValues):
    previous: ReferenceValues | None = None


@router.patch("/{pid}/references")
def references(pid: str, body: References, db=Depends(database), user=Depends(actor)):
    role(user, "Editor")
    p = own(db, Project, pid, user)
    writable(p)
    if body.previous is not None:
        db.refresh(p, with_for_update=True)
        writable(p)
        prior = body.previous.model_dump(exclude_none=True)
        if any(getattr(p, k) != v for k, v in prior.items()):
            raise HTTPException(409, "项目设置已在别处更新。你的输入已保留，请对照最新设置后再保存。")
    if body.glossary is not None:
        p.glossary = body.glossary
    if body.voices is not None:
        if any(not k.strip() or len(k) > 80 for k in body.voices):
            raise HTTPException(422, "角色名称须为 1 至 80 字。")
        p.voices = body.voices
    log(db, user.org, user.name, "更新项目制作参考", pid)
    db.commit()
    return {"ok": True}


@router.get("/{pid}/resources")
def resources(pid: str, db=Depends(database), user=Depends(actor)):
    own(db, Project, pid, user)
    return {
        "members": [fields(u, "id name role") for u in db.scalars(select(User).where(User.org == user.org).order_by(User.name))],
        "team": [fields(a, "member responsibility") for a in db.scalars(select(Assignment).where(Assignment.project == pid))],
        "files": [
            {**fields(a, "id name kind mime size meta created"), **fields(v, "series version")}
            for v, a in db.execute(select(LibraryVersion, Asset).join(Asset, LibraryVersion.asset == Asset.id)
                .where(LibraryVersion.project == pid).order_by(LibraryVersion.created.desc(), LibraryVersion.version.desc()))
        ],
    }


@router.put("/{pid}/team")
def assign(pid: str, body: Responsibility, db=Depends(database), user=Depends(actor)):
    role(user)
    writable(own(db, Project, pid, user))
    member = own(db, User, body.member, user)
    assignment = db.scalar(select(Assignment).where(Assignment.project == pid, Assignment.member == member.id))
    if assignment is None:
        assignment = Assignment(project=pid, org=user.org, member=member.id)
        db.add(assignment)
    assignment.responsibility = body.responsibility
    log(db, user.org, user.name, "设置项目职责", pid, member.name + " · " + body.responsibility)
    db.commit()
    return {"ok": True}


@router.delete("/{pid}/team/{member_id}")
def unassign(pid: str, member_id: str, db=Depends(database), user=Depends(actor)):
    role(user)
    writable(own(db, Project, pid, user))
    entry = db.scalar(select(Assignment).where(Assignment.project == pid, Assignment.member == member_id))
    if entry:
        db.delete(entry)
        log(db, user.org, user.name, "移除项目职责", pid, member_id)
        db.commit()
    return {"ok": True}


FILE_TYPES = {
    "audio": {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4"},
    "subtitle": {".srt": "text/plain", ".vtt": "text/plain"},
    "script": {".txt": "text/plain", ".md": "text/plain"},
    "character": {".txt": "text/plain", ".md": "text/plain", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"},
}


@router.post("/{pid}/resources", status_code=201)
def upload_resource(pid: str, kind: str = Form(...), file: UploadFile = File(...),
                    previous: str = Form(""), db=Depends(database), user=Depends(actor)):
    role(user, "Editor")
    writable(own(db, Project, pid, user))
    name = file.filename or ""
    mime = FILE_TYPES.get(kind, {}).get(Path(name).suffix.lower())
    if not mime:
        raise HTTPException(422, "文件格式与所选素材类别不匹配。")
    series, version = uid(), 1
    if previous:
        old = db.scalar(select(LibraryVersion).where(LibraryVersion.project == pid, LibraryVersion.asset == previous))
        if not old:
            raise HTTPException(404, "素材版本不存在。")
        if db.get(Asset, previous).kind != kind:
            raise HTTPException(422, "新版本须使用相同的素材类别。")
        series, version = old.series, old.version + 1
    asset = media.store_stream(db, user.org, pid, file.file, name, kind, mime)
    path = media.asset_path(asset)
    if kind == "audio":
        asset.meta = media.probe(path, "audio")
    elif mime == "text/plain":
        if asset.size > 2 * 1024 * 1024:
            raise HTTPException(422, "文字素材上限为 2 MiB。")
        try:
            text = path.read_text(encoding="utf-8-sig")
        except UnicodeError:
            raise HTTPException(422, "请上传 UTF-8 编码的文字素材。")
        if "\x00" in text:
            raise HTTPException(422, "文字素材含无效字符。")
        asset.meta = {"characters": len(text), "preview": text[:240]}
    else:
        with path.open("rb") as image:
            header = image.read(8)
        if not (header == b"\x89PNG\r\n\x1a\n" if mime == "image/png" else header.startswith(b"\xff\xd8\xff")):
            raise HTTPException(422, "图片格式不正确。")
    db.add(LibraryVersion(org=user.org, project=pid, asset=asset.id, series=series, version=version))
    log(db, user.org, user.name, "上传项目素材", asset.id, f"{asset.name} · V{version}")
    db.commit()
    return {"id": asset.id, "version": version}
