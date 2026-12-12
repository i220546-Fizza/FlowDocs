import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select

from app.modules.documents.models import Document
from app.modules.identity.deps import Context, require
from app.modules.parties.models import Customer
from app.modules.payments import service
from app.modules.payments.models import Allocation, Payment

router = APIRouter(prefix="/payments", tags=["payments"])

Method = Literal["bank_transfer", "cash", "cheque", "card", "online", "other"]
Amount = Annotated[Decimal, Field(gt=0, max_digits=16, decimal_places=2)]


class AllocationIn(BaseModel):
    document_id: uuid.UUID
    amount: Amount


class PaymentIn(BaseModel):
    customer_id: uuid.UUID
    paid_on: date
    method: Method
    reference: str = Field("", max_length=120)
    notes: str = Field("", max_length=1000)
    allocations: list[AllocationIn] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def once_each(self):
        if len({a.document_id for a in self.allocations}) != len(self.allocations):
            raise ValueError("Each invoice can appear only once.")
        return self


class ReverseIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class AllocationOut(BaseModel):
    document_id: uuid.UUID
    number: str
    amount: Decimal


class PaymentOut(BaseModel):
    id: uuid.UUID
    customer_id: uuid.UUID
    customer_name: str
    paid_on: date
    amount: Decimal
    currency: str
    method: Method
    reference: str
    notes: str
    voided_at: datetime | None
    void_reason: str
    allocations: list[AllocationOut]


class PaymentPage(BaseModel):
    items: list[PaymentOut]
    total: int


def out(context: Context, payment: Payment) -> PaymentOut:
    db = context.db
    return PaymentOut(
        id=payment.id,
        customer_id=payment.customer_id,
        customer_name=db.get_one(Customer, payment.customer_id).name,
        paid_on=payment.paid_on,
        amount=payment.amount,
        currency=payment.currency,
        method=payment.method,
        reference=payment.reference,
        notes=payment.notes,
        voided_at=payment.voided_at,
        void_reason=payment.void_reason,
        allocations=[
            AllocationOut(
                document_id=a.document_id,
                number=db.get_one(Document, a.document_id).number,
                amount=a.amount,
            )
            for a in payment.allocations
        ],
    )


@router.get("", response_model=PaymentPage, operation_id="listPayments")
def list_payments(
    customer_id: uuid.UUID | None = None,
    document_id: uuid.UUID | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    context: Context = Depends(require("payments.view")),
):
    query = select(Payment)
    if customer_id:
        query = query.where(Payment.customer_id == customer_id)
    if document_id:
        query = query.where(
            Payment.id.in_(
                select(Allocation.payment_id).where(Allocation.document_id == document_id)
            )
        )
    total = context.db.scalar(select(func.count()).select_from(query.subquery()))
    rows = context.db.scalars(
        query.order_by(Payment.paid_on.desc(), Payment.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return PaymentPage(items=[out(context, p) for p in rows], total=total or 0)


@router.post("", response_model=PaymentOut, status_code=201, operation_id="recordPayment")
def record(
    body: PaymentIn,
    idempotency_key: Annotated[str, Header(min_length=8, max_length=100)],
    context: Context = Depends(require("payments.manage")),
):
    return out(context, service.record(context, body, idempotency_key))


@router.post("/{payment_id}/void", response_model=PaymentOut, operation_id="reversePayment")
def reverse(
    payment_id: uuid.UUID,
    body: ReverseIn,
    context: Context = Depends(require("payments.manage")),
):
    return out(context, service.void(context, payment_id, body.reason))
