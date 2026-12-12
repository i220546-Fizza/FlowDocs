import uuid

from sqlalchemy.orm import Session

from app.modules.audit.models import AuditLog


def record(
    session: Session,
    company_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    action: str,
    entity: str,
    entity_id: uuid.UUID | None = None,
    ip: str | None = None,
    **data: object,
) -> None:
    """Added to the caller's transaction, so the change and its record commit together."""
    session.add(
        AuditLog(
            company_id=company_id,
            actor_id=actor_id,
            action=action,
            entity=entity,
            entity_id=entity_id,
            ip=ip,
            data=data,
        )
    )
