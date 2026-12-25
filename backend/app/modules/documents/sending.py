"""Emailing a document to its customer, and approving it in the same step."""

import uuid
from datetime import UTC, datetime

from fastapi import HTTPException

from app.modules.company.models import Company
from app.modules.documents import pdf_source, service
from app.modules.documents.models import Document
from app.modules.documents.types import KINDS
from app.modules.identity.deps import Context
from app.modules.messaging import service as messaging
from app.modules.messaging.models import EmailAccount, EmailLog

SENDABLE = ("invoice", "quotation")
NO_ACCOUNT = "No sending email account is set up."


def rule(context: Context, doc_type: str, name: str) -> bool:
    """A company's choice for invoices or quotations: needs_approval or auto_send."""
    return getattr(context.db.get_one(Company, context.company_id), f"{doc_type}_{name}")


def queue(context: Context, document: Document) -> tuple[uuid.UUID | None, str]:
    """Adds the email to the current transaction. Returns (email to deliver, problem)."""
    party = pdf_source.party_of(context.db, document)
    if not party.email:
        problem = f"{party.name} has no email address."
        service.event(context, document, "email failed", error=problem)
        return None, f"Not emailed: {problem}"
    account = context.db.get(EmailAccount, context.company_id)
    subject, body = messaging.draft_for(context.db, document, party)
    log = EmailLog(
        id=uuid.uuid4(),
        company_id=context.company_id,
        document_id=document.id,
        recipients=[party.email],
        cc=list(account.default_cc) if account else [],
        bcc=[],
        subject=subject,
        body=body,
        next_attempt_at=datetime.now(UTC),
        # One automatic email for each version of a document, however often this is repeated.
        idempotency_key=f"auto:{document.id}:{document.version}",
        created_by=context.user.id,
    )
    context.db.add(log)
    if not account:
        # Kept as a failed email so that it can be retried once an account exists.
        log.status, log.error = "failed", NO_ACCOUNT
        document.delivery = "failed"
        service.event(context, document, "email failed", error=NO_ACCOUNT)
        return None, f"Not emailed: {NO_ACCOUNT}"
    service.event(context, document, "email queued", to=[party.email])
    return log.id, ""


def approve(
    context: Context, document_id: uuid.UUID, version: int, send: bool = False
) -> tuple[Document, uuid.UUID | None, str]:
    """Approves, and emails when asked to or when the company sends on approval."""
    outcome: tuple[uuid.UUID | None, str] = (None, "")

    def before_commit(document: Document) -> None:
        nonlocal outcome
        automatic = document.doc_type in SENDABLE and rule(context, document.doc_type, "auto_send")
        if send or automatic:
            outcome = queue(context, document)

    document = service.approve(context, document_id, version, before_commit)
    return document, *outcome


def send(
    context: Context, document_id: uuid.UUID, version: int
) -> tuple[Document, uuid.UUID | None, str]:
    """The explicit Send action on a document that has not been approved yet."""
    document = service.get(context, document_id, lock=True)
    service.require_version(document, version)
    kind = KINDS[document.doc_type].title.lower()
    if document.doc_type not in SENDABLE:
        raise HTTPException(409, f"A {kind} cannot be sent this way.")
    needed = rule(context, document.doc_type, "needs_approval")
    if ("documents.approve" if needed else "documents.manage") not in context.permissions:
        raise HTTPException(403, f"This {kind} needs approval before it can be sent.")
    if document.lifecycle not in ("draft", "pending_approval"):
        raise HTTPException(
            409, "Only drafts and documents awaiting approval can be sent this way."
        )
    if document.lifecycle == "pending_approval" and "documents.approve" not in context.permissions:
        raise HTTPException(403, f"This {kind} is waiting for approval.")
    # Checked first, so that a document that cannot be emailed stays a draft.
    party = pdf_source.party_of(context.db, document)
    if not party.email:
        raise HTTPException(409, f"Add an email address for {party.name} first.")
    if not context.db.get(EmailAccount, context.company_id):
        raise HTTPException(409, "Set up a sending email account first.")
    return approve(context, document_id, version, send=True)
