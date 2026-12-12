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
    broker_connection_timeout=2,
    broker_transport_options={"socket_connect_timeout": 2},
    beat_schedule={
        "purge-closed-companies": {"task": "company.purge", "schedule": 86400.0},
        "read-waiting-files": {"task": "intake.sweep", "schedule": 60.0},
        "run-workflows": {"task": "workflows.run", "schedule": 30.0},
        "scan-timed-workflows": {"task": "workflows.scan", "schedule": 900.0},
        "send-due-emails": {"task": "email.sweep", "schedule": 60.0},
        "push-notifications": {"task": "notifications.push", "schedule": 30.0},
    },
)
