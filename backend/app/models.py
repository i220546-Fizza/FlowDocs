"""Imports every model so that Alembic and relationship lookups see them all."""

from app.modules.audit.models import AuditLog
from app.modules.company.models import Company
from app.modules.identity.models import (
    AuthSession,
    Invitation,
    PasswordReset,
    Role,
    RolePermission,
    User,
    UserRole,
)

__all__ = [
    "AuditLog",
    "AuthSession",
    "Company",
    "Invitation",
    "PasswordReset",
    "Role",
    "RolePermission",
    "User",
    "UserRole",
]
