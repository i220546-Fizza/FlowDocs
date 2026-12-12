"""What a company sees about its own subscription."""

import uuid
from datetime import datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.modules.audit import service as audit
from app.modules.billing import access
from app.modules.billing.models import PaymentClaim, Plan, PlatformSettings
from app.modules.company.models import Company
from app.modules.identity.deps import Context, require

router = APIRouter(prefix="/billing", tags=["billing"])


class PlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    price: Decimal
    currency: str
    period_months: int
    max_users: int | None
    max_documents_per_month: int | None
    active: bool


class ClaimOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    plan_id: uuid.UUID
    amount: Decimal
    currency: str
    reference: str
    note: str
    status: str
    decision_note: str
    created_at: datetime


class BillingOut(BaseModel):
    state: str
    plan_id: uuid.UUID | None
    paid_until: datetime | None
    seats_used: int
    documents_this_month: int
    plans: list[PlanOut]
    payment_instructions: str
    claims: list[ClaimOut]


class ClaimIn(BaseModel):
    plan_id: uuid.UUID
    reference: str = Field(min_length=3, max_length=120)
    note: str = Field(default="", max_length=500)


@router.get("", response_model=BillingOut, operation_id="getBilling")
def billing(context: Context = Depends(require("company.manage"))):
    db = context.db
    company = db.get_one(Company, context.company_id)
    settings = db.get(PlatformSettings, 1)
    return BillingOut(
        state=access.state_of(company),
        plan_id=company.plan_id,
        paid_until=company.paid_until,
        seats_used=access.seats_used(db, company),
        documents_this_month=access.documents_this_month(db, company),
        plans=db.scalars(select(Plan).where(Plan.active).order_by(Plan.price)).all(),
        payment_instructions=settings.payment_instructions if settings else "",
        claims=db.scalars(
            select(PaymentClaim).order_by(PaymentClaim.created_at.desc()).limit(20)
        ).all(),
    )


@router.post("/claims", response_model=ClaimOut, status_code=201, operation_id="createClaim")
def claim(body: ClaimIn, context: Context = Depends(require("company.manage"))):
    db = context.db
    plan = db.get(Plan, body.plan_id)
    if not plan or not plan.active:
        raise HTTPException(404, "Plan not found.")
    if db.scalar(select(PaymentClaim.id).where(PaymentClaim.status == "pending")):
        raise HTTPException(409, "A payment is already waiting to be checked.")
    row = PaymentClaim(
        company_id=context.company_id,
        plan_id=plan.id,
        amount=plan.price,
        currency=plan.currency,
        reference=body.reference,
        note=body.note,
    )
    db.add(row)
    db.flush()
    audit.record(
        db,
        context.company_id,
        context.user.id,
        "billing.payment_reported",
        "payment_claim",
        row.id,
        context.ip,
        reference=body.reference,
    )
    db.commit()
    db.refresh(row)
    return row
