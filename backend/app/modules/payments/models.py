import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, Index, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, Record
from app.modules.documents.models import Money, restricted_fk
from app.modules.identity.models import company_fk, same_company_fk


class Payment(Record, Base):
    """Money received from a customer. Never deleted: a mistake is reversed."""

    __tablename__ = "payments"
    __table_args__ = (
        UniqueConstraint("company_id", "id"),
        UniqueConstraint("company_id", "idempotency_key"),
        restricted_fk("customer_id", "customers"),
        CheckConstraint("amount > 0", name="positive"),
        Index(None, "company_id", "paid_on"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    customer_id: Mapped[uuid.UUID] = mapped_column(index=True)
    paid_on: Mapped[date]
    amount: Mapped[Decimal] = mapped_column(Money)
    currency: Mapped[str]
    method: Mapped[str]
    reference: Mapped[str] = mapped_column(default="")
    notes: Mapped[str] = mapped_column(default="")
    created_by: Mapped[uuid.UUID]
    voided_at: Mapped[datetime | None]
    void_reason: Mapped[str] = mapped_column(default="")
    idempotency_key: Mapped[str]
    request_hash: Mapped[str]

    allocations: Mapped[list["Allocation"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan"
    )


class Allocation(Record, Base):
    """How much of a payment settles which invoice."""

    __tablename__ = "payment_allocations"
    __table_args__ = (
        same_company_fk("payment_id", "payments"),
        restricted_fk("document_id", "documents"),
        UniqueConstraint("payment_id", "document_id"),
        CheckConstraint("amount > 0", name="positive"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    payment_id: Mapped[uuid.UUID]
    document_id: Mapped[uuid.UUID] = mapped_column(index=True)
    amount: Mapped[Decimal] = mapped_column(Money)
