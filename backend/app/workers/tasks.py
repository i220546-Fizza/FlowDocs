import uuid

from celery.signals import worker_init

import app.models  # noqa: F401
from app.core.database import SessionLocal, check_tenant_isolation
from app.modules.company import lifecycle
from app.modules.intake import service as intake
from app.modules.messaging import service
from app.modules.notifications import service as notifications
from app.modules.workflows import engine as workflows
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


@celery_app.task(name="workflows.run", ignore_result=True)
def run_workflows() -> None:
    workflows.process_outbox()
    for company_id, log_id in workflows.run_pending():
        service.deliver(company_id, log_id)


@celery_app.task(name="workflows.scan", ignore_result=True)
def scan_workflows() -> None:
    """Finds invoices and quotations that have reached a timed trigger."""
    workflows.scan_timed()
    run_workflows()


@celery_app.task(name="intake.read", ignore_result=True)
def read_incoming(company_id: str, incoming_id: str) -> None:
    intake.process(uuid.UUID(company_id), uuid.UUID(incoming_id))
    run_workflows()


@celery_app.task(name="intake.sweep", ignore_result=True)
def sweep_incoming() -> None:
    for company_id, incoming_id in intake.waiting():
        intake.process(company_id, incoming_id)


@celery_app.task(name="company.purge", ignore_result=True)
def purge_companies() -> None:
    lifecycle.purge_closed()


@worker_init.connect
def refuse_unsafe_database(**_: object) -> None:
    try:
        check_tenant_isolation()
    except RuntimeError as error:
        # Celery only logs ordinary errors raised here; exiting stops the worker.
        raise SystemExit(str(error)) from error
