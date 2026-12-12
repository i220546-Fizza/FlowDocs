"""The operator's console: companies, plans and bank-transfer payments.

Operators see account details and totals, never a company's documents.
"""

import calendar
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.modules.audit import service as audit
from app.modules.billing import access
from app.modules.billing.models import PaymentClaim, Plan, PlatformSettings
from app.modules.billing.router import ClaimOut, PlanOut
from app.modules.company.models import Company
from app.modules.identity.deps import Context, current_context
from app.modules.identity.models import User
from app.modules.parties.router import like

router = APIRouter(prefix="/platform", tags=["platform"])


def operator(context: Context = Depends(current_context)) -> Iterator[Session]:
    if not context.user.is_operator:
        raise HTTPException(404, "Not found.")
    if get_settings().is_deployed and not context.user.mfa_enabled:
        raise HTTPException(403, "Turn on two-step sign-in to use the operator console.")
    with SessionLocal(info={"system": True}) as db:
        db.info["operator_id"] = context.user.id
        yield db


class CompanyRow(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    state: str
    plan_id: uuid.UUID | None
    paid_until: datetime | None
    users: int
    created_at: datetime


class CompanyRows(BaseModel):
    items: list[CompanyRow]
    total: int


class Subscription(BaseModel):
    plan_id: uuid.UUID | None
    paid_until: datetime | None


class PlanIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    price: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    period_months: int = Field(ge=1, le=36)
    max_users: int | None = Field(default=None, ge=1)
    max_documents_per_month: int | None = Field(default=None, ge=1)
    active: bool = True


class SettingsData(BaseModel):
    payment_instructions: str = Field(default="", max_length=2000)


class PendingClaim(ClaimOut):
    company_id: uuid.UUID
    company_name: str
    plan_name: str


class Decision(BaseModel):
    note: str = Field(default="", max_length=500)


def row_of(db: Session, company: Company) -> CompanyRow:
    users = db.scalar(
        select(func.count()).select_from(User).where(User.company_id == company.id, User.is_active)
    )
    return CompanyRow(
        id=company.id,
        name=company.name,
        email=company.email,
        state=access.state_of(company),
        plan_id=company.plan_id,
        paid_until=company.paid_until,
        users=users,
        created_at=company.created_at,
    )


def note(db: Session, company_id: uuid.UUID, action: str, **data: object) -> None:
    audit.record(
        db, company_id, db.info["operator_id"], f"operator.{action}", "company", company_id, **data
    )


def find(db: Session, company_id: uuid.UUID) -> Company:
    company = db.get(Company, company_id, with_for_update=True)
    if not company:
        raise HTTPException(404, "Company not found.")
    return company


@router.get("/companies", response_model=CompanyRows, operation_id="platformCompanies")
def companies(
    q: str = Query("", max_length=100),
    page: int = Query(1, ge=1),
    db: Session = Depends(operator),
):
    query = select(Company)
    if q:
        query = query.where(Company.name.ilike(like(q)))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(Company.created_at.desc()).offset((page - 1) * 25).limit(25))
    return CompanyRows(items=[row_of(db, c) for c in rows], total=total)


def change(db: Session, company_id: uuid.UUID, action: str, **values: object) -> CompanyRow:
    company = find(db, company_id)
    for key, value in values.items():
        setattr(company, key, value)
    note(db, company.id, action)
    db.commit()
    db.refresh(company)
    return row_of(db, company)


@router.post(
    "/companies/{company_id}/suspend", response_model=CompanyRow, operation_id="suspendCompany"
)
def suspend(company_id: uuid.UUID, db: Session = Depends(operator)):
    return change(db, company_id, "suspended", suspended_at=datetime.now(UTC))


@router.post(
    "/companies/{company_id}/resume", response_model=CompanyRow, operation_id="resumeCompany"
)
def resume(company_id: uuid.UUID, db: Session = Depends(operator)):
    return change(db, company_id, "resumed", suspended_at=None)


@router.post(
    "/companies/{company_id}/reopen", response_model=CompanyRow, operation_id="reopenCompany"
)
def reopen(company_id: uuid.UUID, db: Session = Depends(operator)):
    return change(db, company_id, "reopened", closed_at=None)


@router.put(
    "/companies/{company_id}/subscription",
    response_model=CompanyRow,
    operation_id="setSubscription",
)
def subscription(company_id: uuid.UUID, body: Subscription, db: Session = Depends(operator)):
    if body.plan_id and not db.get(Plan, body.plan_id):
        raise HTTPException(404, "Plan not found.")
    return change(db, company_id, "subscription_set", **body.model_dump())


@router.get("/plans", response_model=list[PlanOut], operation_id="platformPlans")
def plans(db: Session = Depends(operator)):
    return db.scalars(select(Plan).order_by(Plan.price)).all()


def save_plan(db: Session, plan: Plan, body: PlanIn) -> Plan:
    for key, value in body.model_dump().items():
        setattr(plan, key, value)
    db.add(plan)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "A plan with this name already exists.") from error
    db.refresh(plan)
    return plan


@router.post("/plans", response_model=PlanOut, status_code=201, operation_id="createPlan")
def create_plan(body: PlanIn, db: Session = Depends(operator)):
    return save_plan(db, Plan(), body)


@router.put("/plans/{plan_id}", response_model=PlanOut, operation_id="updatePlan")
def update_plan(plan_id: uuid.UUID, body: PlanIn, db: Session = Depends(operator)):
    plan = db.get(Plan, plan_id)
    if not plan:
        raise HTTPException(404, "Plan not found.")
    return save_plan(db, plan, body)


@router.get("/settings", response_model=SettingsData, operation_id="platformSettings")
def settings(db: Session = Depends(operator)):
    row = db.get(PlatformSettings, 1)
    return SettingsData(payment_instructions=row.payment_instructions if row else "")


@router.put("/settings", response_model=SettingsData, operation_id="savePlatformSettings")
def save_settings(body: SettingsData, db: Session = Depends(operator)):
    row = db.get(PlatformSettings, 1) or PlatformSettings(id=1)
    row.payment_instructions = body.payment_instructions
    db.add(row)
    db.commit()
    return body


@router.get("/claims", response_model=list[PendingClaim], operation_id="platformClaims")
def claims(db: Session = Depends(operator)):
    rows = db.execute(
        select(PaymentClaim, Company.name, Plan.name)
        .join(Company, Company.id == PaymentClaim.company_id)
        .join(Plan, Plan.id == PaymentClaim.plan_id)
        .where(PaymentClaim.status == "pending")
        .order_by(PaymentClaim.created_at)
    )
    return [
        PendingClaim(
            **ClaimOut.model_validate(claim).model_dump(),
            company_id=claim.company_id,
            company_name=company,
            plan_name=plan,
        )
        for claim, company, plan in rows
    ]


def add_months(moment: datetime, months: int) -> datetime:
    index = moment.month - 1 + months
    year, month = moment.year + index // 12, index % 12 + 1
    return moment.replace(
        year=year, month=month, day=min(moment.day, calendar.monthrange(year, month)[1])
    )


def decide(db: Session, claim_id: uuid.UUID, status: str, text: str) -> PaymentClaim:
    claim = db.get(PaymentClaim, claim_id, with_for_update=True)
    if not claim:
        raise HTTPException(404, "Payment not found.")
    if claim.status != "pending":
        raise HTTPException(409, "This payment has already been decided.")
    claim.status, claim.decision_note, claim.decided_at = status, text, datetime.now(UTC)
    note(db, claim.company_id, f"payment_{status}", reference=claim.reference)
    return claim


@router.post("/claims/{claim_id}/approve", response_model=ClaimOut, operation_id="approveClaim")
def approve(claim_id: uuid.UUID, body: Decision, db: Session = Depends(operator)):
    claim = decide(db, claim_id, "approved", body.note)
    company = find(db, claim.company_id)
    plan = db.get_one(Plan, claim.plan_id)
    start = max(datetime.now(UTC), company.paid_until or datetime.now(UTC))
    company.plan_id, company.paid_until = plan.id, add_months(start, plan.period_months)
    db.commit()
    db.refresh(claim)
    return claim


@router.post("/claims/{claim_id}/reject", response_model=ClaimOut, operation_id="rejectClaim")
def reject(claim_id: uuid.UUID, body: Decision, db: Session = Depends(operator)):
    claim = decide(db, claim_id, "rejected", body.note)
    db.commit()
    db.refresh(claim)
    return claim
