import uuid

import app.models  # noqa: F401
from app.core.database import SessionLocal
from app.modules.messaging import service
from app.modules.notifications import service as notifications
from app.workers.celery_app import celery_app


@celery_app.task(name="system.ping")
def ping() -> str:
    """Lets operators confirm that a worker is consuming jobs."""
    return "pong"


@celery_app.task(name="email.send", ignore_result=True)
def send_email(company_id: str, log_id: str) -> None:
    service.deliver(uuid.UUID(company_id), uuid.UUID(log_id))


@celery_app.task(name="email.sweep", ignore_result=True)
def sweep_emails() -> None:
    """Picks up retries and anything that could not be queued when it was created."""
    for company_id, log_id in service.due_emails():
        service.deliver(company_id, log_id)


@celery_app.task(name="notifications.push", ignore_result=True)
def push_notifications() -> None:
    with SessionLocal(info={"system": True}) as session:
        notifications.push_pending(session)
