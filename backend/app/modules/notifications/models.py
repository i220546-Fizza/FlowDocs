import uuid
from datetime import datetime

from sqlalchemy import Index
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, Record
from app.modules.identity.models import company_fk, same_company_fk


class Notification(Record, Base):
    __tablename__ = "notifications"
    __table_args__ = (same_company_fk("user_id", "users"), Index(None, "user_id", "created_at"))

    company_id: Mapped[uuid.UUID] = company_fk()
    user_id: Mapped[uuid.UUID]
    kind: Mapped[str]
    title: Mapped[str]
    body: Mapped[str] = mapped_column(default="")
    document_id: Mapped[uuid.UUID | None]
    read_at: Mapped[datetime | None]
    pushed_at: Mapped[datetime | None]


class Device(Record, Base):
    """A phone that may receive push notifications."""

    __tablename__ = "devices"
    __table_args__ = (same_company_fk("user_id", "users"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    user_id: Mapped[uuid.UUID] = mapped_column(index=True)
    push_token: Mapped[str] = mapped_column(unique=True)
    platform: Mapped[str]
    session_family: Mapped[uuid.UUID]


class PushOptOut(Base):
    __tablename__ = "push_opt_outs"
    __table_args__ = (same_company_fk("user_id", "users"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    user_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(primary_key=True)
