"""SQL that migrations use to switch on row-level security."""

from alembic import op

VISIBLE = (
    "current_setting('app.system', true) = 'on' OR "
    "{column} = NULLIF(current_setting('app.company_id', true), '')::uuid"
)


def enable_shared(table: str) -> None:
    """For platform tables: every company may read them, only the operator may write."""
    system = "current_setting('app.system', true) = 'on'"
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY everyone_reads ON {table} FOR SELECT USING (true)")
    op.execute(f"CREATE POLICY operator_writes ON {table} USING ({system}) WITH CHECK ({system})")


def enable(table: str, column: str = "company_id", append_only: bool = False) -> None:
    rule = VISIBLE.format(column=column)
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    # FORCE applies the policy to the table owner too, which is what the API connects as.
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    if append_only:
        op.execute(f"CREATE POLICY tenant_read ON {table} FOR SELECT USING ({rule})")
        op.execute(f"CREATE POLICY tenant_add ON {table} FOR INSERT WITH CHECK ({rule})")
    else:
        op.execute(f"CREATE POLICY tenant ON {table} USING ({rule}) WITH CHECK ({rule})")
