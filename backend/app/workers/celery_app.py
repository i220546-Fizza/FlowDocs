"""Celery application for background and scheduled jobs."""

from celery import Celery

from app.core.config import get_settings

celery_app = Celery("flowdocs", broker=get_settings().redis_url, backend=get_settings().redis_url)
celery_app.conf.update(
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    result_expires=3600,
    timezone="UTC",
    imports=("app.workers.tasks",),
)
