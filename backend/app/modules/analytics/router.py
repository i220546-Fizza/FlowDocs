import csv
import io
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel
from sqlalchemy import func, select

from app.modules.analytics import service
from app.modules.company.models import Company
from app.modules.documents import service as documents
from app.modules.documents.models import Document, DocumentEvent
from app.modules.documents.types import KINDS
from app.modules.identity.deps import Context, require
from app.modules.identity.models import User
from app.modules.messaging.models import EmailLog
from app.modules.workflows.models import Execution

router = APIRouter(tags=["analytics"])


class Counts(BaseModel):
    invoices: int
    quotations: int
    pending_approvals: int


class InvoiceStates(BaseModel):
    paid: int
    partially_paid: int
    unpaid: int
    overdue: int


class Outstanding(BaseModel):
    currency: str
    total: Decimal
    overdue: Decimal


class Month(BaseModel):
    month: date
    invoiced: Decimal
    collected: Decimal


class Money(BaseModel):
    currency: str
    states: InvoiceStates
    outstanding: list[Outstanding]
    months: list[Month]


class Activity(BaseModel):
    document_id: uuid.UUID
    title: str
    action: str
    actor_name: str | None
    created_at: datetime


class Automation(BaseModel):
    succeeded: int
    failed: int
    skipped: int
    pending: int


class Dashboard(BaseModel):
    """Sections the signed-in person may not see are null."""

    counts: Counts | None
    money: Money | None
    activity: list[Activity] | None
    automation: Automation | None
    failed_emails: int | None


class Receivable(BaseModel):
    customer_id: uuid.UUID
    customer_name: str
    currency: str
    current: Decimal
    days_1_30: Decimal
    days_31_60: Decimal
    days_61_90: Decimal
    over_90: Decimal
    total: Decimal


@router.get("/dashboard", response_model=Dashboard, operation_id="getDashboard")
def dashboard(context: Context = Depends(require("documents.view"))):
    db, may = context.db, context.permissions
    today = documents.company_today(db, context.company_id)

    def count(model, *where) -> int:
        return db.scalar(select(func.count()).select_from(model).where(*where))

    live = (Document.archived_at.is_(None), Document.lifecycle != "void")
    counts = Counts(
        invoices=count(Document, Document.doc_type == "invoice", *live),
        quotations=count(Document, Document.doc_type == "quotation", *live),
        pending_approvals=count(Document, Document.lifecycle == "pending_approval"),
    )
    money = None
    if "payments.view" in may:
        currency = db.get_one(Company, context.company_id).currency
        money = Money(
            currency=currency,
            states=service.invoice_states(db, today),
            outstanding=service.outstanding(db, today),
            months=service.monthly(db, currency, today),
        )
    events = db.execute(
        select(DocumentEvent, Document, User.name)
        .join(Document, Document.id == DocumentEvent.document_id)
        .outerjoin(User, User.id == DocumentEvent.actor_id)
        .order_by(DocumentEvent.created_at.desc())
        .limit(8)
    )
    activity = [
        Activity(
            document_id=document.id,
            title=f"{KINDS[document.doc_type].title} {document.number or '(draft)'}",
            action=event.action,
            actor_name=name,
            created_at=event.created_at,
        )
        for event, document, name in events
    ]
    automation = None
    if "workflows.view" in may:
        since = datetime.now(UTC) - timedelta(days=30)
        rows = dict(
            db.execute(
                select(Execution.status, func.count())
                .where(Execution.created_at >= since)
                .group_by(Execution.status)
            ).all()
        )
        automation = Automation(
            **{k: rows.get(k, 0) for k in ("succeeded", "failed", "skipped", "pending")}
        )
    return Dashboard(
        counts=counts,
        money=money,
        activity=activity,
        automation=automation,
        failed_emails=count(EmailLog, EmailLog.status == "failed") if "email.send" in may else None,
    )


def safe_cell(value: object) -> str:
    """Stops spreadsheet programs running a customer name as a formula."""
    text = str(value)
    return f"'{text}" if isinstance(value, str) and text[:1] in "=+-@\t\r" else text


def csv_response(name: str, headers: list[str], rows: list[list[object]]) -> Response:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(headers)
    writer.writerows([[safe_cell(v) for v in row] for row in rows])
    return Response(
        buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}.csv"'},
    )


@router.get("/reports/receivables", response_model=list[Receivable], operation_id="getReceivables")
def receivables(
    customer_id: uuid.UUID | None = None,
    context: Context = Depends(require("payments.view")),
):
    today = documents.company_today(context.db, context.company_id)
    return service.receivables(context.db, today, customer_id)


@router.get("/reports/receivables.csv", operation_id="downloadReceivables")
def receivables_csv(context: Context = Depends(require("payments.view"))):
    today = documents.company_today(context.db, context.company_id)
    columns = ["customer_name", "currency", *service.AGES, "total"]
    rows = service.receivables(context.db, today)
    return csv_response(
        f"receivables-{today}",
        ["Customer", "Currency", "Not due", "1-30", "31-60", "61-90", "Over 90", "Total"],
        [[row[c] for c in columns] for row in rows],
    )


@router.get("/reports/revenue.csv", operation_id="downloadRevenue")
def revenue_csv(
    months: int = Query(12, ge=1, le=60),
    context: Context = Depends(require("payments.view")),
):
    today = documents.company_today(context.db, context.company_id)
    currency = context.db.get_one(Company, context.company_id).currency
    return csv_response(
        f"revenue-{today}",
        ["Month", "Currency", "Invoiced", "Collected"],
        [
            [f"{m['month']:%Y-%m}", currency, m["invoiced"], m["collected"]]
            for m in service.monthly(context.db, currency, today, months)
        ],
    )
