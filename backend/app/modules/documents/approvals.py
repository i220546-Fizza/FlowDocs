"""Sending a draft for approval and deciding on it."""

import uuid
from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import select

from app.modules.documents import service
from app.modules.documents.models import Approval, Document
from app.modules.documents.types import KINDS
from app.modules.identity.deps import Context
from app.modules.notifications import service as notifications


def label(document: Document) -> str:
    return f"{KINDS[document.doc_type].title} {document.number or '(draft)'}"


def pending(context: Context, document_id: uuid.UUID) -> Approval | None:
    return context.db.scalar(
        select(Approval).where(Approval.document_id == document_id, Approval.status == "pending")
    )


def close(context: Context, document: Document, status: str, comment: str = "") -> None:
    """Records the decision on an open request and tells whoever asked."""
    request = pending(context, document.id)
    if not request:
        return
    request.status, request.comment = status, comment
    request.decided_by, request.decided_at = context.user.id, datetime.now(UTC)
    if status in ("approved", "rejected") and request.requested_by != context.user.id:
        notifications.notify(
            context.db,
            context.company_id,
            [request.requested_by],
            "approval_decided",
            f"{label(document)} {status}",
            comment or f"Decided by {context.user.name}",
            document.id,
        )


def submit(context: Context, document_id: uuid.UUID, version: int) -> Document:
    document = service.get(context, document_id, lock=True)
    service.require_version(document, version)
    service.require_draft(document)
    document.lifecycle = "pending_approval"
    context.db.add(
        Approval(
            company_id=context.company_id,
            document_id=document.id,
            document_version=document.version,
            requested_by=context.user.id,
        )
    )
    approvers = [
        u for u in notifications.users_with(context.db, "documents.approve") if u != context.user.id
    ]
    notifications.notify(
        context.db,
        context.company_id,
        approvers,
        "approval_requested",
        f"Approval needed: {KINDS[document.doc_type].title}",
        f"{context.user.name} asked for approval of {document.currency} {document.total:,.2f}",
        document.id,
    )
    service.event(context, document, "submitted")
    context.db.commit()
    context.db.refresh(document)
    return document


def reject(context: Context, document_id: uuid.UUID, version: int, comment: str) -> Document:
    document = service.get(context, document_id, lock=True)
    service.require_version(document, version)
    if document.lifecycle != "pending_approval":
        raise HTTPException(409, "This document is not waiting for approval.")
    document.lifecycle = "rejected"
    close(context, document, "rejected", comment)
    service.event(context, document, "rejected", reason=comment)
    context.db.commit()
    context.db.refresh(document)
    return document


def withdraw(context: Context, document_id: uuid.UUID) -> Document:
    document = service.get(context, document_id, lock=True)
    if document.lifecycle != "pending_approval":
        raise HTTPException(409, "This document is not waiting for approval.")
    document.lifecycle = "draft"
    close(context, document, "cancelled")
    service.event(context, document, "withdrawn")
    context.db.commit()
    context.db.refresh(document)
    return document
