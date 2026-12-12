"""Sign-up, sign-in and token rotation. These run before a company is known."""

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import secrets_box, security, totp
from app.core.config import get_settings
from app.core.permissions import ADMIN_ROLE, DEFAULT_ROLES
from app.modules.audit import service as audit
from app.modules.billing import access
from app.modules.company.models import Company
from app.modules.identity.deps import permissions_of
from app.modules.identity.models import AuthSession, Role, RolePermission, User, UserRole
from app.modules.identity.schemas import Me, RoleRef, TokenResponse

MAX_FAILED_LOGINS = 8
LOCK_MINUTES = 15


class CodeRequired(HTTPException):
    """The password was right; a second step is needed. Clients look for `code`."""

    code = "mfa_required"

    def __init__(self) -> None:
        super().__init__(401, "Enter the code from your authenticator app.")


def now() -> datetime:
    return datetime.now(UTC)


def me(db: Session, user: User) -> Me:
    company = db.get_one(Company, user.company_id)
    return Me(
        id=user.id,
        name=user.name,
        email=user.email,
        company_id=company.id,
        company_name=company.name,
        currency=company.currency,
        roles=[RoleRef(id=r.id, name=r.name) for r in user.roles],
        permissions=sorted(permissions_of(user)),
        access=access.state_of(company),
        mfa_enabled=user.mfa_enabled,
        is_operator=user.is_operator,
    )


def start_session(
    db: Session,
    user: User,
    client: str,
    device_name: str = "",
    family_id: uuid.UUID | None = None,
) -> TokenResponse:
    """Adds a refresh token and commits."""
    settings = get_settings()
    refresh, refresh_hash = security.new_token()
    family_id = family_id or uuid.uuid4()
    db.add(
        AuthSession(
            company_id=user.company_id,
            user_id=user.id,
            family_id=family_id,
            refresh_hash=refresh_hash,
            client=client,
            device_name=device_name,
            expires_at=now() + timedelta(days=settings.refresh_token_days),
        )
    )
    db.commit()
    db.refresh(user)
    return TokenResponse(
        access_token=security.create_access_token(user.id, user.company_id, family_id),
        expires_in=settings.access_token_minutes * 60,
        refresh_token=refresh,
        user=me(db, user),
    )


def create_company(db: Session, company_name: str, name: str, email: str, password: str) -> User:
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists.")
    company = Company(name=company_name, legal_name=company_name, email=email)
    db.add(company)
    db.flush()

    roles: dict[str, Role] = {}
    for role_name, (description, permissions) in DEFAULT_ROLES.items():
        role = Role(company_id=company.id, name=role_name, description=description, is_system=True)
        db.add(role)
        db.flush()
        db.add_all(
            RolePermission(company_id=company.id, role_id=role.id, permission=p)
            for p in permissions
        )
        roles[role_name] = role

    user = User(
        company_id=company.id,
        email=email,
        name=name,
        password_hash=security.hash_password(password),
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:  # two sign-ups with the same email at once
        db.rollback()
        raise HTTPException(409, "An account with this email already exists.") from error
    db.add(UserRole(company_id=company.id, user_id=user.id, role_id=roles[ADMIN_ROLE].id))
    audit.record(db, company.id, user.id, "company.created", "company", company.id)
    db.flush()
    db.expire(user, ["roles"])
    return user


def count_failure(db: Session, user: User, ip: str | None) -> None:
    user.failed_logins += 1
    if user.failed_logins >= MAX_FAILED_LOGINS:
        user.locked_until = now() + timedelta(minutes=LOCK_MINUTES)
        user.failed_logins = 0
        audit.record(db, user.company_id, user.id, "auth.locked", "user", user.id, ip)
    db.commit()


def use_code(user: User, code: str) -> bool:
    """Accepts a current authenticator code once, or spends a recovery code."""
    code = code.replace(" ", "").replace("-", "").lower()
    secret = secrets_box.open_sealed(user.mfa_secret or "")
    if secret and len(code) == totp.DIGITS:
        step = totp.verify(secret, code, user.mfa_last_step)
        if step:
            user.mfa_last_step = step
            return True
    hashed = security.hash_token(code)
    if hashed in user.mfa_recovery:
        user.mfa_recovery = [h for h in user.mfa_recovery if h != hashed]
        return True
    return False


def authenticate(db: Session, email: str, password: str, ip: str | None, code: str = "") -> User:
    invalid = HTTPException(401, "Email or password is incorrect.")
    user = db.scalar(select(User).where(User.email == email).with_for_update())
    if not user:
        security.verify_password(security.DUMMY_HASH, password)
        raise invalid
    if user.locked_until and user.locked_until > now():
        raise invalid
    if not security.verify_password(user.password_hash, password):
        count_failure(db, user, ip)
        raise invalid
    if not user.is_active:
        raise invalid
    if db.get_one(Company, user.company_id).closed_at:
        raise HTTPException(401, access.MESSAGES["closed"])
    if user.mfa_enabled:
        if not code:
            raise CodeRequired()
        if not use_code(user, code):
            count_failure(db, user, ip)
            raise HTTPException(401, "That code is not right. Try the newest one.")
    user.failed_logins, user.locked_until = 0, None
    audit.record(db, user.company_id, user.id, "auth.login", "user", user.id, ip)
    return user


def revoke_family(db: Session, family_id: uuid.UUID) -> None:
    db.execute(
        update(AuthSession)
        .where(AuthSession.family_id == family_id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=now())
    )


def revoke_user(db: Session, user_id: uuid.UUID, keep_family: uuid.UUID | None = None) -> None:
    query = update(AuthSession).where(
        AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None)
    )
    if keep_family:
        query = query.where(AuthSession.family_id != keep_family)
    db.execute(query.values(revoked_at=now()))


def rotate(db: Session, refresh_token: str) -> TokenResponse:
    expired = HTTPException(401, "Your session has ended. Please sign in again.")
    current = db.scalar(
        select(AuthSession)
        .where(AuthSession.refresh_hash == security.hash_token(refresh_token))
        .with_for_update()
    )
    if not current or current.revoked_at or current.expires_at <= now():
        raise expired
    if current.rotated_at:
        # A used token came back: it may be stolen, so the whole sign-in ends.
        revoke_family(db, current.family_id)
        audit.record(
            db, current.company_id, current.user_id, "auth.token_reuse", "user", current.user_id
        )
        db.commit()
        raise expired
    user = db.get_one(User, current.user_id)
    if not user.is_active or db.get_one(Company, user.company_id).closed_at:
        raise expired
    current.rotated_at = now()
    return start_session(db, user, current.client, current.device_name, current.family_id)
