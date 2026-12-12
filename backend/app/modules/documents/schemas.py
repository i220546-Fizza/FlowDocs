import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.documents.types import DocType

Quantity = Annotated[Decimal, Field(gt=0, le=Decimal("1000000000"), decimal_places=3)]
Price = Annotated[Decimal, Field(ge=0, le=Decimal("100000000000"), decimal_places=2)]
Percent = Annotated[Decimal, Field(ge=0, le=100, decimal_places=2)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
Long = Annotated[str, Field(max_length=3000)]
Currency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]

Status = Literal[
    "draft",
    "pending_approval",
    "approved",
    "sent",
    "partially_paid",
    "paid",
    "overdue",
    "rejected",
    "void",
]


class ItemIn(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)] = Field(
        max_length=500
    )
    unit: Short = ""
    quantity: Quantity
    unit_price: Price = Decimal(0)
    discount_percent: Percent = Decimal(0)
    tax_percent: Percent = Decimal(0)


class ItemOut(ItemIn):
    amount: Decimal


class PreviewIn(BaseModel):
    items: list[ItemIn] = Field(max_length=200)
    discount_percent: Percent = Decimal(0)


class TotalsOut(BaseModel):
    amounts: list[Decimal]
    subtotal: Decimal
    discount: Decimal
    tax: Decimal
    total: Decimal


class DocumentIn(BaseModel):
    doc_type: DocType
    customer_id: uuid.UUID | None = None
    vendor_id: uuid.UUID | None = None
    source_id: uuid.UUID | None = None
    issue_date: date
    due_date: date | None = None
    currency: Currency | None = None
    reference: Short = ""
    discount_percent: Percent = Decimal(0)
    notes: Long = ""
    terms: Long | None = None
    items: list[ItemIn] = Field(min_length=1, max_length=200)


class DocumentUpdate(DocumentIn):
    version: int
    """The version being edited. A stale value is refused."""


class DocumentSummary(BaseModel):
    id: uuid.UUID
    doc_type: DocType
    number: str | None
    party_name: str
    issue_date: date
    due_date: date | None
    currency: str
    total: Decimal
    balance: Decimal
    status: Status
    archived_at: datetime | None


class DocumentOut(DocumentSummary):
    customer_id: uuid.UUID | None
    vendor_id: uuid.UUID | None
    source_id: uuid.UUID | None
    source_number: str | None
    reference: str
    discount_percent: Decimal
    subtotal: Decimal
    discount: Decimal
    tax: Decimal
    notes: str
    terms: str
    version: int
    lifecycle: str
    delivery: str
    payment: str
    approved_at: datetime | None
    items: list[ItemOut]
    converts_to: list[DocType]
    email_notice: str = ""
    """Set by approve and send when the document could not be queued for email."""


class DocumentPage(BaseModel):
    items: list[DocumentSummary]
    total: int


class Version(BaseModel):
    version: int


class RejectIn(Version):
    comment: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class Convert(BaseModel):
    doc_type: DocType


class VoidIn(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class EventOut(BaseModel):
    action: str
    version: int
    actor_name: str | None
    data: dict[str, Any]
    created_at: datetime


class PdfLink(BaseModel):
    url: str
    expires_in: int


class TaxRateIn(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    rate: Percent
    is_default: bool = False


class TaxRateOut(TaxRateIn):
    id: uuid.UUID


class BrandingIn(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    accent_color: Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")] = "#556B2F"
    payment_instructions: Long = ""
    default_terms: Long = ""
    footer: Short = ""


class BrandingOut(BrandingIn):
    has_logo: bool
    has_signature: bool


class NumberFormatData(BaseModel):
    doc_type: DocType
    prefix: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{1,10}$")]
