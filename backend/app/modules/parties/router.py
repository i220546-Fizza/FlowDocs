"""Customers and vendors share one set of routes, registered once for each."""

import csv
import io
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    ValidationError,
)
from sqlalchemy import func, or_, select

from app.modules.audit import service as audit
from app.modules.identity.deps import Context, require
from app.modules.parties.models import Contact, Customer, Vendor

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
Long = Annotated[str, Field(max_length=1000)]


class ContactData(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: Name
    email: EmailStr | Annotated[str, Field(max_length=0)] = ""
    phone: Short = ""
    job_title: Short = ""


class PartyIn(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: Name
    email: EmailStr | Annotated[str, Field(max_length=0)] = ""
    phone: Short = ""
    tax_number: Short = ""
    address: Long = ""
    shipping_address: Long = ""
    city: Short = ""
    country: Short = ""
    notes: Long = ""
    contacts: list[ContactData] = Field(default_factory=list, max_length=50)


class PartyOut(PartyIn):
    id: uuid.UUID
    archived_at: datetime | None
    created_at: datetime


class PartyPage(BaseModel):
    items: list[PartyOut]
    total: int


MAX_IMPORT_BYTES = 1024 * 1024
MAX_IMPORT_ROWS = 2000
IMPORT_COLUMNS = [name for name in PartyIn.model_fields if name != "contacts"]


class RowError(BaseModel):
    row: int
    message: str


class ImportResult(BaseModel):
    added: int
    """How many were added, or would be when only checking."""
    skipped: list[str]
    """Names that already exist."""
    errors: list[RowError]


def read_rows(upload: UploadFile) -> list[dict[str, str]]:
    data = upload.file.read(MAX_IMPORT_BYTES + 1)
    if len(data) > MAX_IMPORT_BYTES:
        raise HTTPException(413, "The file must be 1 MB or smaller.")
    try:
        reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig")))
        columns = [(c or "").strip().lower().replace(" ", "_") for c in reader.fieldnames or []]
        reader.fieldnames = columns
        rows = list(reader)
    except (UnicodeDecodeError, csv.Error) as error:
        raise HTTPException(422, "Save the file as CSV (UTF-8) and try again.") from error
    if "name" not in columns:
        raise HTTPException(422, "The first line must name the columns, including 'name'.")
    if len(rows) > MAX_IMPORT_ROWS:
        raise HTTPException(422, f"Import at most {MAX_IMPORT_ROWS} rows at a time.")
    return rows


def like(term: str) -> str:
    """Search text is matched literally, so % and _ are not wildcards."""
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def build(model: type[Customer] | type[Vendor], path: str, one: str, many: str) -> APIRouter:
    router = APIRouter(prefix=f"/{path}", tags=[path])
    label = one.lower()

    def find(context: Context, party_id: uuid.UUID):
        party = context.db.get(model, party_id)
        if not party:
            raise HTTPException(404, f"{one} not found.")
        return party

    def save(context: Context, party, body: PartyIn, action: str):
        for key, value in body.model_dump(exclude={"contacts"}).items():
            setattr(party, key, value)
        party.contacts = [
            Contact(company_id=context.company_id, **c.model_dump()) for c in body.contacts
        ]
        context.db.add(party)
        context.db.flush()
        audit.record(
            context.db,
            context.company_id,
            context.user.id,
            f"{label}.{action}",
            label,
            party.id,
            context.ip,
            name=party.name,
        )
        context.db.commit()
        context.db.refresh(party)
        return party

    @router.post("/import", response_model=ImportResult, operation_id=f"import{many}")
    def import_parties(
        file: UploadFile = File(),
        dry_run: bool = True,
        context: Context = Depends(require("parties.manage")),
    ):
        """All or nothing: with any bad row, nothing is added."""
        db = context.db
        known = {name.casefold() for name in db.scalars(select(model.name))}
        skipped: list[str] = []
        errors: list[RowError] = []
        ready: list[PartyIn] = []
        # Row 1 is the header line, as a spreadsheet numbers it.
        for number, row in enumerate(read_rows(file), start=2):
            values = {c: (row.get(c) or "").strip() for c in IMPORT_COLUMNS}
            # A leading apostrophe is how our own export protects spreadsheet programs.
            values = {
                c: v[1:] if v[:2] in ("'=", "'+", "'-", "'@") else v for c, v in values.items()
            }
            if not any(values.values()):
                continue
            try:
                party = PartyIn(**values)
            except ValidationError as error:
                first = error.errors()[0]
                errors.append(RowError(row=number, message=f"{first['loc'][0]}: {first['msg']}"))
                continue
            if party.name.casefold() in known:
                skipped.append(party.name)
                continue
            known.add(party.name.casefold())
            ready.append(party)
        if not dry_run and not errors and ready:
            db.add_all(
                model(company_id=context.company_id, **p.model_dump(exclude={"contacts"}))
                for p in ready
            )
            audit.record(
                db,
                context.company_id,
                context.user.id,
                f"{label}.imported",
                label,
                None,
                context.ip,
                count=len(ready),
            )
            db.commit()
        return ImportResult(
            added=0 if errors else len(ready), skipped=skipped[:100], errors=errors[:100]
        )

    @router.get("", response_model=PartyPage, operation_id=f"list{many}")
    def list_parties(
        q: str = Query("", max_length=100),
        archived: bool = False,
        page: int = Query(1, ge=1),
        page_size: int = Query(25, ge=1, le=200),
        context: Context = Depends(require("parties.view")),
    ):
        query = select(model).where(
            model.archived_at.is_not(None) if archived else model.archived_at.is_(None)
        )
        if q:
            term = like(q)
            query = query.where(
                or_(
                    model.name.ilike(term),
                    model.email.ilike(term),
                    model.phone.ilike(term),
                    model.tax_number.ilike(term),
                    model.city.ilike(term),
                )
            )
        total = context.db.scalar(select(func.count()).select_from(query.subquery()))
        rows = context.db.scalars(
            query.order_by(model.name, model.id).offset((page - 1) * page_size).limit(page_size)
        )
        return PartyPage(items=[PartyOut.model_validate(r) for r in rows], total=total or 0)

    @router.post("", response_model=PartyOut, status_code=201, operation_id=f"create{one}")
    def create_party(body: PartyIn, context: Context = Depends(require("parties.manage"))):
        return save(context, model(company_id=context.company_id), body, "created")

    @router.get("/{party_id}", response_model=PartyOut, operation_id=f"get{one}")
    def get_party(party_id: uuid.UUID, context: Context = Depends(require("parties.view"))):
        return find(context, party_id)

    @router.put("/{party_id}", response_model=PartyOut, operation_id=f"update{one}")
    def update_party(
        party_id: uuid.UUID,
        body: PartyIn,
        context: Context = Depends(require("parties.manage")),
    ):
        return save(context, find(context, party_id), body, "updated")

    def set_archived(context: Context, party_id: uuid.UUID, value: bool):
        party = find(context, party_id)
        party.archived_at = datetime.now(UTC) if value else None
        audit.record(
            context.db,
            context.company_id,
            context.user.id,
            f"{label}.{'archived' if value else 'restored'}",
            label,
            party.id,
            context.ip,
        )
        context.db.commit()
        context.db.refresh(party)
        return party

    @router.post("/{party_id}/archive", response_model=PartyOut, operation_id=f"archive{one}")
    def archive_party(party_id: uuid.UUID, context: Context = Depends(require("parties.manage"))):
        return set_archived(context, party_id, True)

    @router.post("/{party_id}/restore", response_model=PartyOut, operation_id=f"restore{one}")
    def restore_party(party_id: uuid.UUID, context: Context = Depends(require("parties.manage"))):
        return set_archived(context, party_id, False)

    return router


customers = build(Customer, "customers", "Customer", "Customers")
vendors = build(Vendor, "vendors", "Vendor", "Vendors")
