from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.core.errors import register_error_handlers
from app.modules.system.router import router as system_router

API_PREFIX = "/api/v1"


def create_app() -> FastAPI:
    settings = get_settings()
    docs = None if settings.environment == "production" else f"{API_PREFIX}/docs"
    app = FastAPI(
        title="FlowDocs API",
        version="0.1.0",
        docs_url=docs,
        redoc_url=None,
        openapi_url=f"{API_PREFIX}/openapi.json" if docs else None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
    )
    register_error_handlers(app)
    app.include_router(system_router, prefix=API_PREFIX)
    return app


app = create_app()
