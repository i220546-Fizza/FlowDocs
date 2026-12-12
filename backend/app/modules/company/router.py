import uuid
from datetime import datetime
from typing import Annotated, Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import select

from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.company.models import Company
from app.modules.identity.deps import Context, current_context, require
from app.modules.identity.models import User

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
