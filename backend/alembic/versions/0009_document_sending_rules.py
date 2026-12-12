"""When invoices and quotations need approval and are emailed

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa

from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

RULES = {
    "invoice_needs_approval": True,
    "quotation_needs_approval": True,
    "invoice_auto_send": True,
    "quotation_auto_send": False,
}


def upgrade() -> None:
    for name, default in RULES.items():
        op.add_column(
            "companies",
            sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.text(str(default))),
        )


def downgrade() -> None:
    for name in RULES:
        op.drop_column("companies", name)
