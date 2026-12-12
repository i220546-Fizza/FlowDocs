from fastapi import APIRouter, Response

from app.core.config import get_settings
from app.modules.system import service
from app.modules.system.schemas import AppConfig, Health, Readiness

router = APIRouter(tags=["system"])


@router.get("/health", response_model=Health, operation_id="getHealth")
def health() -> Health:
    """The API process is running."""
    return Health()


@router.get(
    "/health/ready",
    response_model=Readiness,
    responses={503: {"model": Readiness}},
    operation_id="getReadiness",
)
def readiness(response: Response) -> Readiness:
    """The API can reach its database and job queue."""
    database, queue = service.database_ready(), service.queue_ready()
    if not (database and queue):
        response.status_code = 503
    return Readiness(
        status="ok" if database and queue else "unavailable", database=database, queue=queue
    )


@router.get("/app-config", response_model=AppConfig, operation_id="getAppConfig")
def app_config() -> AppConfig:
    """Settings that installed mobile apps read at start-up."""
    return AppConfig(min_mobile_version=get_settings().min_mobile_version)
