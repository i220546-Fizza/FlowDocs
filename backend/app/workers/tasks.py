from app.workers.celery_app import celery_app


@celery_app.task(name="system.ping")
def ping() -> str:
    """Lets operators confirm that a worker is consuming jobs."""
    return "pong"
