from sqlalchemy import Column, ForeignKey, Integer, String, UniqueConstraint

from .db import Base, Scoped


class Assignment(Scoped, Base):
    __tablename__ = "project_assignments"
    __table_args__ = (UniqueConstraint("project", "member"),)
    project = Column(String(64), ForeignKey("projects.id"), nullable=False)
    member = Column(String(64), ForeignKey("users.id"), nullable=False)
    responsibility = Column(String(24), nullable=False)


class LibraryVersion(Scoped, Base):
    __tablename__ = "project_library_versions"
    __table_args__ = (UniqueConstraint("series", "version"),)
    project = Column(String(64), ForeignKey("projects.id"), nullable=False)
    asset = Column(String(64), ForeignKey("assets.id"), unique=True, nullable=False)
    series = Column(String(64), nullable=False)
    version = Column(Integer, nullable=False)
