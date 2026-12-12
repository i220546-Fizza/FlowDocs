"""Imports every model so that Alembic and relationship lookups see them all."""

from app.modules.audit.models import AuditLog
from app.modules.company.models import Company
from app.modules.documents.models import (
    Branding,
    Document,
    DocumentEvent,
    DocumentItem,
    IdempotencyKey,
    NumberFormat,
    NumberSequence,
    TaxRate,
)
from app.modules.files.models import StoredFile
from app.modules.identity.models import (
    AuthSession,
    Invitation,
    PasswordReset,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.modules.parties.models import Contact, Customer, Vendor

__all__ = [
    "AuditLog",
    "AuthSession",
    "Branding",
    "Contact",
    "Customer",
    "Document",
    "DocumentEvent",
    "DocumentItem",
    "IdempotencyKey",
    "NumberFormat",
    "NumberSequence",
    "StoredFile",
    "TaxRate",
    "Vendor",
    "Company",
    "Invitation",
    "PasswordReset",
    "Role",
    "RolePermission",
    "User",
    "UserRole",
]
