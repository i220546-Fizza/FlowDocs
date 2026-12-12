import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, Record
from app.modules.identity.models import company_fk


class Plan(Record, Base):
    """Set up by the operator. No prices are built into the product."""

    __tablename__ = "plans"
    __table_args__ = (CheckConstraint("price >= 0 AND period_months > 0", name="valid"),)

    name: Mapped[str] = mapped_column(unique=True)
    price: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    currency: Mapped[str]
    period_months: Mapped[int]
    max_users: Mapped[int | None]
    max_documents_per_month: Mapped[int | None]
    active: Mapped[bool] = mapped_column(default=True)


class PlatformSettings(Base):
    __tablename__ = "platform_settings"

    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    payment_instructions: Mapped[str] = mapped_column(default="")


class PaymentClaim(Record, Base):
    """A company says it has paid by bank transfer. The operator checks and decides."""

    __tablename__ = "billing_claims"
    __table_args__ = (UniqueConstraint("company_id", "id"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("plans.id"))
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    currency: Mapped[str]
    reference: Mapped[str]
    note: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="pending")
    decision_note: Mapped[str] = mapped_column(default="")
    decided_at: Mapped[datetime | None]
