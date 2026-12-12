"""Gathers what a document's PDF needs."""

from sqlalchemy.orm import Session

from app.modules.company.models import Company
from app.modules.documents import pdf
from app.modules.documents.models import Branding, Document
from app.modules.files import storage
from app.modules.files.models import StoredFile
from app.modules.parties.models import Customer, Vendor


def party_of(db: Session, document: Document) -> Customer | Vendor:
    if document.customer_id:
        return db.get_one(Customer, document.customer_id)
    return db.get_one(Vendor, document.vendor_id)


def _stored(db: Session, file_id) -> bytes | None:
    record = db.get(StoredFile, file_id) if file_id else None
    return storage.read(record.storage_key) if record else None


def render_document(db: Session, document: Document) -> tuple[bytes, str]:
    branding = db.get(Branding, document.company_id)
    source = db.get(Document, document.source_id) if document.source_id else None
    data = pdf.render(
        document,
        db.get_one(Company, document.company_id),
        party_of(db, document),
        branding,
        _stored(db, branding.logo_file_id) if branding else None,
        _stored(db, branding.signature_file_id) if branding else None,
        source.number if source else None,
    )
    return data, f"{document.number or 'draft'}.pdf"
