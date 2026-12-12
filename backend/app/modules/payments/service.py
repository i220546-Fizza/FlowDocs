"""Recording money against invoices and keeping their balances right."""

import hashlib
import uuid
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.audit import service as audit
from app.modules.documents import service as documents
from app.modules.documents.models import Document
from app.modules.identity.deps import Context
from app.modules.parties.models import Customer
from app.modules.payments.models import Allocation, Payment


def paid_on_invoice(db: Session, invoice_id: uuid.UUID) -> Decimal:
    return db.scalar(
        select(func.coalesce(func.sum(Allocation.amount), 0))
        .join(Payment, Payment.id == Allocation.payment_id)
        .where(Allocation.document_id == invoice_id, Payment.voided_at.is_(None))
    )


def lock_invoices(context: Context, ids: list[uuid.UUID]) -> dict[uuid.UUID, Document]:
    # Always in the same order, so two payments cannot block each other for ever.
    return {i: documents.get(context, i, lock=True) for i in sorted(ids)}


def record(context: Context, data, idempotency_key: str) -> Payment:
    db = context.db
    request_hash = hashlib.sha256(data.model_dump_json().encode()).hexdigest()
    invoices = lock_invoices(context, [a.document_id for a in data.allocations])
    # Checked after the locks, so a simultaneous retry sees the first one's result.
    earlier = db.scalar(select(Payment).where(Payment.idempotency_key == idempotency_key))
    if earlier:
        if earlier.request_hash != request_hash:
            raise HTTPException(422, "This Idempotency-Key was used for a different request.")
        return earlier

    customer = db.get(Customer, data.customer_id)
    if not customer:
        raise HTTPException(404, "Customer not found.")
    currencies = set()
    for allocation in data.allocations:
        invoice = invoices[allocation.document_id]
        if invoice.doc_type != "invoice" or invoice.lifecycle != "approved":
            raise HTTPException(409, "Payments can only be recorded against approved invoices.")
        if invoice.customer_id != customer.id:
            raise HTTPException(422, "Every invoice must belong to the same customer.")
        if allocation.amount > invoice.balance:
            raise HTTPException(
                409, f"{invoice.number} only has {invoice.balance:,.2f} outstanding."
            )
        currencies.add(invoice.currency)
    if len(currencies) > 1:
        raise HTTPException(422, "Record different currencies as separate payments.")

    payment = Payment(
        company_id=context.company_id,
        customer_id=customer.id,
        paid_on=data.paid_on,
        amount=sum((a.amount for a in data.allocations), Decimal(0)),
        currency=currencies.pop(),
        method=data.method,
        reference=data.reference,
        notes=data.notes,
        created_by=context.user.id,
        idempotency_key=idempotency_key,
        request_hash=request_hash,
        allocations=[
            Allocation(company_id=context.company_id, **a.model_dump()) for a in data.allocations
        ],
    )
    db.add(payment)
    db.flush()
    for invoice_id, invoice in invoices.items():
        documents.refresh_balance(context, invoice_id)
        amount = next(a.amount for a in data.allocations if a.document_id == invoice_id)
        documents.event(context, invoice, "payment recorded", amount=str(amount))
    audit.record(
        db,
        context.company_id,
        context.user.id,
        "payment.recorded",
        "payment",
        payment.id,
        context.ip,
        amount=str(payment.amount),
        currency=payment.currency,
    )
    db.commit()
    db.refresh(payment)
    return payment


def void(context: Context, payment_id: uuid.UUID, reason: str) -> Payment:
    db = context.db
    payment = db.get(Payment, payment_id, with_for_update=True)
    if not payment:
        raise HTTPException(404, "Payment not found.")
    if payment.voided_at:
        raise HTTPException(409, "This payment was already reversed.")
    invoices = lock_invoices(context, [a.document_id for a in payment.allocations])
    payment.voided_at, payment.void_reason = datetime.now(UTC), reason
    db.flush()
    for invoice_id, invoice in invoices.items():
        documents.refresh_balance(context, invoice_id)
        documents.event(context, invoice, "payment reversed", reason=reason)
    audit.record(
        db,
        context.company_id,
        context.user.id,
        "payment.reversed",
        "payment",
        payment.id,
        context.ip,
        reason=reason,
    )
    db.commit()
    db.refresh(payment)
    return payment
