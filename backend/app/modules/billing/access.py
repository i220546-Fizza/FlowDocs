"""Whether a company may use the product, and how much of it."""

from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import func, or_, select, true
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.modules.billing.models import Plan
from app.modules.company.models import Company
from app.modules.documents.models import Document
from app.modules.identity.models import Invitation, User

READ_ONLY = ("lapsed", "suspended")
MESSAGES = {
    "lapsed": "This account is read-only because its subscription has ended.",
    "suspended": "This account is read-only because it has been suspended.",
    "closed": "This company account has been closed.",
}


def state_of(company: Company) -> str:
    """active, trial, lapsed, suspended or closed."""
    settings = get_settings()
    now = datetime.now(UTC)
    if company.closed_at:
        return "closed"
    if company.suspended_at:
        return "suspended"
    if not settings.billing_enabled:
        return "active"
    if company.paid_until and company.paid_until > now:
        return "active"
    if company.created_at + timedelta(days=settings.trial_days) > now:
        return "trial"
    return "lapsed"


def working_companies():
    """SQL for companies whose automations should keep running."""
    settings = get_settings()
    now = datetime.now(UTC)
    paying = or_(
        Company.paid_until > now,
        Company.created_at > now - timedelta(days=settings.trial_days),
    )
    return (
        Company.closed_at.is_(None),
        Company.suspended_at.is_(None),
        paying if settings.billing_enabled else true(),
    )


def ensure_writable(company: Company) -> None:
    state = state_of(company)
    if state in MESSAGES:
        raise HTTPException(402, MESSAGES[state])


def plan_of(db: Session, company: Company) -> Plan | None:
    """Limits apply while a paid plan is current. The trial has none."""
    if not get_settings().billing_enabled or not company.plan_id:
        return None
    if not company.paid_until or company.paid_until <= datetime.now(UTC):
        return None
    return db.get(Plan, company.plan_id)


def seats_used(db: Session, company: Company) -> int:
    users = db.scalar(
        select(func.count()).select_from(User).where(User.company_id == company.id, User.is_active)
    )
    invited = db.scalar(
        select(func.count())
        .select_from(Invitation)
        .where(
            Invitation.company_id == company.id,
            Invitation.accepted_at.is_(None),
            Invitation.expires_at > datetime.now(UTC),
        )
    )
    return users + invited


def documents_this_month(db: Session, company: Company) -> int:
    start = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return db.scalar(
        select(func.count())
        .select_from(Document)
        .where(Document.company_id == company.id, Document.created_at >= start)
    )


def ensure_seat(db: Session, company_id) -> None:
    company = db.get_one(Company, company_id, with_for_update=True)
    plan = plan_of(db, company)
    if plan and plan.max_users is not None and seats_used(db, company) >= plan.max_users:
        raise HTTPException(409, f"Your plan allows {plan.max_users} users.")


def ensure_document_allowance(db: Session, company_id) -> None:
    company = db.get_one(Company, company_id)
    plan = plan_of(db, company)
    limit = plan.max_documents_per_month if plan else None
    if limit is not None and documents_this_month(db, company) >= limit:
        raise HTTPException(409, f"Your plan allows {limit} new documents a month.")
