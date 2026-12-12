import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
    false,
)
from sqlalchemy.dialects.postgresql import ARRAY, CITEXT
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, Record


def company_fk() -> Mapped[uuid.UUID]:
    return mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)


def same_company_fk(column: str, table: str) -> ForeignKeyConstraint:
    """A composite key makes it impossible to point at another company's row."""
    return ForeignKeyConstraint(
        ["company_id", column], [f"{table}.company_id", f"{table}.id"], ondelete="CASCADE"
    )


class User(Record, Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("company_id", "id"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    email: Mapped[str] = mapped_column(CITEXT, unique=True)
    name: Mapped[str]
    password_hash: Mapped[str]
    is_active: Mapped[bool] = mapped_column(default=True)
    failed_logins: Mapped[int] = mapped_column(default=0)
    locked_until: Mapped[datetime | None]
    is_operator: Mapped[bool] = mapped_column(default=False, server_default=false())
    deleted_at: Mapped[datetime | None]
    mfa_enabled: Mapped[bool] = mapped_column(default=False, server_default=false())
    mfa_secret: Mapped[str | None]
    mfa_last_step: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    mfa_recovery: Mapped[list[str]] = mapped_column(
        ARRAY(String), default=list, server_default="{}"
    )

    roles: Mapped[list["Role"]] = relationship(
        secondary="user_roles", lazy="selectin", viewonly=True
    )


class Role(Record, Base):
    __tablename__ = "roles"
    __table_args__ = (
        UniqueConstraint("company_id", "name"),
        UniqueConstraint("company_id", "id"),
    )

    company_id: Mapped[uuid.UUID] = company_fk()
    name: Mapped[str]
    description: Mapped[str] = mapped_column(default="")
    is_system: Mapped[bool] = mapped_column(default=False)

    grants: Mapped[list["RolePermission"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan"
    )


class RolePermission(Base):
    __tablename__ = "role_permissions"
    __table_args__ = (same_company_fk("role_id", "roles"),)

    company_id: Mapped[uuid.UUID] = mapped_column(index=True)
    role_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    permission: Mapped[str] = mapped_column(primary_key=True)


class UserRole(Base):
    __tablename__ = "user_roles"
    __table_args__ = (same_company_fk("user_id", "users"), same_company_fk("role_id", "roles"))

    company_id: Mapped[uuid.UUID] = mapped_column(index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    role_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)


class AuthSession(Record, Base):
    """One refresh token. Rotating it creates a new row in the same family."""

    __tablename__ = "sessions"
    __table_args__ = (same_company_fk("user_id", "users"), Index(None, "family_id"))

    company_id: Mapped[uuid.UUID] = mapped_column(index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(index=True)
    family_id: Mapped[uuid.UUID]
    refresh_hash: Mapped[str] = mapped_column(unique=True)
    client: Mapped[str]
    device_name: Mapped[str] = mapped_column(default="")
    expires_at: Mapped[datetime]
    rotated_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]


class Invitation(Record, Base):
    __tablename__ = "invitations"
    __table_args__ = (same_company_fk("role_id", "roles"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    email: Mapped[str] = mapped_column(CITEXT)
    role_id: Mapped[uuid.UUID]
    token_hash: Mapped[str] = mapped_column(unique=True)
    expires_at: Mapped[datetime]
    accepted_at: Mapped[datetime | None]


class PasswordReset(Record, Base):
    __tablename__ = "password_resets"
    __table_args__ = (same_company_fk("user_id", "users"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    user_id: Mapped[uuid.UUID]
    token_hash: Mapped[str] = mapped_column(unique=True)
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
