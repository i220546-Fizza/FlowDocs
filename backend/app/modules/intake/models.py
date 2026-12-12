import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import ForeignKey, Index, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, Record
from app.modules.documents.models import restricted_fk
from app.modules.identity.models import company_fk


class IncomingDocument(Record, Base):
    """A file received from outside, what was read from it, and what a person confirmed."""

    __tablename__ = "incoming_documents"
    __table_args__ = (
        UniqueConstraint("company_id", "id"),
        restricted_fk("file_id", "files"),
        restricted_fk("vendor_id", "vendors"),
        Index(None, "company_id", "created_at"),
        Index(None, "company_id", "sha256"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    file_id: Mapped[uuid.UUID]
    filename: Mapped[str]
    sha256: Mapped[str]
    source: Mapped[str]
    sender: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="processing")
    kind: Mapped[str] = mapped_column(default="other")
    vendor_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    text: Mapped[str] = mapped_column(default="")
    error: Mapped[str] = mapped_column(default="")
    uploaded_by: Mapped[uuid.UUID | None]
    reviewed_by: Mapped[uuid.UUID | None]
    reviewed_at: Mapped[datetime | None]


class InboundAddress(Base):
    """The secret a mail provider presents when it delivers a company's mail."""

    __tablename__ = "inbound_addresses"

    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True
    )
    token_hash: Mapped[str] = mapped_column(unique=True)
