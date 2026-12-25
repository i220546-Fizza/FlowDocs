"""Hands work to Celery without failing the request when the queue is down."""

import logging
import uuid

from app.modules.messaging import service

logger = logging.getLogger("flowdocs")


def dispatch_email(company_id: uuid.UUID, log_id: uuid.UUID) -> None:
    from app.workers.tasks import send_email

    try:
        send_email.apply_async((str(company_id), str(log_id)), retry=False)
    except Exception:
        # Without a queue there is no scheduler to retry either, so send now and report the result.
        logger.warning("No queue for email %s; sending from this process", log_id, exc_info=True)
        service.deliver(company_id, log_id, retries=False)


def dispatch_workflows() -> None:
    from app.workers.tasks import run_workflows

    try:
        run_workflows.apply_async(retry=False)
    except Exception:  # the sweep will pick it up
        logger.warning("Could not queue workflows", exc_info=True)


def dispatch_reading(company_id: uuid.UUID, incoming_id: uuid.UUID) -> None:
    from app.workers.tasks import read_incoming

    try:
        read_incoming.apply_async((str(company_id), str(incoming_id)), retry=False)
    except Exception:  # the sweep will pick it up
        logger.warning("Could not queue reading of %s", incoming_id, exc_info=True)
