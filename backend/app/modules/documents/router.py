import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Query, Response
from sqlalchemy import and_, func, or_, select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.modules.documents import approvals, money, pdf_source, sending, service
from app.modules.documents.models import Document, DocumentEvent
from app.modules.documents.schemas import (
    Convert,
    DocumentIn,
    DocumentOut,
    DocumentPage,
    DocumentSummary,
    DocumentUpdate,
    EventOut,
    ItemOut,
    PdfLink,
    PreviewIn,
    RejectIn,
    Status,
    TotalsOut,
    Version,
    VoidIn,
)
from app.modules.documents.types import KINDS, DocType
from app.modules.identity.deps import Context, require
from app.modules.identity.models import User
from app.modules.parties.models import Customer, Vendor
from app.modules.parties.router import like
from app.workers.dispatch import dispatch_email, dispatch_workflows

router = APIRouter(prefix="/documents", tags=["documents"])
public = APIRouter(tags=["documents"])

PDF_LINK_SECONDS = 120


def summary(document: Document, party_name: str, today: date) -> dict:
    return {
        "id": document.id,
        "doc_type": document.doc_type,
        "number": document.number,
        "party_name": party_name,
        "issue_date": document.issue_date,
        "due_date": document.due_date,
        "currency": document.currency,
        "total": document.total,
        "balance": document.balance,
        "status": service.status_of(document, today),
        "archived_at": document.archived_at,
    }


def detail(context: Context, document: Document) -> DocumentOut:
    today = service.company_today(context.db, context.company_id)
    source = context.db.get(Document, document.source_id) if document.source_id else None
    kind = KINDS[document.doc_type]
    converts = [
        t
        for t in kind.converts_to
        if document.lifecycle == "approved"
        or (document.lifecycle == "draft" and not KINDS[t].needs_invoice)
    ]
    return DocumentOut(
        **summary(document, pdf_source.party_of(context.db, document).name, today),
        customer_id=document.customer_id,
        vendor_id=document.vendor_id,
        source_id=document.source_id,
        source_number=source.number if source else None,
        reference=document.reference,
        discount_percent=document.discount_percent,
        subtotal=document.subtotal,
        discount=document.discount,
        tax=document.tax,
        notes=document.notes,
        terms=document.terms,
        version=document.version,
        lifecycle=document.lifecycle,
        delivery=document.delivery,
        payment=document.payment,
        approved_at=document.approved_at,
        items=[ItemOut.model_validate(i) for i in document.items],
        converts_to=converts,
    )


def status_filter(status: str, today: date):
    """The same rules as status_of, expressed as a query."""
    overdue = and_(
        Document.doc_type == "invoice",
        Document.payment != "paid",
        Document.balance > 0,
        Document.due_date < today,
    )
    paid = and_(Document.doc_type == "invoice", Document.payment == "paid")
    partial = and_(Document.doc_type == "invoice", Document.payment == "partial")
    approved = Document.lifecycle == "approved"
    not_settled = and_(
        approved,
        func.coalesce(overdue, False).is_(False),
        func.coalesce(paid, False).is_(False),
        func.coalesce(partial, False).is_(False),
    )
    if status == "partially_paid":
        return and_(approved, partial, func.coalesce(overdue, False).is_(False))
    if status == "overdue":
        return and_(approved, overdue)
    if status == "paid":
        return and_(approved, paid)
    if status == "sent":
        return and_(not_settled, Document.delivery == "sent")
    if status == "approved":
        return and_(not_settled, Document.delivery != "sent")
    return Document.lifecycle == status


@router.get("", response_model=DocumentPage, operation_id="listDocuments")
def list_documents(
    doc_type: DocType | None = None,
    status: Status | None = None,
    q: str = Query("", max_length=100),
    customer_id: uuid.UUID | None = None,
    vendor_id: uuid.UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    archived: bool = False,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    context: Context = Depends(require("documents.view")),
):
    today = service.company_today(context.db, context.company_id)
    party_name = func.coalesce(Customer.name, Vendor.name)
    query = (
        select(Document, party_name)
        .outerjoin(Customer, Customer.id == Document.customer_id)
        .outerjoin(Vendor, Vendor.id == Document.vendor_id)
        .where(Document.archived_at.is_not(None) if archived else Document.archived_at.is_(None))
    )
    if doc_type:
        query = query.where(Document.doc_type == doc_type)
    if customer_id:
        query = query.where(Document.customer_id == customer_id)
    if vendor_id:
        query = query.where(Document.vendor_id == vendor_id)
    if date_from:
        query = query.where(Document.issue_date >= date_from)
    if date_to:
        query = query.where(Document.issue_date <= date_to)
    if status:
        query = query.where(status_filter(status, today))
    if q:
        term = like(q)
        query = query.where(
            or_(Document.number.ilike(term), Document.reference.ilike(term), party_name.ilike(term))
        )
    total = context.db.scalar(select(func.count()).select_from(query.subquery()))
    rows = context.db.execute(
        query.order_by(Document.issue_date.desc(), Document.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return DocumentPage(
        items=[DocumentSummary(**summary(d, name, today)) for d, name in rows], total=total or 0
    )


@router.post("/preview", response_model=TotalsOut, operation_id="previewTotals")
def preview(body: PreviewIn, context: Context = Depends(require("documents.manage"))):
    return money.calculate(body.items, body.discount_percent).__dict__


@router.post("", response_model=DocumentOut, status_code=201, operation_id="createDocument")
def create_document(
    body: DocumentIn,
    tasks: BackgroundTasks,
    idempotency_key: Annotated[str | None, Header(max_length=100)] = None,
    context: Context = Depends(require("documents.manage")),
):
    tasks.add_task(dispatch_workflows)
    return detail(context, service.create(context, body, idempotency_key))


@router.get("/{document_id}", response_model=DocumentOut, operation_id="getDocument")
def get_document(document_id: uuid.UUID, context: Context = Depends(require("documents.view"))):
    return detail(context, service.get(context, document_id))


@router.put("/{document_id}", response_model=DocumentOut, operation_id="updateDocument")
def update_document(
    document_id: uuid.UUID,
    body: DocumentUpdate,
    context: Context = Depends(require("documents.manage")),
):
    document = service.get(context, document_id, lock=True)
    service.require_version(document, body.version)
    service.require_draft(document)
    if body.doc_type != document.doc_type:
        raise HTTPException(409, "The document type cannot be changed.")
    data = DocumentIn.model_validate(body.model_dump(exclude={"version"}))
    before = str(document.total)
    service.apply(context, document, data)
    document.lifecycle = "draft"  # an edited rejected document starts again
    document.version += 1
    context.db.flush()
    service.event(context, document, "updated", total_before=before, total=str(document.total))
    context.db.commit()
    context.db.refresh(document)
    return detail(context, document)


def after_approval(
    context: Context,
    tasks: BackgroundTasks,
    result: tuple[Document, uuid.UUID | None, str],
) -> DocumentOut:
    document, email_id, notice = result
    tasks.add_task(dispatch_workflows)
    if email_id:
        tasks.add_task(dispatch_email, context.company_id, email_id)
    return detail(context, document).model_copy(update={"email_notice": notice})


@router.post("/{document_id}/approve", response_model=DocumentOut, operation_id="approveDocument")
def approve_document(
    document_id: uuid.UUID,
    body: Version,
    tasks: BackgroundTasks,
    context: Context = Depends(require("documents.approve")),
):
    return after_approval(context, tasks, sending.approve(context, document_id, body.version))


@router.post("/{document_id}/send", response_model=DocumentOut, operation_id="sendDocument")
def send_document(
    document_id: uuid.UUID,
    body: Version,
    tasks: BackgroundTasks,
    context: Context = Depends(require("email.send")),
):
    """Approve and email a draft: an approver's action, unless the company needs no approval."""
    return after_approval(context, tasks, sending.send(context, document_id, body.version))


@router.post("/{document_id}/submit", response_model=DocumentOut, operation_id="submitDocument")
def submit_document(
    document_id: uuid.UUID,
    body: Version,
    context: Context = Depends(require("documents.manage")),
):
    return detail(context, approvals.submit(context, document_id, body.version))


@router.post("/{document_id}/withdraw", response_model=DocumentOut, operation_id="withdrawDocument")
def withdraw_document(
    document_id: uuid.UUID, context: Context = Depends(require("documents.manage"))
):
    return detail(context, approvals.withdraw(context, document_id))


@router.post("/{document_id}/reject", response_model=DocumentOut, operation_id="rejectDocument")
def reject_document(
    document_id: uuid.UUID,
    body: RejectIn,
    context: Context = Depends(require("documents.approve")),
):
    return detail(context, approvals.reject(context, document_id, body.version, body.comment))


@router.post("/{document_id}/void", response_model=DocumentOut, operation_id="voidDocument")
def void_document(
    document_id: uuid.UUID, body: VoidIn, context: Context = Depends(require("documents.void"))
):
    return detail(context, service.void(context, document_id, body.reason))


def draft_from(context: Context, source: Document, doc_type: str, link: bool) -> Document:
    today = service.company_today(context.db, context.company_id)
    data = DocumentIn(
        doc_type=doc_type,
        customer_id=source.customer_id,
        vendor_id=source.vendor_id,
        source_id=source.id if link else source.source_id,
        issue_date=today,
        currency=source.currency,
        reference=source.reference,
        discount_percent=source.discount_percent,
        notes=source.notes,
        terms=source.terms,
        items=[
            {
                k: getattr(i, k)
                for k in (
                    "description",
                    "unit",
                    "quantity",
                    "unit_price",
                    "discount_percent",
                    "tax_percent",
                )
            }
            for i in source.items
        ],
    )
    return service.create(context, data, None)


@router.post(
    "/{document_id}/duplicate",
    response_model=DocumentOut,
    status_code=201,
    operation_id="duplicateDocument",
)
def duplicate_document(
    document_id: uuid.UUID, context: Context = Depends(require("documents.manage"))
):
    source = service.get(context, document_id)
    return detail(context, draft_from(context, source, source.doc_type, link=False))


@router.post(
    "/{document_id}/convert",
    response_model=DocumentOut,
    status_code=201,
    operation_id="convertDocument",
)
def convert_document(
    document_id: uuid.UUID,
    body: Convert,
    context: Context = Depends(require("documents.manage")),
):
    source = service.get(context, document_id)
    return detail(context, draft_from(context, source, body.doc_type, link=True))


def set_archived(context: Context, document_id: uuid.UUID, value: bool) -> DocumentOut:
    document = service.get(context, document_id, lock=True)
    document.archived_at = datetime.now(UTC) if value else None
    service.event(context, document, "archived" if value else "restored")
    context.db.commit()
    context.db.refresh(document)
    return detail(context, document)


@router.post("/{document_id}/archive", response_model=DocumentOut, operation_id="archiveDocument")
def archive_document(
    document_id: uuid.UUID, context: Context = Depends(require("documents.manage"))
):
    return set_archived(context, document_id, True)


@router.post("/{document_id}/restore", response_model=DocumentOut, operation_id="restoreDocument")
def restore_document(
    document_id: uuid.UUID, context: Context = Depends(require("documents.manage"))
):
    return set_archived(context, document_id, False)


@router.get(
    "/{document_id}/timeline", response_model=list[EventOut], operation_id="getDocumentTimeline"
)
def timeline(document_id: uuid.UUID, context: Context = Depends(require("documents.view"))):
    service.get(context, document_id)
    rows = context.db.execute(
        select(DocumentEvent, User.name)
        .outerjoin(User, User.id == DocumentEvent.actor_id)
        .where(DocumentEvent.document_id == document_id)
        .order_by(DocumentEvent.created_at)
    )
    return [
        EventOut(
            action=e.action,
            version=e.version,
            actor_name=name,
            data=e.data,
            created_at=e.created_at,
        )
        for e, name in rows
    ]


@router.post("/{document_id}/pdf-link", response_model=PdfLink, operation_id="createPdfLink")
def pdf_link(document_id: uuid.UUID, context: Context = Depends(require("documents.view"))):
    """A short-lived address that a browser tab or a phone can open without headers."""
    service.get(context, document_id)
    settings = get_settings()
    token = jwt.encode(
        {
            "use": "pdf",
            "doc": str(document_id),
            "cid": str(context.company_id),
            "exp": datetime.now(UTC) + timedelta(seconds=PDF_LINK_SECONDS),
        },
        settings.secret_key,
        algorithm="HS256",
    )
    return PdfLink(
        url=f"{settings.public_api_url}/api/v1/pdf?token={token}", expires_in=PDF_LINK_SECONDS
    )


@public.get("/pdf", operation_id="downloadPdf", response_class=Response)
def download_pdf(token: str = Query(max_length=1000)):
    try:
        claims = jwt.decode(
            token,
            get_settings().secret_key,
            algorithms=["HS256"],
            options={"require": ["exp", "doc", "cid", "use"]},
        )
        if claims["use"] != "pdf":
            raise ValueError("wrong token")
        company_id, document_id = uuid.UUID(claims["cid"]), uuid.UUID(claims["doc"])
    except (jwt.PyJWTError, ValueError) as error:
        raise HTTPException(401, "This link has expired. Open the document again.") from error
    with SessionLocal(info={"company_id": company_id}) as db:
        document = db.get(Document, document_id)
        if not document:
            raise HTTPException(404, "Document not found.")
        data, name = pdf_source.render_document(db, document)
    return Response(
        data,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{name}"',
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
        },
    )
