import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, Record


class Company(Record, Base):
    __tablename__ = "companies"

    name: Mapped[str]
    legal_name: Mapped[str] = mapped_column(default="")
    tax_number: Mapped[str] = mapped_column(default="")
    email: Mapped[str] = mapped_column(default="")
    phone: Mapped[str] = mapped_column(default="")
    address: Mapped[str] = mapped_column(default="")
    city: Mapped[str] = mapped_column(default="")
    country: Mapped[str] = mapped_column(default="Pakistan")
    currency: Mapped[str] = mapped_column(default="PKR")
    timezone: Mapped[str] = mapped_column(default="Asia/Karachi")
    plan_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("plans.id"))
    paid_until: Mapped[datetime | None]
    suspended_at: Mapped[datetime | None]
    closed_at: Mapped[datetime | None]
    # When invoices and quotations need approval, and whether approving emails them.
    invoice_needs_approval: Mapped[bool] = mapped_column(server_default=text("true"))
    quotation_needs_approval: Mapped[bool] = mapped_column(server_default=text("true"))
    invoice_auto_send: Mapped[bool] = mapped_column(server_default=text("true"))
    quotation_auto_send: Mapped[bool] = mapped_column(server_default=text("false"))
