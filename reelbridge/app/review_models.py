from sqlalchemy import Column, ForeignKey, Integer, String, Text

from .db import Base, Scoped


class ReviewNote(Scoped, Base):
    __tablename__ = "review_notes"

    media = Column(String(64), ForeignKey("media_versions.id"), nullable=False, index=True)
    at_ms = Column(Integer, nullable=False)
    category = Column(String(20), nullable=False)
    text = Column(Text, nullable=False)
    author = Column(String(120), nullable=False)
    resolved_at = Column(Integer)
    resolved_by = Column(String(120))
