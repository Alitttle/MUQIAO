import hashlib
import hmac
import os
import secrets
from typing import Literal
from pydantic import Field

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select, update

from .contracts import Credentials, Input, Member
from .db import Org, Session, Ticket, User, fields, log, now
from .sample import seed

router = APIRouter(prefix="/api/v1")
COOKIE = "reelbridge_session"


class OrganizationName(Input):
    name: str = Field(min_length=1, max_length=120)


class MemberRole(Input):
    role: Literal["Editor", "Reviewer", "Publisher", "Viewer"]


def database():
    with Session() as db:
        try:
            yield db
        except Exception:
            db.rollback()
            raise


def session_user(request, db):
    value = request.cookies.get(COOKIE, "")
    digest = hashlib.sha256(value.encode()).hexdigest()
    ticket = db.get(Ticket, digest) if value else None
    if ticket and ticket.expires > now():
        user = db.get(User, ticket.user)
        if user:
            check_workspace_access(db, user)
        return user
    return None


def check_workspace_access(db, user):
    if not user.active or not db.get(Org, user.org).active:
        raise HTTPException(403, "此账号或工作区已暂停，请联系运营方。")


def actor(request: Request, db=Depends(database)):
    u = session_user(request, db)
    if not u:
        raise HTTPException(401, "请重新进入工作区。")
    return u


def password_hash(password, salt=None):
    salt = salt or os.urandom(16).hex()
    return (
        salt + "." + hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1).hex()
    )


def issue(db, user, response):
    check_workspace_access(db, user)
    value = secrets.token_urlsafe(32)
    db.add(
        Ticket(id=hashlib.sha256(value.encode()).hexdigest(), user=user.id, expires=now() + 30 * 86400)
    )
    db.commit()
    response.set_cookie(COOKIE, value, httponly=True, samesite="strict", max_age=30 * 86400, path="/")
    return fields(user, "id name role login")


@router.post("/session/start")
def enter(request: Request, response: Response, db=Depends(database)):
    user = session_user(request, db)
    if user:
        return fields(user, "id name role login")
    org = Org(name="本地制作组")
    db.add(org)
    db.flush()
    user = User(name="本机制片人", role="Owner", org=org.id)
    db.add(user)
    db.flush()
    seed(db, user)
    return issue(db, user, response)


@router.post("/session/claim")
def claim_account(body: Credentials, db=Depends(database), user=Depends(actor)):
    if user.login or user.role != "Owner":
        raise HTTPException(409, "此账号已设置登录信息。")
    require_workspace_handle(body.login)
    user.login, user.password = body.login.lower(), password_hash(body.password)
    log(db, user.org, user.name, "设置工作区登录账号", user.id)
    db.commit()
    return {"ok": True}


@router.post("/session/login")
def login(body: Credentials, response: Response, db=Depends(database)):
    u = db.scalar(select(User).where(User.login == body.login.lower()))
    stored = u.password if u and u.password else "00" * 16 + "." + "00" * 64
    if not hmac.compare_digest(password_hash(body.password, stored.split(".")[0]), stored) or not u:
        raise HTTPException(401, "账号或密码错误。")
    # Serialize session issuance with a concurrent password reset.
    current = db.execute(update(User).where(User.id == u.id, User.password == stored)
                         .values(password=stored)).rowcount
    if not current:
        raise HTTPException(401, "账号或密码错误。")
    return issue(db, u, response)


@router.post("/session/logout")
def logout(request: Request, response: Response, db=Depends(database), user=Depends(actor)):
    if not user.login:
        raise HTTPException(409, "请先设置登录账号，以便重新访问这个工作区。")
    db.delete(db.get(Ticket, hashlib.sha256(request.cookies[COOKIE].encode()).hexdigest()))
    db.commit()
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.patch("/organization")
def rename_organization(body: OrganizationName, db=Depends(database), user=Depends(actor)):
    if user.role != "Owner":
        raise HTTPException(403, "仅所有者可更改组织名称。")
    org = db.get(Org, user.org)
    org.name = body.name
    log(db, org.id, user.name, "更新组织名称", org.id, body.name)
    db.commit()
    return {"name": org.name}


@router.patch("/members/{member_id}/role")
def set_member_role(member_id: str, body: MemberRole, db=Depends(database), user=Depends(actor)):
    if user.role != "Owner":
        raise HTTPException(403, "仅所有者可更改成员角色。")
    target = db.scalar(select(User).where(User.id == member_id, User.org == user.org))
    if not target:
        raise HTTPException(404, "成员不存在。")
    if target.role == "Owner":
        raise HTTPException(409, "所有者不能通过成员角色设置更改。")
    target.role = body.role
    log(db, user.org, user.name, "调整成员角色", target.id, body.role)
    db.commit()
    return fields(target, "id name role")


@router.post("/members")
def member(body: Member, db=Depends(database), user=Depends(actor)):
    if user.role != "Owner":
        raise HTTPException(403, "仅工作区所有者可添加成员。")
    require_workspace_handle(body.login)
    new = User(
        org=user.org,
        name=body.name,
        login=body.login.lower(),
        password=password_hash(body.password),
        role=body.role,
    )
    db.add(new)
    db.flush()
    log(db, user.org, user.name, "添加成员", new.id, new.role)
    db.commit()
    return fields(new, "id name role")


def require_workspace_handle(login: str):
    if "@" in login:
        raise HTTPException(422, "工作区登录名请使用不含 @ 的用户名。邮箱账号请从官网验证并注册。")
