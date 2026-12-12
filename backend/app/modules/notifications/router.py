import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import delete, func, select, update

from app.core.database import SessionLocal
from app.modules.identity.deps import Context, current_context
from app.modules.notifications.models import Device, Notification, PushOptOut
from app.modules.notifications.service import KINDS

router = APIRouter(tags=["notifications"])


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: str
    title: str
    body: str
    document_id: uuid.UUID | None
    read_at: datetime | None
    created_at: datetime


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    unread: int


class Preference(BaseModel):
    kind: str
    label: str
    push: bool


class PreferenceIn(BaseModel):
    push: bool


class DeviceIn(BaseModel):
    push_token: Annotated[str, StringConstraints(pattern=r"^Expo(nent)?PushToken\[.{1,200}\]$")]
    platform: Literal["ios", "android"]


@router.get("/notifications", response_model=NotificationPage, operation_id="listNotifications")
def list_notifications(
    limit: int = Query(30, ge=1, le=100), context: Context = Depends(current_context)
):
    mine = Notification.user_id == context.user.id
    rows = context.db.scalars(
        select(Notification).where(mine).order_by(Notification.created_at.desc()).limit(limit)
    ).all()
    unread = context.db.scalar(
        select(func.count()).select_from(Notification).where(mine, Notification.read_at.is_(None))
    )
    return NotificationPage(
        items=[NotificationOut.model_validate(r) for r in rows], unread=unread or 0
    )


@router.post("/notifications/read-all", status_code=204, operation_id="readAllNotifications")
def read_all(context: Context = Depends(current_context)):
    context.db.execute(
        update(Notification)
        .where(Notification.user_id == context.user.id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(UTC))
    )
    context.db.commit()


@router.post(
    "/notifications/{notification_id}/read", status_code=204, operation_id="readNotification"
)
def read_one(notification_id: uuid.UUID, context: Context = Depends(current_context)):
    row = context.db.get(Notification, notification_id)
    if not row or row.user_id != context.user.id:
        raise HTTPException(404, "Notification not found.")
    row.read_at = row.read_at or datetime.now(UTC)
    context.db.commit()


@router.get(
    "/notification-preferences", response_model=list[Preference], operation_id="listPreferences"
)
def preferences(context: Context = Depends(current_context)):
    off = set(
        context.db.scalars(select(PushOptOut.kind).where(PushOptOut.user_id == context.user.id))
    )
    return [Preference(kind=k, label=v, push=k not in off) for k, v in KINDS.items()]


@router.put("/notification-preferences/{kind}", status_code=204, operation_id="setPreference")
def set_preference(kind: str, body: PreferenceIn, context: Context = Depends(current_context)):
    if kind not in KINDS:
        raise HTTPException(404, "Unknown notification type.")
    context.db.execute(
        delete(PushOptOut).where(PushOptOut.user_id == context.user.id, PushOptOut.kind == kind)
    )
    if not body.push:
        context.db.add(
            PushOptOut(company_id=context.company_id, user_id=context.user.id, kind=kind)
        )
    context.db.commit()


@router.post("/devices", status_code=204, operation_id="registerDevice")
def register_device(body: DeviceIn, context: Context = Depends(current_context)):
    # A shared phone may have been registered by someone in another company.
    with SessionLocal(info={"system": True}) as system:
        system.execute(delete(Device).where(Device.push_token == body.push_token))
        system.commit()
    context.db.add(
        Device(
            company_id=context.company_id,
            user_id=context.user.id,
            push_token=body.push_token,
            platform=body.platform,
            session_family=context.session_id,
        )
    )
    context.db.commit()
