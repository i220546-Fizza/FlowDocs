"""Hands work to Celery without failing the request when the queue is down."""

import logging
import uuid

logger = logging.getLogger("flowdocs")


def dispatch_email(company_id: uuid.UUID, log_id: uuid.UUID) -> None:
    from app.workers.tasks import send_email

    try:
        send_email.apply_async((str(company_id), str(log_id)), retry=False)
    except Exception:  # the minute-by-minute sweep will pick it up
        logger.warning("Could not queue email %s", log_id, exc_info=True)
