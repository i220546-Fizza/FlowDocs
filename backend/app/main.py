from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.core.database import check_tenant_isolation
from app.core.errors import register_error_handlers
from app.modules.analytics.router import router as analytics_router
from app.modules.billing.router import router as billing_router
from app.modules.company.router import router as company_router
from app.modules.documents.router import public as pdf_router
from app.modules.documents.router import router as documents_router
from app.modules.documents.settings_router import router as document_settings_router
from app.modules.identity.admin_router import router as identity_admin_router
from app.modules.identity.auth_router import router as auth_router
from app.modules.intake.router import router as intake_router
from app.modules.messaging.router import router as email_router
from app.modules.notifications.router import router as notifications_router
from app.modules.parties.router import customers as customers_router
from app.modules.parties.router import vendors as vendors_router
from app.modules.payments.router import router as payments_router
from app.modules.platform.router import router as platform_router
from app.modules.system.router import router as system_router
from app.modules.workflows.router import router as workflows_router

API_PREFIX = "/api/v1"


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    check_tenant_isolation()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    docs = None if settings.environment == "production" else f"{API_PREFIX}/docs"
    app = FastAPI(
        title="FlowDocs API",
        lifespan=lifespan,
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
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-FlowDocs-Client"],
    )
    register_error_handlers(app)
    for router in (
        system_router,
        auth_router,
        identity_admin_router,
        company_router,
        customers_router,
        vendors_router,
        documents_router,
        pdf_router,
        document_settings_router,
        email_router,
        notifications_router,
        workflows_router,
        payments_router,
        analytics_router,
        intake_router,
        billing_router,
        platform_router,
    ):
        app.include_router(router, prefix=API_PREFIX)
    return app


app = create_app()
