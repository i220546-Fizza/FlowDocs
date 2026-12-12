import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, Record
from app.modules.identity.models import company_fk, same_company_fk


class EmailAccount(Base):
    """The mailbox a company sends from. One per company."""

    __tablename__ = "email_accounts"

    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True
    )
    provider: Mapped[str]
    from_email: Mapped[str]
    from_name: Mapped[str] = mapped_column(default="")
    host: Mapped[str] = mapped_column(default="")
    port: Mapped[int] = mapped_column(default=587)
    security: Mapped[str] = mapped_column(default="starttls")
    username: Mapped[str] = mapped_column(default="")
    secret: Mapped[str] = mapped_column(default="")
    """Encrypted SMTP password or Google refresh token."""
    default_cc: Mapped[list[str]] = mapped_column(JSONB, default=list)


class EmailTemplate(Base):
    __tablename__ = "email_templates"

    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True
    )
    doc_type: Mapped[str] = mapped_column(primary_key=True)
    subject: Mapped[str]
    body: Mapped[str]


class EmailLog(Record, Base):
    __tablename__ = "email_logs"
    __table_args__ = (
        UniqueConstraint("company_id", "idempotency_key"),
        same_company_fk("document_id", "documents"),
        same_company_fk("incoming_id", "incoming_documents"),
        Index(None, "status", "next_attempt_at"),
        Index(None, "company_id", "created_at"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    document_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    incoming_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    recipients: Mapped[list[str]] = mapped_column(JSONB)
    cc: Mapped[list[str]] = mapped_column(JSONB, default=list)
    bcc: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    subject: Mapped[str]
    body: Mapped[str]
    status: Mapped[str] = mapped_column(default="queued")
    attempts: Mapped[int] = mapped_column(default=0)
    next_attempt_at: Mapped[datetime]
    sending_since: Mapped[datetime | None]
    sent_at: Mapped[datetime | None]
    error: Mapped[str] = mapped_column(default="")
    message_id: Mapped[str] = mapped_column(default="")
    idempotency_key: Mapped[str]
    created_by: Mapped[uuid.UUID]
