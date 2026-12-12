"""Tax rates, branding and numbering used on documents."""

import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response, UploadFile
from sqlalchemy import select, update

from app.modules.audit import service as audit
from app.modules.documents import service
from app.modules.documents.models import Branding, NumberFormat, TaxRate
from app.modules.documents.schemas import (
    BrandingIn,
    BrandingOut,
    NumberFormatData,
    TaxRateIn,
    TaxRateOut,
)
from app.modules.documents.types import KINDS
from app.modules.files import storage
from app.modules.files.models import StoredFile
from app.modules.identity.deps import Context, current_context, require

router = APIRouter(tags=["document settings"])

ImageKind = Literal["logo", "signature"]


def log(context: Context, action: str, **data: object) -> None:
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        action,
        "company",
        context.company_id,
        context.ip,
        **data,
    )


@router.get("/tax-rates", response_model=list[TaxRateOut], operation_id="listTaxRates")
def list_tax_rates(context: Context = Depends(current_context)):
    query = select(TaxRate).where(TaxRate.archived_at.is_(None)).order_by(TaxRate.name)
    return context.db.scalars(query).all()


def save_tax_rate(context: Context, rate: TaxRate, body: TaxRateIn) -> TaxRate:
    if body.is_default:
        context.db.execute(update(TaxRate).values(is_default=False))
    rate.name, rate.rate, rate.is_default = body.name, body.rate, body.is_default
    context.db.add(rate)
    log(context, "tax_rate.saved", name=body.name, rate=str(body.rate))
    context.db.commit()
    context.db.refresh(rate)
    return rate


def tax_rate(context: Context, rate_id: uuid.UUID) -> TaxRate:
    rate = context.db.get(TaxRate, rate_id)
    if not rate or rate.archived_at:
        raise HTTPException(404, "Tax rate not found.")
    return rate


@router.post("/tax-rates", response_model=TaxRateOut, status_code=201, operation_id="createTaxRate")
def create_tax_rate(body: TaxRateIn, context: Context = Depends(require("company.manage"))):
    return save_tax_rate(context, TaxRate(company_id=context.company_id), body)


@router.put("/tax-rates/{rate_id}", response_model=TaxRateOut, operation_id="updateTaxRate")
def update_tax_rate(
    rate_id: uuid.UUID,
    body: TaxRateIn,
    context: Context = Depends(require("company.manage")),
):
    return save_tax_rate(context, tax_rate(context, rate_id), body)


@router.delete("/tax-rates/{rate_id}", status_code=204, operation_id="deleteTaxRate")
def delete_tax_rate(rate_id: uuid.UUID, context: Context = Depends(require("company.manage"))):
    rate = tax_rate(context, rate_id)
    rate.archived_at, rate.is_default = datetime.now(UTC), False
    log(context, "tax_rate.removed", name=rate.name)
    context.db.commit()


def branding_row(context: Context) -> Branding:
    row = context.db.get(Branding, context.company_id)
    if not row:
        row = Branding(company_id=context.company_id)
        context.db.add(row)
        context.db.flush()
    return row


def branding_out(row: Branding | None) -> BrandingOut:
    if not row:
        return BrandingOut(has_logo=False, has_signature=False)
    return BrandingOut(
        **BrandingIn.model_validate(row).model_dump(),
        has_logo=row.logo_file_id is not None,
        has_signature=row.signature_file_id is not None,
    )


@router.get("/branding", response_model=BrandingOut, operation_id="getBranding")
def get_branding(context: Context = Depends(current_context)):
    return branding_out(context.db.get(Branding, context.company_id))


@router.put("/branding", response_model=BrandingOut, operation_id="updateBranding")
def update_branding(body: BrandingIn, context: Context = Depends(require("company.manage"))):
    row = branding_row(context)
    for key, value in body.model_dump().items():
        setattr(row, key, value)
    log(context, "branding.updated")
    context.db.commit()
    context.db.refresh(row)
    return branding_out(row)


@router.put("/branding/{kind}", response_model=BrandingOut, operation_id="uploadBrandingImage")
def upload_image(
    kind: ImageKind,
    file: UploadFile,
    context: Context = Depends(require("company.manage")),
):
    data = storage.clean_image(file)
    record = StoredFile(
        company_id=context.company_id,
        kind=kind,
        content_type="image/png",
        size=len(data),
        storage_key=storage.write(context.company_id, data, ".png"),
    )
    context.db.add(record)
    context.db.flush()
    row = branding_row(context)
    setattr(row, f"{kind}_file_id", record.id)
    log(context, f"branding.{kind}_uploaded")
    context.db.commit()
    context.db.refresh(row)
    return branding_out(row)


@router.delete("/branding/{kind}", response_model=BrandingOut, operation_id="removeBrandingImage")
def remove_image(kind: ImageKind, context: Context = Depends(require("company.manage"))):
    row = branding_row(context)
    setattr(row, f"{kind}_file_id", None)
    log(context, f"branding.{kind}_removed")
    context.db.commit()
    context.db.refresh(row)
    return branding_out(row)


@router.get("/branding/{kind}", operation_id="getBrandingImage", response_class=Response)
def get_image(kind: ImageKind, context: Context = Depends(current_context)):
    row = context.db.get(Branding, context.company_id)
    file_id = getattr(row, f"{kind}_file_id") if row else None
    record = context.db.get(StoredFile, file_id) if file_id else None
    data = storage.read(record.storage_key) if record else None
    if data is None:
        raise HTTPException(404, "No image has been uploaded.")
    return Response(data, media_type="image/png", headers={"Cache-Control": "private, no-store"})


@router.get(
    "/number-formats", response_model=list[NumberFormatData], operation_id="listNumberFormats"
)
def list_number_formats(context: Context = Depends(current_context)):
    return [
        NumberFormatData(
            doc_type=t, prefix=service.number_prefix(context.db, context.company_id, t)
        )
        for t in KINDS
    ]


@router.put(
    "/number-formats", response_model=list[NumberFormatData], operation_id="updateNumberFormats"
)
def update_number_formats(
    body: list[NumberFormatData], context: Context = Depends(require("company.manage"))
):
    for entry in body:
        context.db.merge(
            NumberFormat(
                company_id=context.company_id, doc_type=entry.doc_type, prefix=entry.prefix
            )
        )
    log(context, "numbering.updated")
    context.db.commit()
    return list_number_formats(context)
