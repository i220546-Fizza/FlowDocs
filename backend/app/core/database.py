"""Database engine, sessions and the tenant context that row-level security reads."""

import uuid
from collections.abc import Iterator
from datetime import datetime

from sqlalchemy import DateTime, MetaData, create_engine, event, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from app.core.config import get_settings

# Predictable constraint names keep Alembic migrations stable.
NAMING = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)
    type_annotation_map = {datetime: DateTime(timezone=True)}


class Record:
    """Columns every table has."""

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


engine = create_engine(
    get_settings().database_url,
    pool_pre_ping=True,
    connect_args={"connect_timeout": 3},
)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


@event.listens_for(Session, "after_begin")
def apply_tenant_context(session: Session, _transaction, connection) -> None:
    """Set for each transaction, so nothing leaks between requests on a pooled connection."""
    connection.execute(
        text(
            "SELECT set_config('app.company_id', :company, true),"
            " set_config('app.system', :system, true)"
        ),
        {
            "company": str(session.info.get("company_id") or ""),
            "system": "on" if session.info.get("system") else "off",
        },
    )


def set_tenant(session: Session, company_id: uuid.UUID) -> None:
    """Restrict a session to one company. Ends the current transaction to apply it."""
    session.commit()
    session.info.clear()
    session.info["company_id"] = company_id


def get_session() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session


def get_system_session() -> Iterator[Session]:
    """Sees every company. Only for sign-in flows, which run before a company is known."""
    with SessionLocal(info={"system": True}) as session:
        yield session


def check_tenant_isolation() -> None:
    """A deployed server refuses to run with a database role that skips row-level security."""
    if not get_settings().is_deployed:
        return
    with engine.connect() as connection:
        superuser, bypass = connection.execute(
            text("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")
        ).one()
    if superuser or bypass:
        raise RuntimeError(
            "The database user can bypass row-level security. Connect as an ordinary role."
        )
