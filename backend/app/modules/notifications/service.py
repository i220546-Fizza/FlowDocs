"""In-app notifications, pushed to phones by the worker."""

import logging
import uuid
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.permissions import ADMIN_ROLE
from app.modules.identity.models import AuthSession, Role, RolePermission, User, UserRole
from app.modules.notifications.models import Device, Notification, PushOptOut

logger = logging.getLogger("flowdocs")

KINDS = {
    "approval_requested": "A document is waiting for your approval",
    "approval_decided": "Your document was approved or rejected",
    "email_failed": "An email could not be delivered",
    "incoming_received": "A received document is waiting for review",
    "workflow_notice": "An automation sent you a notice",
    "workflow_failed": "An automation you set up failed",
}
EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def users_with(db: Session, permission: str) -> list[uuid.UUID]:
    admins = (
        select(UserRole.user_id)
        .join(Role, Role.id == UserRole.role_id)
        .where(Role.is_system, Role.name == ADMIN_ROLE)
    )
    granted = (
        select(UserRole.user_id)
        .join(RolePermission, RolePermission.role_id == UserRole.role_id)
        .where(RolePermission.permission == permission)
    )
    return list(
        db.scalars(select(User.id).where(User.is_active, User.id.in_(admins.union(granted))))
    )


def notify(
    db: Session,
    company_id: uuid.UUID,
    user_ids: list[uuid.UUID],
    kind: str,
    title: str,
    body: str = "",
    document_id: uuid.UUID | None = None,
) -> None:
    """Added to the caller's transaction."""
    db.add_all(
        Notification(
            company_id=company_id,
            user_id=user_id,
            kind=kind,
            title=title,
            body=body,
            document_id=document_id,
        )
        for user_id in set(user_ids)
    )


def push_pending(db: Session) -> int:
    """Sends recent unpushed notifications through Expo. Needs a system session."""
    rows = db.scalars(
        select(Notification)
        .where(
            Notification.pushed_at.is_(None),
            Notification.created_at > datetime.now(UTC) - timedelta(hours=1),
        )
        .order_by(Notification.created_at)
        .limit(100)
        .with_for_update(skip_locked=True)
    ).all()
    messages = []
    for row in rows:
        if db.get(PushOptOut, (row.user_id, row.kind)):
            continue
        # Only phones whose sign-in is still valid receive anything.
        tokens = db.scalars(
            select(Device.push_token).where(
                Device.user_id == row.user_id,
                Device.session_family.in_(
                    select(AuthSession.family_id).where(
                        AuthSession.revoked_at.is_(None),
                        AuthSession.expires_at > datetime.now(UTC),
                    )
                ),
            )
        )
        messages += [
            {
                "to": token,
                "title": row.title,
                "body": row.body,
                "data": {"documentId": str(row.document_id) if row.document_id else None},
            }
            for token in tokens
        ]
    if messages:
        try:
            response = httpx.post(EXPO_PUSH_URL, json=messages, timeout=20)
            response.raise_for_status()
            for message, ticket in zip(messages, response.json().get("data", []), strict=False):
                if (ticket.get("details") or {}).get("error") == "DeviceNotRegistered":
                    db.execute(delete(Device).where(Device.push_token == message["to"]))
        except (httpx.HTTPError, ValueError):
            logger.warning("Push delivery failed; will retry", exc_info=True)
            db.rollback()
            return 0
    for row in rows:
        row.pushed_at = datetime.now(UTC)
    db.commit()
    return len(messages)
