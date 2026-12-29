"""Persistent workspace, production inputs and immutable version records."""

import os
import secrets
import time
from pathlib import Path

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    event,
    true,
)
from sqlalchemy.orm import DeclarativeBase, sessionmaker

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("REEL_DATA", ROOT / ".local-data")).resolve()
DATA.mkdir(parents=True, exist_ok=True)
DB_URL = os.environ.get("REEL_DATABASE_URL") or f"sqlite:///{(DATA / 'studio.db').as_posix()}"
engine = create_engine(
    DB_URL,
    connect_args={"check_same_thread": False, "timeout": 30} if DB_URL.startswith("sqlite") else {},
    pool_pre_ping=True,
)
if engine.dialect.name == "sqlite":

    @event.listens_for(engine, "connect")
    def configure_sqlite(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")


Session = sessionmaker(engine, expire_on_commit=False)


def uid():
    return secrets.token_hex(12)


def now():
    return int(time.time())


class Base(DeclarativeBase):
    pass


class Record:
    id = Column(String(64), primary_key=True, default=uid)
    created = Column(Integer, nullable=False, default=now)


class Scoped(Record):
    org = Column(String(64), ForeignKey("organizations.id"), nullable=False, index=True)


class Org(Record, Base):
    __tablename__ = "organizations"
    name = Column(String(120), nullable=False)
    active = Column(Boolean, server_default=true(), nullable=False)


class User(Scoped, Base):
    __tablename__ = "users"
    name = Column(String(120), nullable=False)
    login = Column(String(120), unique=True)
    password = Column(String(250))
    role = Column(String(20), nullable=False, default="Owner")
    active = Column(Boolean, server_default=true(), nullable=False)


class Ticket(Base):
    __tablename__ = "sessions"
    id = Column(String(64), primary_key=True)
    user = Column(String(64), ForeignKey("users.id"), nullable=False)
    expires = Column(Integer, nullable=False)


class Project(Scoped, Base):
    __tablename__ = "projects"
    name = Column(String(140), nullable=False)
    context = Column(Text, default="", nullable=False)
    locales = Column(JSON, nullable=False)
    source = Column(String(32), default="", nullable=False)
    glossary = Column(Text, default="", nullable=False)
    voices = Column(JSON, default=dict, nullable=False)
    archived = Column(Boolean, default=False, nullable=False)


class Asset(Scoped, Base):
    __tablename__ = "assets"
    project = Column(String(64), ForeignKey("projects.id"), nullable=False, index=True)
    key = Column(String(220), nullable=False)
    name = Column(String(180), nullable=False)
    kind = Column(String(24), nullable=False)
    mime = Column(String(90), nullable=False)
    size = Column(Integer, nullable=False)
    digest = Column(String(64), nullable=False)
    meta = Column(JSON, default=dict, nullable=False)


class Episode(Scoped, Base):
    __tablename__ = "episodes"
    __table_args__ = (UniqueConstraint("project", "number"),)
    project = Column(String(64), ForeignKey("projects.id"), nullable=False, index=True)
    number = Column(Integer, nullable=False)
    title = Column(String(160), nullable=False)
    original = Column(String(64), ForeignKey("assets.id"), nullable=False)
    poster = Column(String(64), ForeignKey("assets.id"))
    state = Column(String(20), default="inspecting", nullable=False)
    source = Column(String(32), default="", nullable=False)
    detection = Column(JSON, default=dict, nullable=False)
    transcript = Column(JSON, default=list, nullable=False)


class Localization(Scoped, Base):
    __tablename__ = "localizations"
    __table_args__ = (UniqueConstraint("episode", "locale"),)
    episode = Column(String(64), ForeignKey("episodes.id"), nullable=False, index=True)
    locale = Column(String(12), nullable=False)


class InputReview:
    reviewer = Column(String(120))
    return_reason = Column(Text)


class Revision(InputReview, Scoped, Base):
    __tablename__ = "subtitle_versions"
    __table_args__ = (UniqueConstraint("loc", "number"),)
    loc = Column(String(64), ForeignKey("localizations.id"), nullable=False, index=True)
    number = Column(Integer, nullable=False)
    language = Column(String(32), nullable=False)
    segments = Column(JSON, nullable=False)
    author = Column(String(120), nullable=False)
    origin = Column(String(80), nullable=False)
    review = Column(String(20), default="draft", nullable=False)


class Take(InputReview, Scoped, Base):
    __tablename__ = "dubbing_takes"
    revision = Column(String(64), ForeignKey("subtitle_versions.id"), nullable=False, index=True)
    cue = Column(String(64), nullable=False)
    asset = Column(String(64), ForeignKey("assets.id"), nullable=False)
    mode = Column(String(20), nullable=False)
    voice = Column(String(100), nullable=False)
    approved = Column(Boolean, default=False, nullable=False)


class Job(Scoped, Base):
    __tablename__ = "jobs"
    __table_args__ = (UniqueConstraint("org", "dedupe"),)
    episode = Column(String(64), ForeignKey("episodes.id"), nullable=False, index=True)
    loc = Column(String(64), ForeignKey("localizations.id"))
    actor = Column(String(120), nullable=False)
    kind = Column(String(24), nullable=False)
    state = Column(String(20), default="queued", nullable=False, index=True)
    dedupe = Column(String(128), nullable=False)
    payload = Column(JSON, nullable=False)
    result = Column(JSON, default=dict, nullable=False)
    error = Column(Text, default="", nullable=False)
    attempts = Column(Integer, default=0, nullable=False)
    attempt_token = Column(String(64))
    started = Column(Integer)
    finished = Column(Integer)
    elapsed = Column(Float)
    provider = Column(String(100))


class Media(Scoped, Base):
    __tablename__ = "media_versions"
    __table_args__ = (UniqueConstraint("loc", "number"),)
    loc = Column(String(64), ForeignKey("localizations.id"), nullable=False, index=True)
    revision = Column(String(64), ForeignKey("subtitle_versions.id"), nullable=False)
    asset = Column(String(64), ForeignKey("assets.id"), nullable=False)
    job = Column(String(64), ForeignKey("jobs.id"), nullable=False, unique=True)
    number = Column(Integer, nullable=False)
    manifest = Column(JSON, nullable=False)
    review = Column(String(20), default="pending", nullable=False)
    comment = Column(Text, default="", nullable=False)


class ChannelAccount(Scoped, Base):
    __tablename__ = "channel_accounts"
    __table_args__ = (UniqueConstraint("org", "platform", "account", name="uq_channel_identity"),)
    platform = Column(String(32), nullable=False)
    account = Column(String(120), nullable=False)


class Publication(Scoped, Base):
    __tablename__ = "publications"
    channel_id = Column(String(64), ForeignKey("channel_accounts.id"))
    scheduled_at = Column(BigInteger)
    media = Column(String(64), ForeignKey("media_versions.id"), nullable=False, index=True)
    cover = Column(String(64), ForeignKey("assets.id"))
    platform = Column(String(32), nullable=False)
    account = Column(String(120), nullable=False)
    title = Column(String(180), nullable=False)
    description = Column(Text, nullable=False)
    tags = Column(String(500), nullable=False)
    status = Column(String(32), nullable=False, default="ready")
    url = Column(String(1500), nullable=False, default="")


class Audit(Scoped, Base):
    __tablename__ = "audit_log"
    actor = Column(String(120), nullable=False)
    action = Column(String(120), nullable=False)
    resource = Column(String(64), nullable=False)
    note = Column(Text, default="", nullable=False)


def log(db, org, actor, action, resource, note=""):
    db.add(Audit(org=org, actor=actor, action=action, resource=resource, note=note))


def fields(row, names):
    return {name: getattr(row, name) for name in names.split()}


# Register the review table for schema comparison and all startup paths.
from . import review_models as review_models  # noqa: E402
from . import account_models as account_models  # noqa: E402
from . import project_models as project_models  # noqa: E402
from . import ops_models as ops_models  # noqa: E402
