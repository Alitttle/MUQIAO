"""Host-initiated platform operations. Customer session cookies are never accepted here."""

import hashlib
import hmac
import secrets
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import case, delete, select, update

from .auth import database, password_hash
from .contracts import Input
from .db import Org, User, fields, now
from .ops_models import Operator, OpsAudit, OpsConfig, OpsSession, OpsSwitch

router = APIRouter(prefix="/api/v1/ops")
COOKIE = "muqiao_ops_session"
SCOPE = "/api/v1/ops"


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    login: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=128)


class Status(Input):
    active: bool
    previous: bool
    reason: str = Field(min_length=1, max_length=300)


class Switch(Input):
    enabled: bool
    previous: bool
    reason: str = Field(min_length=1, max_length=300)


class Rates(Input):
    hourly_usd: Annotated[Decimal, Field(ge=0, le=10000, decimal_places=4)]
    session_hours: int = Field(ge=1, le=24)


class ChangeConfig(Rates):
    previous: Rates
    reason: str = Field(min_length=1, max_length=300)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def operator(request: Request, db=Depends(database)):
    cookie = request.cookies.get(COOKIE)
    ticket = db.get(OpsSession, digest(cookie)) if cookie else None
    if not ticket or ticket.expires <= now():
        raise HTTPException(401, "请使用独立运营账号登录。")
    return db.get(Operator, ticket.operator)


def audit(db, user, action, target, reason=""):
    db.add(OpsAudit(operator=user.login, action=action, target=target, reason=reason))


@router.post("/login")
def login(body: Login, request: Request, response: Response, db=Depends(database)):
    user = db.scalar(
        select(Operator).where(Operator.login == body.login.strip().lower())
    )
    stored = user.password if user else "00" * 16 + "." + "00" * 64
    matched = hmac.compare_digest(
        password_hash(body.password, stored.split(".")[0]), stored
    )
    stamp = now()
    if user and user.retry_after > stamp:
        raise HTTPException(429, "尝试过于频繁，请稍后登录。")
    if not user or not matched:
        if user:
            failures = case((Operator.retry_after > 0, 1), else_=Operator.failed + 1)
            db.execute(
                update(Operator)
                .where(Operator.id == user.id, Operator.retry_after <= stamp)
                .values(
                    failed=failures,
                    retry_after=case((failures >= 5, stamp + 60), else_=0),
                )
            )
            audit(db, user, "运营登录失败", user.login)
            db.commit()
        raise HTTPException(401, "运营账号或密码不正确。")
    updated = db.execute(
        update(Operator)
        .where(
            Operator.id == user.id,
            Operator.password == stored,
            Operator.retry_after <= stamp,
        )
        .values(failed=0, retry_after=0)
    ).rowcount
    if not updated:
        raise HTTPException(401, "凭据已变更，请重新登录。")
    token = secrets.token_urlsafe(32)
    old = request.cookies.get(COOKIE, "")
    db.execute(
        delete(OpsSession).where(
            (OpsSession.expires <= stamp) | (OpsSession.digest == digest(old))
        )
    )
    seconds = db.get(OpsConfig, 1).session_hours * 3600
    db.add(OpsSession(digest=digest(token), operator=user.id, expires=stamp + seconds))
    audit(db, user, "运营登录", user.login)
    db.commit()
    response.set_cookie(
        COOKIE,
        token,
        path=SCOPE,
        httponly=True,
        samesite="strict",
        secure=request.url.scheme == "https",
        max_age=seconds,
    )
    return fields(user, "id login")


secured = APIRouter(dependencies=[Depends(operator)])


@secured.get("/session")
def session(user=Depends(operator)):
    return fields(user, "id login")


@secured.post("/logout")
def logout(
    request: Request, response: Response, user=Depends(operator), db=Depends(database)
):
    db.execute(
        delete(OpsSession).where(OpsSession.digest == digest(request.cookies[COOKIE]))
    )
    audit(db, user, "运营登出", user.login)
    db.commit()
    response.delete_cookie(COOKIE, path=SCOPE)
    return {"ok": True}


def toggle(db, model, key, previous, value, user, reason, label):
    row = db.get(model, key)
    if row is None:
        raise HTTPException(404, "运营记录不存在。")
    column = model.enabled if model is OpsSwitch else model.active
    pk = model.key if model is OpsSwitch else model.id
    changed = db.execute(
        update(model).where(pk == key, column == previous).values({column: value})
    ).rowcount
    if not changed:
        raise HTTPException(409, "状态已经变更，请刷新后重试。")
    if previous != value:
        audit(db, user, ("启用" if value else "暂停") + label, key, reason)
    db.commit()
    return {"ok": True}


@secured.put("/organizations/{key}/status")
def organization_status(
    key: str, body: Status, user=Depends(operator), db=Depends(database)
):
    return toggle(db, Org, key, body.previous, body.active, user, body.reason, "组织")


@secured.put("/users/{key}/status")
def user_status(key: str, body: Status, user=Depends(operator), db=Depends(database)):
    return toggle(
        db, User, key, body.previous, body.active, user, body.reason, "客户账号"
    )


@secured.put("/providers/{key}")
def provider_status(
    key: str, body: Switch, user=Depends(operator), db=Depends(database)
):
    return toggle(
        db,
        OpsSwitch,
        "provider:" + key,
        body.previous,
        body.enabled,
        user,
        body.reason,
        "AI 能力",
    )


@secured.put("/platforms/{key}")
def platform_status(
    key: str, body: Switch, user=Depends(operator), db=Depends(database)
):
    return toggle(
        db,
        OpsSwitch,
        "platform:" + key,
        body.previous,
        body.enabled,
        user,
        body.reason,
        "发布平台",
    )


@secured.get("/config")
def config(db=Depends(database)):
    row = db.get(OpsConfig, 1)
    return {"hourly_usd": float(row.hourly_usd), "session_hours": row.session_hours}


@secured.put("/config")
def change_config(body: ChangeConfig, user=Depends(operator), db=Depends(database)):
    changed = db.execute(
        update(OpsConfig)
        .where(
            OpsConfig.id == 1,
            OpsConfig.hourly_usd == body.previous.hourly_usd,
            OpsConfig.session_hours == body.previous.session_hours,
        )
        .values(hourly_usd=body.hourly_usd, session_hours=body.session_hours)
    ).rowcount
    if not changed:
        raise HTTPException(409, "系统配置已更新，请刷新后重试。")
    audit(
        db,
        user,
        "更新系统配置",
        "system",
        f"{body.reason}（USD/h {body.previous.hourly_usd} → {body.hourly_usd}，运营会话 {body.previous.session_hours} → {body.session_hours} 小时）",
    )
    db.commit()
    return {"ok": True}


from .ops_reporting import reports  # noqa: E402

secured.include_router(reports)
router.include_router(secured)
