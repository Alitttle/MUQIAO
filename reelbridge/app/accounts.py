"""Public account flows. A verified mailbox and a legacy login are distinct identities."""

import hashlib
import os
import secrets
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field, StringConstraints
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from .account_models import EmailChallenge, Inquiry, Mailbox
from .auth import actor, database, issue, password_hash
from .contracts import Input, Password
from .db import DATA, Org, Ticket, User, log, now

router = APIRouter(prefix="/api/v1")
Email = Annotated[
    str,
    StringConstraints(
        min_length=3,
        max_length=100,
        strip_whitespace=True,
        to_lower=True,
        pattern=r"^[A-Za-z0-9_+-]+(\.[A-Za-z0-9_+-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$",
    ),
]
Token = Annotated[
    str, StringConstraints(min_length=43, max_length=43, pattern=r"^[A-Za-z0-9_-]+$")
]
OUTBOX = DATA / "private-mail"
MailLanguage = Literal["zh", "en", "es-MX", "pt-BR", "ja-JP"]
MAIL_TEXT = {
    "zh": {
        "verify": ("验证幕桥账号邮箱", "链接有效期为 24 小时。"),
        "reset": ("重置幕桥账号密码", "链接有效期为 30 分钟。"),
    },
    "en": {
        "verify": ("Verify your MUQIAO email", "This link is valid for 24 hours."),
        "reset": ("Reset your MUQIAO password", "This link is valid for 30 minutes."),
    },
    "es-MX": {
        "verify": ("Verifica tu correo en MUQIAO", "Este enlace es válido por 24 horas."),
        "reset": ("Restablece tu contraseña de MUQIAO", "Este enlace es válido por 30 minutos."),
    },
    "pt-BR": {
        "verify": ("Verifique seu e-mail na MUQIAO", "Este link é válido por 24 horas."),
        "reset": ("Redefina sua senha da MUQIAO", "Este link é válido por 30 minutos."),
    },
    "ja-JP": {
        "verify": ("幕橋のメールアドレス確認", "このリンクは24時間有効です。"),
        "reset": ("幕橋のパスワード再設定", "このリンクは30分間有効です。"),
    },
}


class MailRequest(Input):
    email: Email
    lang: MailLanguage = "zh"


class LinkRequest(Input):
    lang: MailLanguage = "zh"


class Confirmation(Input):
    token: Token


class Registration(Confirmation):
    organization: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=120)
    password: Password


class NewPassword(Confirmation):
    password: Password


class Contact(Input):
    kind: Literal["contact", "demo"]
    name: str = Field(min_length=1, max_length=120)
    email: Email
    message: str = Field(min_length=1, max_length=4000)


def invalid_link():
    return HTTPException(400, "链接已失效或已使用，请重新申请。")


def account_origin(request):
    configured = os.environ.get("REEL_ACCOUNT_ORIGIN", "").rstrip("/")
    if configured:
        url = urlsplit(configured)
        if (
            url.scheme not in ("http", "https")
            or url.hostname not in ("127.0.0.1", "localhost")
            or url.username
            or url.password
            or url.path
            or url.query
            or url.fragment
        ):
            raise RuntimeError("REEL_ACCOUNT_ORIGIN 必须是本机开发服务器的地址。")
        return configured
    host = (
        request.url.hostname
        if request.url.hostname in ("localhost", "127.0.0.1")
        else "127.0.0.1"
    )
    port = request.url.port or (8716 if request.url.hostname == "testserver" else None)
    return f"{request.url.scheme}://{host}" + (f":{port}" if port else "")


def write_message(db, request, email, purpose, lang, user_id=None):
    current = now()
    db.execute(delete(EmailChallenge).where(EmailChallenge.expires <= current))
    recently_sent = db.scalar(
        select(EmailChallenge.digest)
        .where(
            EmailChallenge.email == email,
            EmailChallenge.purpose == purpose,
            EmailChallenge.created > current - 60,
        )
        .limit(1)
    )
    if recently_sent:
        db.commit()
        return
    token = secrets.token_urlsafe(32)
    reset = purpose == "reset"
    expires = current + (1800 if reset else 86400)
    db.add(
        EmailChallenge(
            digest=hashlib.sha256(token.encode()).hexdigest(),
            email=email,
            purpose=purpose,
            user_id=user_id,
            expires=expires,
        )
    )
    db.flush()
    route = "reset" if reset else "verify"
    mode = "&mode=link" if purpose == "link" else ""
    # This service runs on loopback. Never build recovery links from an arbitrary Host.
    url = f"{account_origin(request)}/account/?lang={lang}#{route}?token={token}{mode}"
    subject, lifetime = MAIL_TEXT[lang][route]
    message = f"To: {email}\nSubject: {subject}\n\n{url}\n\n{lifetime}"
    OUTBOX.mkdir(mode=0o700, exist_ok=True)
    path = OUTBOX / f"{current}-{secrets.token_hex(8)}.txt"
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(message + "\n")
        db.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise


def consume(db, token, purpose):
    challenge = db.scalars(
        delete(EmailChallenge)
        .where(
            EmailChallenge.digest == hashlib.sha256(token.encode()).hexdigest(),
            EmailChallenge.purpose == purpose,
            EmailChallenge.expires > now(),
        )
        .returning(EmailChallenge)
    ).one_or_none()
    if not challenge:
        raise invalid_link()
    return challenge


@router.post("/accounts/register", status_code=202)
def register(body: MailRequest, request: Request, db=Depends(database)):
    if not db.scalar(select(User.id).where(User.login == body.email)):
        write_message(db, request, body.email, "register", body.lang)
    return {"ok": True}


@router.post("/accounts/verify", status_code=201)
def verify(body: Registration, response: Response, db=Depends(database)):
    entry = consume(db, body.token, "register")
    org = Org(name=body.organization)
    db.add(org)
    db.flush()
    user = User(
        org=org.id,
        name=body.name,
        login=entry.email,
        password=password_hash(body.password),
        role="Owner",
    )
    try:
        db.add(user)
        db.flush()
        db.add(Mailbox(user_id=user.id, email=entry.email))
        db.execute(delete(EmailChallenge).where(EmailChallenge.email == entry.email))
        log(db, user.org, user.name, "验证邮箱并创建工作区", user.id)
        return issue(db, user, response)
    except IntegrityError:
        db.rollback()
        raise invalid_link() from None


@router.post("/accounts/link", status_code=202)
def request_legacy_link(
    body: LinkRequest, request: Request, db=Depends(database), user=Depends(actor)
):
    try:
        email = MailRequest(email=user.login).email
    except ValueError:
        raise HTTPException(422, "当前账号没有邮箱型登录名。") from None
    if db.get(Mailbox, user.id):
        raise HTTPException(409, "该账号已绑定验证邮箱。")
    write_message(db, request, email, "link", body.lang, user.id)
    return {"ok": True}


@router.post("/accounts/link/confirm")
def confirm_legacy_link(body: Confirmation, db=Depends(database), user=Depends(actor)):
    entry = consume(db, body.token, "link")
    if entry.user_id != user.id or entry.email != user.login:
        raise invalid_link()
    db.add(Mailbox(user_id=user.id, email=entry.email))
    db.execute(
        delete(EmailChallenge).where(
            EmailChallenge.email == entry.email, EmailChallenge.purpose == "link"
        )
    )
    db.commit()
    return {"ok": True}


@router.post("/accounts/forgot", status_code=202)
def forgot(body: MailRequest, request: Request, db=Depends(database)):
    mailbox = db.scalar(select(Mailbox).where(Mailbox.email == body.email))
    if mailbox:
        write_message(db, request, mailbox.email, "reset", body.lang, mailbox.user_id)
    return {"ok": True}


@router.post("/accounts/reset")
def reset(body: NewPassword, db=Depends(database)):
    digest = hashlib.sha256(body.token.encode()).hexdigest()
    owner = (
        select(EmailChallenge.user_id)
        .where(
            EmailChallenge.digest == digest,
            EmailChallenge.purpose == "reset",
            EmailChallenge.expires > now(),
        )
        .scalar_subquery()
    )
    user = db.scalar(select(User).where(User.id == owner).with_for_update())
    if not user:
        raise invalid_link()
    entry = consume(db, body.token, "reset")
    mailbox = db.get(Mailbox, entry.user_id)
    if not mailbox or entry.email != mailbox.email:
        raise invalid_link()
    user.password = password_hash(body.password)
    db.execute(delete(EmailChallenge).where(EmailChallenge.user_id == user.id))
    db.execute(delete(Ticket).where(Ticket.user == user.id))
    log(db, user.org, user.name, "通过验证邮箱重置密码", user.id)
    db.commit()
    return {"ok": True}


@router.post("/inquiries", status_code=201)
def submit_inquiry(body: Contact, db=Depends(database)):
    db.add(Inquiry(**body.model_dump()))
    db.commit()
    return {"ok": True}
