"""Verified mailbox ownership, temporary email challenges and local inquiries."""

from sqlalchemy import Column, ForeignKey, Integer, String, Text

from .db import Base, Record, now


class Mailbox(Base):
    __tablename__ = "verified_mailboxes"
    user_id = Column(String(64), ForeignKey("users.id"), primary_key=True)
    email = Column(String(100), nullable=False, unique=True)


class EmailChallenge(Base):
    __tablename__ = "email_challenges"
    digest = Column(String(64), primary_key=True)
    email = Column(String(100), nullable=False, index=True)
    purpose = Column(String(12), nullable=False)
    user_id = Column(String(64), ForeignKey("users.id"))
    created = Column(Integer, nullable=False, default=now)
    expires = Column(Integer, nullable=False)


class Inquiry(Record, Base):
    __tablename__ = "inquiries"
    kind = Column(String(12), nullable=False)
    name = Column(String(120), nullable=False)
    email = Column(String(100), nullable=False)
    message = Column(Text, nullable=False)
