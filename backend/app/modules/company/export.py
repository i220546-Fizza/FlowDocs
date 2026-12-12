"""Everything a company has stored, as one ZIP of spreadsheets and files."""

import csv
import io
import json
import tempfile
import zipfile
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

import app.models as models
from app.modules.analytics.router import safe_cell
from app.modules.files import storage

# Password hashes, tokens and stored mail credentials are deliberately not in this list.
TABLES = {
    "company": models.Company,
    "users": models.User,
    "customers": models.Customer,
    "vendors": models.Vendor,
    "contacts": models.Contact,
    "documents": models.Document,
    "document_lines": models.DocumentItem,
    "document_history": models.DocumentEvent,
    "payments": models.Payment,
    "payment_allocations": models.Allocation,
    "emails": models.EmailLog,
    "received_documents": models.IncomingDocument,
    "activity_log": models.AuditLog,
    "files": models.StoredFile,
}
HIDDEN = {"password_hash", "mfa_secret", "mfa_recovery", "mfa_last_step", "storage_key"}


def cell(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, dict | list):
        return json.dumps(value, default=str)
    return str(safe_cell(value))


def build(db: Session):
    """The session is already limited to one company. Returns an open temporary file."""
    out = tempfile.SpooledTemporaryFile(max_size=20 * 1024 * 1024)  # noqa: SIM115
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, model in TABLES.items():
            columns = [c.key for c in model.__table__.columns if c.key not in HIDDEN]
            text = io.StringIO()
            writer = csv.writer(text)
            writer.writerow(columns)
            for row in db.scalars(select(model)):
                writer.writerow(cell(getattr(row, c)) for c in columns)
            archive.writestr(f"{name}.csv", text.getvalue())
        for file in db.scalars(select(models.StoredFile)):
            data = storage.read(file.storage_key)
            if data is not None:
                archive.writestr(f"files/{file.id}{Path(file.storage_key).suffix}", data)
    out.seek(0)
    return out
