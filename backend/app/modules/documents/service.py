"""Rules for creating, changing, approving and voiding documents."""

import hashlib
import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.modules.audit import service as audit
from app.modules.billing import access
from app.modules.company.models import Company
from app.modules.documents import money
from app.modules.documents.models import (
    Branding,
    Document,
    DocumentEvent,
    DocumentItem,
    IdempotencyKey,
    NumberFormat,
    NumberSequence,
)
from app.modules.documents.schemas import DocumentIn
from app.modules.documents.types import KINDS
from app.modules.identity.deps import Context
from app.modules.parties.models import Customer, Vendor
from app.modules.workflows import events


def company_today(db: Session, company_id: uuid.UUID) -> date:
    company = db.get_one(Company, company_id)
    return datetime.now(ZoneInfo(company.timezone)).date()


def status_of(document: Document, today: date) -> str:
    """One label for people, derived from the three stored states."""
    if document.lifecycle != "approved":
        return document.lifecycle
    if KINDS[document.doc_type].payable:
        if document.payment == "paid":
            return "paid"
        if document.due_date and document.due_date < today and document.balance > 0:
            return "overdue"
        if document.payment == "partial":
            return "partially_paid"
    return "sent" if document.delivery == "sent" else "approved"


def get(context: Context, document_id: uuid.UUID, lock: bool = False) -> Document:
    document = context.db.get(Document, document_id, with_for_update=lock or None)
    if not document:
        raise HTTPException(404, "Document not found.")
    return document


def event(context: Context, document: Document, action: str, **data: object) -> None:
    context.db.add(
        DocumentEvent(
            company_id=context.company_id,
            document_id=document.id,
            actor_id=context.user.id,
            action=action,
            version=document.version,
            data=data,
        )
    )
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        f"document.{action}",
        "document",
        document.id,
        context.ip,
        doc_type=document.doc_type,
        number=document.number,
    )


def require_draft(document: Document) -> None:
    if document.lifecycle not in ("draft", "rejected"):
        raise HTTPException(409, "Only draft documents can be changed.")


def require_version(document: Document, version: int) -> None:
    if document.version != version:
        raise HTTPException(409, "Someone else changed this document. Reload it and try again.")


def source_of(context: Context, data: DocumentIn) -> Document | None:
    kind = KINDS[data.doc_type]
    if not data.source_id:
        if kind.needs_invoice:
            raise HTTPException(422, f"A {kind.title.lower()} must be created from an invoice.")
        return None
    source = get(context, data.source_id)
    if data.doc_type not in KINDS[source.doc_type].converts_to:
        raise HTTPException(422, "That document cannot be turned into this type.")
    if source.lifecycle in ("void", "rejected"):
        raise HTTPException(409, "The source document is void or rejected.")
    if kind.needs_invoice:
        if source.lifecycle != "approved":
            raise HTTPException(409, "The invoice must be approved first.")
        if data.customer_id != source.customer_id:
            raise HTTPException(422, "The customer must match the invoice.")
    return source


def apply(context: Context, document: Document, data: DocumentIn) -> None:
    """Validates the input against the company's records and copies it onto the document."""
    db, kind = context.db, KINDS[data.doc_type]
    model, wanted, other = (
        (Customer, data.customer_id, data.vendor_id)
        if kind.party == "customer"
        else (Vendor, data.vendor_id, data.customer_id)
    )
    if not wanted or other:
        raise HTTPException(422, f"Choose a {kind.party} for this document.")
    party = db.get(model, wanted)
    if not party:
        raise HTTPException(404, f"{kind.party.title()} not found.")
    if party.archived_at and wanted not in (document.customer_id, document.vendor_id):
        raise HTTPException(409, f"That {kind.party} is archived.")
    if data.due_date and data.due_date < data.issue_date:
        raise HTTPException(422, "The due date is before the issue date.")
    source = source_of(context, data)

    company = db.get_one(Company, context.company_id)
    currency = data.currency or company.currency
    if source and kind.needs_invoice and currency != source.currency:
        raise HTTPException(422, "The currency must match the invoice.")
    terms = data.terms
    if terms is None:
        branding = db.get(Branding, context.company_id)
        terms = branding.default_terms if branding else ""

    totals = money.calculate(data.items, data.discount_percent)
    document.doc_type = data.doc_type
    document.customer_id, document.vendor_id = data.customer_id, data.vendor_id
    document.source_id = data.source_id
    document.issue_date, document.due_date = data.issue_date, data.due_date
    document.currency = currency
    document.reference, document.notes, document.terms = data.reference, data.notes, terms
    document.discount_percent = data.discount_percent
    document.subtotal, document.discount = totals.subtotal, totals.discount
    document.tax, document.total = totals.tax, totals.total
    document.balance = totals.total if kind.payable else Decimal(0)
    document.items = [
        DocumentItem(
            company_id=context.company_id,
            position=position,
            amount=amount,
            **item.model_dump(),
        )
        for position, (item, amount) in enumerate(
            zip(data.items, totals.amounts, strict=True), start=1
        )
    ]


def create(context: Context, data: DocumentIn, idempotency_key: str | None) -> Document:
    db = context.db
    request_hash = hashlib.sha256(data.model_dump_json().encode()).hexdigest()
    document_id = uuid.uuid4()
    if idempotency_key:
        # Claiming the key first makes a simultaneous retry wait for this request.
        claimed = db.execute(
            insert(IdempotencyKey)
            .values(
                company_id=context.company_id,
                key=idempotency_key,
                request_hash=request_hash,
                resource_id=document_id,
            )
            .on_conflict_do_nothing()
            .returning(IdempotencyKey.resource_id)
        ).scalar()
        if not claimed:
            earlier = db.get_one(IdempotencyKey, (context.company_id, idempotency_key))
            if earlier.request_hash != request_hash:
                raise HTTPException(422, "This Idempotency-Key was used for a different request.")
            return get(context, earlier.resource_id)

    access.ensure_document_allowance(db, context.company_id)
    document = Document(id=document_id, company_id=context.company_id, created_by=context.user.id)
    document.version = 1
    apply(context, document, data)
    db.add(document)
    db.flush()
    event(context, document, "created")
    events.emit(db, context.company_id, "document.created", document.id)
    db.commit()
    db.refresh(document)
    return document


def number_prefix(db: Session, company_id: uuid.UUID, doc_type: str) -> str:
    saved = db.get(NumberFormat, (company_id, doc_type))
    return saved.prefix if saved else KINDS[doc_type].prefix


def take_number(context: Context, document: Document) -> str:
    """Gap-free: the counter row stays locked until the approval commits."""
    db, year = context.db, document.issue_date.year
    value = db.execute(
        insert(NumberSequence)
        .values(company_id=context.company_id, doc_type=document.doc_type, year=year, next_value=2)
        .on_conflict_do_update(
            index_elements=["company_id", "doc_type", "year"],
            set_={"next_value": NumberSequence.next_value + 1},
        )
        .returning(NumberSequence.next_value)
    ).scalar_one()
    prefix = number_prefix(db, context.company_id, document.doc_type)
    return f"{prefix}-{year}-{value - 1:04d}"


def credited(db: Session, invoice_id: uuid.UUID) -> Decimal:
    return db.scalar(
        select(func.coalesce(func.sum(Document.total), 0)).where(
            Document.source_id == invoice_id,
            Document.doc_type == "credit_note",
            Document.lifecycle == "approved",
        )
    )


def refresh_balance(context: Context, invoice_id: uuid.UUID) -> None:
    from app.modules.payments.service import paid_on_invoice  # payments builds on this module

    invoice = get(context, invoice_id, lock=True)
    credit = credited(context.db, invoice_id)
    paid = paid_on_invoice(context.db, invoice_id)
    if credit + paid > invoice.total:
        raise HTTPException(409, "Credit notes would be larger than what is still owed.")
    invoice.balance = invoice.total - credit - paid
    if invoice.balance == 0:
        invoice.payment = "paid"
    else:
        invoice.payment = "partial" if paid else "unpaid"


def approve(
    context: Context,
    document_id: uuid.UUID,
    version: int,
    before_commit: Callable[[Document], None] | None = None,
) -> Document:
    from app.modules.documents import approvals  # approvals builds on this module

    document = get(context, document_id, lock=True)
    if document.lifecycle == "approved" and document.version == version:
        return document  # a repeated tap on Approve changes nothing
    require_version(document, version)
    if document.lifecycle not in ("draft", "pending_approval"):
        raise HTTPException(409, "Only drafts and documents awaiting approval can be approved.")
    if KINDS[document.doc_type].priced and document.total <= 0:
        raise HTTPException(409, "A document with a zero total cannot be approved.")
    document.number = take_number(context, document)
    document.lifecycle = "approved"
    document.approved_by, document.approved_at = context.user.id, datetime.now(UTC)
    context.db.flush()
    if document.doc_type == "credit_note":
        refresh_balance(context, document.source_id)
    approvals.close(context, document, "approved")
    events.emit(context.db, context.company_id, "document.approved", document.id)
    event(context, document, "approved", number=document.number, total=str(document.total))
    if before_commit:
        before_commit(document)
    context.db.commit()
    context.db.refresh(document)
    return document


def void(context: Context, document_id: uuid.UUID, reason: str) -> Document:
    """Approved documents keep their number and are never deleted."""
    document = get(context, document_id, lock=True)
    if document.lifecycle != "approved":
        raise HTTPException(409, "Only approved documents can be voided.")
    dependants = context.db.scalar(
        select(Document.id)
        .where(
            Document.source_id == document.id,
            Document.doc_type.in_(["credit_note", "receipt"]),
            Document.lifecycle == "approved",
        )
        .limit(1)
    )
    from app.modules.payments.service import paid_on_invoice

    if paid_on_invoice(context.db, document.id):
        raise HTTPException(409, "Reverse the payments on this invoice first.")
    if dependants:
        raise HTTPException(409, "Void the related credit notes and receipts first.")
    document.lifecycle, document.balance = "void", Decimal(0)
    context.db.flush()
    if document.doc_type == "credit_note":
        refresh_balance(context, document.source_id)
    event(context, document, "voided", reason=reason)
    context.db.commit()
    context.db.refresh(document)
    return document
