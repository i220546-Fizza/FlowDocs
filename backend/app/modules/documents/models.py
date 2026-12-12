import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, Numeric, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, Record
from app.modules.identity.models import company_fk, same_company_fk

Money = Numeric(18, 2)
Quantity = Numeric(18, 3)
Percent = Numeric(5, 2)


def restricted_fk(column: str, table: str):
    """Same-company reference that also stops the target being deleted."""
    constraint = same_company_fk(column, table)
    constraint.ondelete = "RESTRICT"
    return constraint


class TaxRate(Record, Base):
    __tablename__ = "tax_rates"
    __table_args__ = (UniqueConstraint("company_id", "id"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    name: Mapped[str]
    rate: Mapped[Decimal] = mapped_column(Percent)
    is_default: Mapped[bool] = mapped_column(default=False)
    archived_at: Mapped[datetime | None]


class Branding(Base):
    __tablename__ = "branding"
    __table_args__ = (
        restricted_fk("logo_file_id", "files"),
        restricted_fk("signature_file_id", "files"),
    )

    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True
    )
    logo_file_id: Mapped[uuid.UUID | None]
    signature_file_id: Mapped[uuid.UUID | None]
    accent_color: Mapped[str] = mapped_column(default="#556B2F")
    payment_instructions: Mapped[str] = mapped_column(default="")
    default_terms: Mapped[str] = mapped_column(default="")
    footer: Mapped[str] = mapped_column(default="")


class NumberSequence(Base):
    """One counter per document type and year. Locked while a number is taken."""

    __tablename__ = "number_sequences"

    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True
    )
    doc_type: Mapped[str] = mapped_column(primary_key=True)
    year: Mapped[int] = mapped_column(primary_key=True)
    next_value: Mapped[int] = mapped_column(default=1)


class NumberFormat(Base):
    __tablename__ = "number_formats"

    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True
    )
    doc_type: Mapped[str] = mapped_column(primary_key=True)
    prefix: Mapped[str]


class Document(Record, Base):
    __tablename__ = "documents"
    __table_args__ = (
        UniqueConstraint("company_id", "id"),
        restricted_fk("customer_id", "customers"),
        restricted_fk("vendor_id", "vendors"),
        restricted_fk("source_id", "documents"),
        CheckConstraint("num_nonnulls(customer_id, vendor_id) = 1", name="one_party"),
        Index(
            "uq_documents_number",
            "company_id",
            "doc_type",
            "number",
            unique=True,
            postgresql_where=text("number IS NOT NULL"),
        ),
        Index(None, "company_id", "doc_type", "issue_date"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    doc_type: Mapped[str]
    number: Mapped[str | None]
    customer_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    vendor_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    source_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    lifecycle: Mapped[str] = mapped_column(default="draft")
    delivery: Mapped[str] = mapped_column(default="not_sent")
    payment: Mapped[str] = mapped_column(default="unpaid")
    issue_date: Mapped[date]
    due_date: Mapped[date | None]
    currency: Mapped[str]
    reference: Mapped[str] = mapped_column(default="")
    discount_percent: Mapped[Decimal] = mapped_column(Percent, default=Decimal(0))
    subtotal: Mapped[Decimal] = mapped_column(Money, default=Decimal(0))
    discount: Mapped[Decimal] = mapped_column(Money, default=Decimal(0))
    tax: Mapped[Decimal] = mapped_column(Money, default=Decimal(0))
    total: Mapped[Decimal] = mapped_column(Money, default=Decimal(0))
    balance: Mapped[Decimal] = mapped_column(Money, default=Decimal(0))
    notes: Mapped[str] = mapped_column(default="")
    terms: Mapped[str] = mapped_column(default="")
    version: Mapped[int] = mapped_column(default=1)
    created_by: Mapped[uuid.UUID]
    approved_by: Mapped[uuid.UUID | None]
    approved_at: Mapped[datetime | None]
    archived_at: Mapped[datetime | None]

    items: Mapped[list["DocumentItem"]] = relationship(
        order_by="DocumentItem.position", lazy="selectin", cascade="all, delete-orphan"
    )


class DocumentItem(Record, Base):
    __tablename__ = "document_items"
    __table_args__ = (same_company_fk("document_id", "documents"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    document_id: Mapped[uuid.UUID] = mapped_column(index=True)
    position: Mapped[int]
    description: Mapped[str]
    unit: Mapped[str] = mapped_column(default="")
    quantity: Mapped[Decimal] = mapped_column(Quantity)
    unit_price: Mapped[Decimal] = mapped_column(Money)
    discount_percent: Mapped[Decimal] = mapped_column(Percent, default=Decimal(0))
    tax_percent: Mapped[Decimal] = mapped_column(Percent, default=Decimal(0))
    amount: Mapped[Decimal] = mapped_column(Money)


class DocumentEvent(Base):
    """History of a document. Append-only."""

    __tablename__ = "document_events"
    __table_args__ = (same_company_fk("document_id", "documents"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID] = company_fk()
    document_id: Mapped[uuid.UUID] = mapped_column(index=True)
    actor_id: Mapped[uuid.UUID | None]
    action: Mapped[str]
    version: Mapped[int]
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(server_default=func.clock_timestamp())


class Approval(Record, Base):
    """One request to approve one version of a document."""

    __tablename__ = "approvals"
    __table_args__ = (
        same_company_fk("document_id", "documents"),
        Index(
            "uq_approvals_pending",
            "document_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
        ),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    document_id: Mapped[uuid.UUID] = mapped_column(index=True)
    document_version: Mapped[int]
    status: Mapped[str] = mapped_column(default="pending")
    requested_by: Mapped[uuid.UUID]
    decided_by: Mapped[uuid.UUID | None]
    decided_at: Mapped[datetime | None]
    comment: Mapped[str] = mapped_column(default="")


class IdempotencyKey(Base):
    """A repeated create request returns the first result."""

    __tablename__ = "idempotency_keys"

    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True
    )
    key: Mapped[str] = mapped_column(primary_key=True)
    request_hash: Mapped[str]
    resource_id: Mapped[uuid.UUID]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
