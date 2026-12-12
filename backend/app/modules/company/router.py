import uuid
from datetime import UTC, datetime
from typing import Annotated, Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import delete, select, update

from app.core import ratelimit, security
from app.core.permissions import ADMIN_ROLE
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.company import export
from app.modules.company.models import Company
from app.modules.identity.deps import Context, current_context, require
from app.modules.identity.models import AuthSession, User
from app.modules.notifications.models import Device

router = APIRouter()

Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class CompanyProfile(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    legal_name: Short = ""
    tax_number: Short = ""
    email: Short = ""
    phone: Short = ""
    address: Annotated[str, Field(max_length=500)] = ""
    city: Short = ""
    country: Short = "Pakistan"
    currency: Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")] = "PKR"
    timezone: Short = "Asia/Karachi"

    @field_validator("timezone")
    @classmethod
    def known_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("Unknown time zone") from error
        return value


class AuditEntry(BaseModel):
    id: uuid.UUID
    action: str
    entity: str
    actor_name: str | None
    data: dict[str, Any]
    created_at: datetime


@router.get("/company", response_model=CompanyProfile, operation_id="getCompany", tags=["company"])
def get_company(context: Context = Depends(current_context)):
    return context.db.get_one(Company, context.company_id)


@router.put(
    "/company", response_model=CompanyProfile, operation_id="updateCompany", tags=["company"]
)
def update_company(body: CompanyProfile, context: Context = Depends(require("company.manage"))):
    company = context.db.get_one(Company, context.company_id)
    changed = {k: v for k, v in body.model_dump().items() if getattr(company, k) != v}
    for key, value in changed.items():
        setattr(company, key, value)
    if changed:
        audit.record(
            context.db,
            context.company_id,
            context.user.id,
            "company.updated",
            "company",
            company.id,
            context.ip,
            fields=sorted(changed),
        )
    context.db.commit()
    return company


@router.get(
    "/audit-logs", response_model=list[AuditEntry], operation_id="listAuditLogs", tags=["audit"]
)
def list_audit_logs(
    limit: int = Query(50, ge=1, le=200),
    before: datetime | None = None,
    context: Context = Depends(require("audit.view")),
):
    query = (
        select(AuditLog, User.name)
        .outerjoin(User, User.id == AuditLog.actor_id)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    )
    if before:
        query = query.where(AuditLog.created_at < before)
    return [
        AuditEntry(
            id=log.id,
            action=log.action,
            entity=log.entity,
            actor_name=name,
            data=log.data,
            created_at=log.created_at,
        )
        for log, name in context.db.execute(query)
    ]


class CloseCompany(BaseModel):
    password: str = Field(max_length=128)
    company_name: str = Field(max_length=120)
    """Typed again by the person, so a company is not closed by accident."""


@router.post("/company/close", status_code=204, operation_id="closeCompany", tags=["company"])
def close_company(body: CloseCompany, context: Context = Depends(require("company.manage"))):
    """Signs everyone out. The data is deleted after the waiting period."""
    if not any(r.is_system and r.name == ADMIN_ROLE for r in context.user.roles):
        raise HTTPException(403, "Only a Company Admin can close the company.")
    ratelimit.check(f"confirm:{context.user.id}", 10, 900)
    if not security.verify_password(context.user.password_hash, body.password):
        raise HTTPException(403, "That password is not right.")
    db = context.db
    company = db.get_one(Company, context.company_id)
    if body.company_name.strip() != company.name:
        raise HTTPException(422, "The company name does not match.")
    company.closed_at = datetime.now(UTC)
    db.execute(
        update(AuthSession)
        .where(AuthSession.revoked_at.is_(None))
        .values(revoked_at=company.closed_at)
    )
    db.execute(delete(Device))
    audit.record(
        db, company.id, context.user.id, "company.closed", "company", company.id, context.ip
    )
    db.commit()


@router.get(
    "/company/export",
    operation_id="exportCompany",
    tags=["company"],
    response_class=StreamingResponse,
)
def export_company(context: Context = Depends(require("company.manage"))):
    # It holds every record, so only those who see the whole company may take it.
    if not any(r.is_system and r.name == ADMIN_ROLE for r in context.user.roles):
        raise HTTPException(403, "Only a Company Admin can export the company.")
    ratelimit.check(f"export:{context.company_id}", 5, 3600)
    archive = export.build(context.db)
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        "company.exported",
        "company",
        context.company_id,
        context.ip,
    )
    context.db.commit()
    return StreamingResponse(
        archive,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="flowdocs-export.zip"'},
    )
