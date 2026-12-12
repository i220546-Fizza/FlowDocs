"""Permission codes and the roles every new company starts with."""

PERMISSIONS: dict[str, str] = {
    "company.manage": "Edit company profile and settings",
    "users.view": "See users and roles",
    "users.manage": "Invite, edit and disable users",
    "roles.manage": "Create and edit roles",
    "audit.view": "Read the audit log",
}

ADMIN_ROLE = "Company Admin"  # Always holds every permission and cannot be edited.

DEFAULT_ROLES: dict[str, tuple[str, list[str]]] = {
    ADMIN_ROLE: ("Full control of the company account", list(PERMISSIONS)),
    "Manager": ("Approves documents and oversees the team", ["users.view", "audit.view"]),
    "Accounts Department": ("Handles invoices and payments", []),
    "Employee": ("Prepares documents", []),
}
