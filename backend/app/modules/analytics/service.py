"""Figures for the dashboard and reports. Money is never added across currencies."""

import uuid
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.modules.documents.models import Document
from app.modules.parties.models import Customer
from app.modules.payments.models import Payment

ZERO = Decimal(0)
AGES = ("current", "days_1_30", "days_31_60", "days_61_90", "over_90")

live_invoice = (Document.doc_type == "invoice") & (Document.lifecycle == "approved")


def months_back(today: date, count: int) -> list[date]:
    """The first day of each of the last `count` months, oldest first."""
    index = today.year * 12 + today.month - 1
    return [date((index - n) // 12, (index - n) % 12 + 1, 1) for n in range(count - 1, -1, -1)]


def monthly(db: Session, currency: str, today: date, count: int = 12):
    months = months_back(today, count)

    def by_month(column, amount, *where):
        month = func.date_trunc("month", column)
        rows = db.execute(
            select(month, func.sum(amount)).where(column >= months[0], *where).group_by(month)
        )
        return {value.date(): total for value, total in rows}

    invoiced = by_month(
        Document.issue_date, Document.total, live_invoice, Document.currency == currency
    )
    credited = by_month(
        Document.issue_date,
        Document.total,
        Document.doc_type == "credit_note",
        Document.lifecycle == "approved",
        Document.currency == currency,
    )
    collected = by_month(
        Payment.paid_on, Payment.amount, Payment.voided_at.is_(None), Payment.currency == currency
    )
    return [
        {
            "month": m,
            "invoiced": invoiced.get(m, ZERO) - credited.get(m, ZERO),
            "collected": collected.get(m, ZERO),
        }
        for m in months
    ]


def invoice_states(db: Session, today: date) -> dict[str, int]:
    """Every approved invoice counted once."""
    state = case(
        (Document.balance <= 0, "paid"),
        (Document.due_date < today, "overdue"),
        (Document.balance < Document.total, "partially_paid"),
        else_="unpaid",
    )
    rows = db.execute(select(state, func.count()).where(live_invoice).group_by(state))
    return {"paid": 0, "partially_paid": 0, "unpaid": 0, "overdue": 0} | dict(rows.all())


def outstanding(db: Session, today: date):
    rows = db.execute(
        select(
            Document.currency,
            func.sum(Document.balance),
            func.coalesce(func.sum(Document.balance).filter(Document.due_date < today), 0),
        )
        .where(live_invoice, Document.balance > 0)
        .group_by(Document.currency)
        .order_by(Document.currency)
    )
    return [{"currency": c, "total": total, "overdue": late} for c, total, late in rows]


def age_of(due: date | None, today: date) -> str:
    if due is None or due >= today:
        return "current"
    days = (today - due).days
    return AGES[1 if days <= 30 else 2 if days <= 60 else 3 if days <= 90 else 4]


def receivables(db: Session, today: date, customer_id: uuid.UUID | None = None):
    """What each customer owes, by how late it is."""
    query = (
        select(Customer.id, Customer.name, Document.currency, Document.due_date, Document.balance)
        .join(Customer, Customer.id == Document.customer_id)
        .where(live_invoice, Document.balance > 0)
    )
    if customer_id:
        query = query.where(Customer.id == customer_id)
    rows: dict[tuple, dict] = {}
    for customer, name, currency, due, balance in db.execute(query):
        row = rows.setdefault(
            (name, customer, currency),
            {"customer_id": customer, "customer_name": name, "currency": currency}
            | {age: ZERO for age in AGES}
            | {"total": ZERO},
        )
        row[age_of(due, today)] += balance
        row["total"] += balance
    return [rows[key] for key in sorted(rows)]


def month_end(start: date) -> date:
    return (start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
