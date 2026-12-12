"""Permission codes and the roles every new company starts with."""

PERMISSIONS: dict[str, str] = {
    "company.manage": "Edit company profile and settings",
    "users.view": "See users and roles",
    "users.manage": "Invite, edit and disable users",
    "roles.manage": "Create and edit roles",
    "audit.view": "Read the audit log",
    "parties.view": "See customers and vendors",
    "parties.manage": "Add and edit customers and vendors",
    "documents.view": "See documents and download PDFs",
    "documents.manage": "Create and edit draft documents",
    "documents.approve": "Approve documents",
    "documents.void": "Void approved documents",
    "email.send": "Email documents and see delivery logs",
    "incoming.view": "See received documents",
    "incoming.manage": "Upload, check and file received documents",
    "payments.view": "See payments, balances and financial reports",
    "payments.manage": "Record and reverse payments",
    "workflows.view": "See automations and their history",
    "workflows.manage": "Create and change automations",
}

ADMIN_ROLE = "Company Admin"  # Always holds every permission and cannot be edited.

_PREPARE = ["parties.view", "documents.view", "documents.manage"]
_SEND = "email.send"

DEFAULT_ROLES: dict[str, tuple[str, list[str]]] = {
    ADMIN_ROLE: ("Full control of the company account", list(PERMISSIONS)),
    "Manager": (
        "Approves documents and oversees the team",
        [
            *_PREPARE,
            _SEND,
            "parties.manage",
            "documents.approve",
            "users.view",
            "audit.view",
            "workflows.view",
            "workflows.manage",
            "payments.view",
            "payments.manage",
            "incoming.view",
            "incoming.manage",
        ],
    ),
    "Accounts Department": (
        "Handles invoices and payments",
        [
            *_PREPARE,
            _SEND,
            "parties.manage",
            "workflows.view",
            "payments.view",
            "payments.manage",
            "incoming.view",
            "incoming.manage",
        ],
    ),
    "Employee": ("Prepares documents", _PREPARE),
}
