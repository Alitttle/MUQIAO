"""Platform operators are separate principals from customer workspace users."""

from sqlalchemy import Boolean, Column, ForeignKey, Integer, Numeric, String, Text

from .db import Base, Record


class Operator(Record, Base):
    __tablename__ = "ops_operators"
    login = Column(String(100), unique=True, nullable=False)
    password = Column(String(250), nullable=False)
    failed = Column(Integer, default=0, nullable=False)
    retry_after = Column(Integer, default=0, nullable=False)


class OpsSession(Base):
    __tablename__ = "ops_sessions"
    digest = Column(String(64), primary_key=True)
    operator = Column(String(64), ForeignKey("ops_operators.id"), nullable=False)
    expires = Column(Integer, nullable=False)


class OpsSwitch(Base):
    __tablename__ = "ops_switches"
    key = Column(String(80), primary_key=True)
    enabled = Column(Boolean, nullable=False)


class OpsConfig(Base):
    __tablename__ = "ops_config"
    id = Column(Integer, primary_key=True)
    hourly_usd = Column(Numeric(10, 4), nullable=False)
    session_hours = Column(Integer, nullable=False)


class OpsAudit(Record, Base):
    __tablename__ = "ops_audit"
    operator = Column(String(100), nullable=False)
    action = Column(String(100), nullable=False)
    target = Column(String(120), nullable=False)
    reason = Column(Text, nullable=False)
