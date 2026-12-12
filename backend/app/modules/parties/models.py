import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, Record
from app.modules.identity.models import company_fk, same_company_fk


class PartyColumns:
    """Customers and vendors record the same details but are kept apart."""

    name: Mapped[str]
    email: Mapped[str] = mapped_column(default="")
    phone: Mapped[str] = mapped_column(default="")
    tax_number: Mapped[str] = mapped_column(default="")
    address: Mapped[str] = mapped_column(default="")
    shipping_address: Mapped[str] = mapped_column(default="")
    city: Mapped[str] = mapped_column(default="")
    country: Mapped[str] = mapped_column(default="")
    notes: Mapped[str] = mapped_column(default="")
    archived_at: Mapped[datetime | None]


class Customer(PartyColumns, Record, Base):
    __tablename__ = "customers"
    __table_args__ = (UniqueConstraint("company_id", "id"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    contacts: Mapped[list["Contact"]] = relationship(
        primaryjoin="Customer.id == foreign(Contact.customer_id)",
        lazy="selectin",
        cascade="all, delete-orphan",
    )


class Vendor(PartyColumns, Record, Base):
    __tablename__ = "vendors"
    __table_args__ = (UniqueConstraint("company_id", "id"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    contacts: Mapped[list["Contact"]] = relationship(
        primaryjoin="Vendor.id == foreign(Contact.vendor_id)",
        lazy="selectin",
        cascade="all, delete-orphan",
        overlaps="contacts",
    )


class Contact(Record, Base):
    """A person at a customer or vendor."""

    __tablename__ = "contacts"
    __table_args__ = (
        same_company_fk("customer_id", "customers"),
        same_company_fk("vendor_id", "vendors"),
        CheckConstraint("num_nonnulls(customer_id, vendor_id) = 1", name="one_party"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    customer_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    vendor_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    name: Mapped[str]
    email: Mapped[str] = mapped_column(default="")
    phone: Mapped[str] = mapped_column(default="")
    job_title: Mapped[str] = mapped_column(default="")
