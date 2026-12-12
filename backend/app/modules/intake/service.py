import hashlib
import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.modules.files import storage
from app.modules.files.models import StoredFile
from app.modules.intake import parsing, reading
from app.modules.intake.models import IncomingDocument
from app.modules.notifications import service as notifications
from app.modules.parties.models import Vendor
from app.modules.workflows import events

logger = logging.getLogger("flowdocs")


def add(
    db: Session,
    company_id: uuid.UUID,
    data: bytes,
    filename: str,
    source: str,
    uploaded_by: uuid.UUID | None = None,
    sender: str = "",
) -> IncomingDocument:
    """Stores the file and leaves it waiting to be read. The caller commits."""
    content_type = reading.check_upload(data)
    record = StoredFile(
        company_id=company_id,
        kind="incoming",
        content_type=content_type,
        size=len(data),
        storage_key=storage.write(company_id, data, reading.TYPES[content_type]),
    )
    db.add(record)
    db.flush()
    incoming = IncomingDocument(
        company_id=company_id,
        file_id=record.id,
        filename=filename.replace("\\", "/").rsplit("/", 1)[-1][:150] or "document",
        sha256=hashlib.sha256(data).hexdigest(),
        source=source,
        sender=sender[:200],
        uploaded_by=uploaded_by,
    )
    db.add(incoming)
    db.flush()
    return incoming


def match_vendor(db: Session, text: str, name: str | None) -> Vendor | None:
    """Only a vendor already on file, recognised by tax number, email or full name."""
    lowered = " ".join(text.lower().split())
    for vendor in db.scalars(select(Vendor).where(Vendor.archived_at.is_(None))):
        clues = (vendor.tax_number, vendor.email, vendor.name)
        if any(len(c.strip()) >= 4 and c.strip().lower() in lowered for c in clues):
            return vendor
        if name and vendor.name.strip().lower() == name.strip().lower():
            return vendor
    return None


def duplicate_of(db: Session, incoming: IncomingDocument) -> IncomingDocument | None:
    """An earlier copy of the same file, or the same vendor's same document number."""
    same = [IncomingDocument.sha256 == incoming.sha256]
    number = (incoming.data or {}).get("number")
    if number:
        match = func.lower(IncomingDocument.data["number"].astext) == number.lower()
        if incoming.vendor_id:
            match &= IncomingDocument.vendor_id == incoming.vendor_id
        else:
            match &= IncomingDocument.data["total"].astext == incoming.data.get("total")
        same.append(match)
    return db.scalar(
        select(IncomingDocument)
        .where(
            IncomingDocument.company_id == incoming.company_id,
            IncomingDocument.id != incoming.id,
            IncomingDocument.status != "discarded",
            IncomingDocument.created_at <= incoming.created_at,
            or_(*same),
        )
        .order_by(IncomingDocument.created_at)
        .limit(1)
    )


def process(company_id: uuid.UUID, incoming_id: uuid.UUID) -> str | None:
    with SessionLocal(info={"company_id": company_id}) as db:
        incoming = db.scalar(
            select(IncomingDocument)
            .where(IncomingDocument.id == incoming_id, IncomingDocument.status == "processing")
            .with_for_update(skip_locked=True)
        )
        if not incoming:
            return None
        record = db.get_one(StoredFile, incoming.file_id)
        try:
            data = storage.read(record.storage_key)
            if data is None:
                raise reading.Unreadable("The stored file is missing.")
            text = reading.read_text(data, record.content_type)
        except reading.Unreadable as error:
            incoming.status, incoming.error = "failed", str(error)
        except Exception:
            logger.exception("Could not read incoming document %s", incoming_id)
            incoming.status, incoming.error = "failed", "The file could not be read."
        else:
            incoming.text = text.replace("\x00", "")[:50_000]
            incoming.kind = parsing.classify(incoming.text)
            incoming.data = parsing.extract(incoming.text)
            vendor = match_vendor(db, incoming.text, incoming.data.get("vendor_name"))
            if vendor:
                incoming.vendor_id = vendor.id
                incoming.data = incoming.data | {"vendor_name": vendor.name}
            incoming.status = "needs_review"
        events.emit(db, company_id, "incoming.received", incoming_id=incoming.id)
        notifications.notify(
            db,
            company_id,
            notifications.users_with(db, "incoming.manage"),
            "incoming_received",
            "A document is waiting for review",
            incoming.filename,
        )
        db.commit()
        return incoming.status


def waiting() -> list[tuple[uuid.UUID, uuid.UUID]]:
    """Files still unread after a minute: their job was never queued or a worker died."""
    with SessionLocal(info={"system": True}) as db:
        rows = db.execute(
            select(IncomingDocument.company_id, IncomingDocument.id)
            .where(
                IncomingDocument.status == "processing",
                IncomingDocument.created_at < datetime.now(UTC) - timedelta(minutes=1),
            )
            .limit(50)
        )
        return [(c, i) for c, i in rows]
