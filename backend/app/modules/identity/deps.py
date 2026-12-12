"""Who is calling, what they may do, and a database session locked to their company."""

import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.permissions import ADMIN_ROLE, PERMISSIONS
from app.core.security import read_access_token
from app.modules.identity.models import AuthSession, User

bearer = HTTPBearer(auto_error=False)


def permissions_of(user: User) -> set[str]:
    granted: set[str] = set()
    for role in user.roles:
        if role.is_system and role.name == ADMIN_ROLE:
            return set(PERMISSIONS)
        granted.update(g.permission for g in role.grants if g.permission in PERMISSIONS)
    return granted


@dataclass
class Context:
    db: Session
    user: User
    company_id: uuid.UUID
    session_id: uuid.UUID
    permissions: set[str]
    ip: str | None


def unauthorized() -> HTTPException:
    return HTTPException(401, "Please sign in again.", headers={"WWW-Authenticate": "Bearer"})


def current_context(
    request: Request, credentials: HTTPAuthorizationCredentials | None = Depends(bearer)
) -> Iterator[Context]:
    claims = read_access_token(credentials.credentials) if credentials else None
    if not claims:
        raise unauthorized()
    with SessionLocal(info={"company_id": claims["cid"]}) as db:
        user = db.get(User, claims["sub"])
        # Looked up on every request so that sign-out and disabling take effect at once.
        live = db.scalar(
            select(AuthSession.id)
            .where(
                AuthSession.family_id == claims["sid"],
                AuthSession.user_id == claims["sub"],
                AuthSession.revoked_at.is_(None),
                AuthSession.expires_at > datetime.now(UTC),
            )
            .limit(1)
        )
        if not user or not user.is_active or not live:
            raise unauthorized()
        yield Context(
            db=db,
            user=user,
            company_id=claims["cid"],
            session_id=claims["sid"],
            permissions=permissions_of(user),
            ip=request.client.host if request.client else None,
        )


def require(permission: str):
    if permission not in PERMISSIONS:
        raise ValueError(f"Unknown permission {permission}")

    def dependency(context: Context = Depends(current_context)) -> Context:
        if permission not in context.permissions:
            raise HTTPException(403, "You do not have permission to do this.")
        return context

    return dependency
