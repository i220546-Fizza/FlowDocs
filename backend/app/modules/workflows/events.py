import uuid

from sqlalchemy.orm import Session

from app.modules.workflows.models import OutboxEvent


def emit(
    db: Session,
    company_id: uuid.UUID,
    type: str,
    document_id: uuid.UUID | None = None,
    incoming_id: uuid.UUID | None = None,
) -> None:
    """Added to the caller's transaction."""
    db.add(
        OutboxEvent(
            company_id=company_id, type=type, document_id=document_id, incoming_id=incoming_id
        )
    )
