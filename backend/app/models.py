"""Imports every model so that Alembic and relationship lookups see them all."""

from app.modules.audit.models import AuditLog
from app.modules.billing.models import PaymentClaim, Plan, PlatformSettings
from app.modules.company.models import Company
from app.modules.documents.models import (
    Approval,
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
from app.modules.intake.models import InboundAddress, IncomingDocument
from app.modules.messaging.models import EmailAccount, EmailLog, EmailTemplate
from app.modules.notifications.models import Device, Notification, PushOptOut
from app.modules.parties.models import Contact, Customer, Vendor
from app.modules.payments.models import Allocation, Payment
from app.modules.workflows.models import (
    Execution,
    OutboxEvent,
    Step,
    Workflow,
    WorkflowVersion,
)

__all__ = [
    "Allocation",
    "PaymentClaim",
    "Plan",
    "PlatformSettings",
    "Payment",
    "Approval",
    "InboundAddress",
    "IncomingDocument",
    "Execution",
    "OutboxEvent",
    "Step",
    "Workflow",
    "WorkflowVersion",
    "Device",
    "EmailAccount",
    "EmailLog",
    "EmailTemplate",
    "Notification",
    "PushOptOut",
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
