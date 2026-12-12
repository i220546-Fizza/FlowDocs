import email
import hashlib
import secrets
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from email import policy
from typing import Literal
from urllib.parse import quote

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from app.core.database import SessionLocal
from app.core.ratelimit import limit
from app.modules.audit import service as audit
from app.modules.billing import access
from app.modules.company.models import Company
from app.modules.files import storage
from app.modules.files.models import StoredFile
from app.modules.identity.deps import Context, require
from app.modules.intake import parsing, reading, service
from app.modules.intake.models import InboundAddress, IncomingDocument
from app.modules.parties.models import Vendor
from app.modules.parties.router import like
from app.workers.dispatch import dispatch_reading, dispatch_workflows

router = APIRouter(tags=["incoming documents"])

Kind = Literal[
    "invoice", "quotation", "purchase_order", "delivery_note", "receipt", "credit_note", "other"
]
Status = Literal["processing", "needs_review", "filed", "discarded", "failed"]
MAX_MESSAGE = 15 * 1024 * 1024


class Fields(BaseModel):
    vendor_name: str | None = Field(None, max_length=120)
    number: str | None = Field(None, max_length=60)
    issue_date: date | None = None
    due_date: date | None = None
    currency: str | None = Field(None, pattern="^[A-Z]{3}$")
    total: Decimal | None = Field(None, ge=0, max_digits=16, decimal_places=2)
    tax: Decimal | None = Field(None, ge=0, max_digits=16, decimal_places=2)


class ReviewIn(BaseModel):
    kind: Kind
    vendor_id: uuid.UUID | None = None
    fields: Fields


class Summary(BaseModel):
    id: uuid.UUID
    filename: str
    source: str
    sender: str
    status: Status
    kind: Kind
    vendor_name: str | None
    number: str | None
    total: str | None
    currency: str | None
    created_at: datetime


class Detail(Summary):
    content_type: str
    vendor_id: uuid.UUID | None
    fields: Fields
    missing: list[str]
    duplicate_of: uuid.UUID | None
    suggested_department: str
    error: str
    text: str


class Page(BaseModel):
    items: list[Summary]
    total: int


class InboundOut(BaseModel):
    configured: bool
    token: str | None = None
    """Shown once, when it is created."""


def summary(row: IncomingDocument) -> dict:
    data = row.data or {}
    return {
        "id": row.id,
        "filename": row.filename,
        "source": row.source,
        "sender": row.sender,
        "status": row.status,
        "kind": row.kind,
        "vendor_name": data.get("vendor_name"),
        "number": data.get("number"),
        "total": data.get("total"),
        "currency": data.get("currency"),
        "created_at": row.created_at,
    }


def detail(context: Context, row: IncomingDocument) -> Detail:
    duplicate = service.duplicate_of(context.db, row)
    return Detail(
        **summary(row),
        content_type=context.db.get_one(StoredFile, row.file_id).content_type,
        vendor_id=row.vendor_id,
        fields=Fields.model_validate(row.data or {}),
        missing=parsing.missing(row.kind, row.data or {}, row.vendor_id)
        if row.status == "needs_review"
        else [],
        duplicate_of=duplicate.id if duplicate else None,
        suggested_department=parsing.DEPARTMENTS.get(row.kind, "Manager"),
        error=row.error,
        text=row.text,
    )


def find(context: Context, incoming_id: uuid.UUID, lock: bool = False) -> IncomingDocument:
    row = context.db.get(IncomingDocument, incoming_id, with_for_update=lock or None)
    if not row:
        raise HTTPException(404, "Document not found.")
    return row


def log(context: Context, action: str, row: IncomingDocument) -> None:
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        action,
        "incoming_document",
        row.id,
        context.ip,
        filename=row.filename,
    )


@router.post("/incoming", response_model=Summary, status_code=201, operation_id="uploadIncoming")
def upload(
    file: UploadFile,
    tasks: BackgroundTasks,
    context: Context = Depends(require("incoming.manage")),
):
    data = file.file.read(reading.MAX_BYTES + 1)
    row = service.add(
        context.db,
        context.company_id,
        data,
        file.filename or "document",
        "upload",
        context.user.id,
    )
    log(context, "incoming.uploaded", row)
    context.db.commit()
    tasks.add_task(dispatch_reading, context.company_id, row.id)
    return Summary(**summary(row))


@router.get("/incoming", response_model=Page, operation_id="listIncoming")
def list_incoming(
    status: Status | None = None,
    kind: Kind | None = None,
    vendor_id: uuid.UUID | None = None,
    q: str = Query("", max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    context: Context = Depends(require("incoming.view")),
):
    query = select(IncomingDocument)
    if status:
        query = query.where(IncomingDocument.status == status)
    else:
        query = query.where(IncomingDocument.status != "discarded")
    if kind:
        query = query.where(IncomingDocument.kind == kind)
    if vendor_id:
        query = query.where(IncomingDocument.vendor_id == vendor_id)
    if q:
        pattern = like(q)
        query = query.where(
            or_(
                IncomingDocument.filename.ilike(pattern),
                IncomingDocument.text.ilike(pattern),
                IncomingDocument.data["vendor_name"].astext.ilike(pattern),
                IncomingDocument.data["number"].astext.ilike(pattern),
            )
        )
    total = context.db.scalar(select(func.count()).select_from(query.subquery()))
    rows = context.db.scalars(
        query.order_by(IncomingDocument.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return Page(items=[Summary(**summary(r)) for r in rows], total=total or 0)


@router.get("/incoming/{incoming_id}", response_model=Detail, operation_id="getIncoming")
def get_incoming(incoming_id: uuid.UUID, context: Context = Depends(require("incoming.view"))):
    return detail(context, find(context, incoming_id))


@router.get("/incoming/{incoming_id}/file", operation_id="downloadIncoming")
def download(incoming_id: uuid.UUID, context: Context = Depends(require("incoming.view"))):
    row = find(context, incoming_id)
    record = context.db.get_one(StoredFile, row.file_id)
    data = storage.read(record.storage_key)
    if data is None:
        raise HTTPException(404, "The stored file is missing.")
    return Response(
        data,
        media_type=record.content_type,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(row.filename)}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


def apply_review(context: Context, row: IncomingDocument, body: ReviewIn) -> None:
    if row.status in ("processing", "discarded"):
        raise HTTPException(409, "This document cannot be edited now.")
    if body.vendor_id and not context.db.get(Vendor, body.vendor_id):
        raise HTTPException(404, "Vendor not found.")
    row.kind, row.vendor_id = body.kind, body.vendor_id
    row.data = body.fields.model_dump(mode="json")
    if body.vendor_id:
        row.data["vendor_name"] = context.db.get_one(Vendor, body.vendor_id).name


@router.put("/incoming/{incoming_id}", response_model=Detail, operation_id="reviewIncoming")
def review(
    incoming_id: uuid.UUID,
    body: ReviewIn,
    context: Context = Depends(require("incoming.manage")),
):
    """Saves the person's corrections and files the document."""
    row = find(context, incoming_id, lock=True)
    apply_review(context, row, body)
    row.status, row.error = "filed", ""
    row.reviewed_by, row.reviewed_at = context.user.id, datetime.now(UTC)
    log(context, "incoming.filed", row)
    context.db.commit()
    context.db.refresh(row)
    return detail(context, row)


@router.post(
    "/incoming/{incoming_id}/discard", response_model=Detail, operation_id="discardIncoming"
)
def discard(incoming_id: uuid.UUID, context: Context = Depends(require("incoming.manage"))):
    row = find(context, incoming_id, lock=True)
    row.status = "discarded"
    log(context, "incoming.discarded", row)
    context.db.commit()
    context.db.refresh(row)
    return detail(context, row)


@router.get("/inbound-address", response_model=InboundOut, operation_id="getInboundAddress")
def get_inbound(context: Context = Depends(require("company.manage"))):
    return InboundOut(configured=context.db.get(InboundAddress, context.company_id) is not None)


@router.post("/inbound-address", response_model=InboundOut, operation_id="createInboundAddress")
def create_inbound(context: Context = Depends(require("company.manage"))):
    token = secrets.token_urlsafe(32)
    row = context.db.get(InboundAddress, context.company_id)
    if not row:
        row = InboundAddress(company_id=context.company_id)
        context.db.add(row)
    row.token_hash = hashlib.sha256(token.encode()).hexdigest()
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        "inbound.token_created",
        "company",
        context.company_id,
        context.ip,
    )
    context.db.commit()
    return InboundOut(configured=True, token=token)


async def raw_body(request: Request) -> bytes:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_MESSAGE:
            raise HTTPException(413, "The message is too large.")
    return bytes(body)


class Accepted(BaseModel):
    documents: int


@router.post(
    "/inbound",
    response_model=Accepted,
    status_code=202,
    include_in_schema=False,
    dependencies=[Depends(limit("inbound", 60, 60))],
)
def receive(
    tasks: BackgroundTasks,
    message: bytes = Depends(raw_body),
    x_flowdocs_inbound_token: str = Header(max_length=100),
):
    """Takes one raw email from a mail provider and keeps its PDF and image attachments."""
    token_hash = hashlib.sha256(x_flowdocs_inbound_token.encode()).hexdigest()
    with SessionLocal(info={"system": True}) as db:
        address = db.scalar(select(InboundAddress).where(InboundAddress.token_hash == token_hash))
    if not address:
        raise HTTPException(401, "Unknown inbound token.")
    parsed = email.message_from_bytes(message, policy=policy.default)
    sender = str(parsed.get("From", ""))
    added = []
    with SessionLocal(info={"company_id": address.company_id}) as db:
        access.ensure_writable(db.get_one(Company, address.company_id))
        for part in parsed.walk():
            if part.is_multipart() or not part.get_filename():
                continue
            data = part.get_payload(decode=True) or b""
            try:
                row = service.add(
                    db, address.company_id, data, part.get_filename(), "email", sender=sender
                )
            except HTTPException:
                continue  # signatures, spreadsheets and the like are ignored
            added.append(row.id)
            if len(added) == 10:
                break
        db.commit()
    for incoming_id in added:
        tasks.add_task(dispatch_reading, address.company_id, incoming_id)
    tasks.add_task(dispatch_workflows)
    return Accepted(documents=len(added))
