import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core import ratelimit, secrets_box, security, totp
from app.core.config import get_settings
from app.core.database import get_system_session
from app.core.mail import send_system_mail
from app.core.permissions import ADMIN_ROLE
from app.modules.audit import service as audit
from app.modules.billing import access
from app.modules.company.models import Company
from app.modules.identity import service
from app.modules.identity.deps import Context, current_context
from app.modules.identity.models import (
    AuthSession,
    Invitation,
    PasswordReset,
    Role,
    User,
    UserRole,
)
from app.modules.identity.schemas import (
    AcceptInvitation,
    ForgotPassword,
    Login,
    Me,
    Message,
    MfaCode,
    MfaDisable,
    MfaSetup,
    PasswordCheck,
    RecoveryCodes,
    Refresh,
    ResetPassword,
    SessionOut,
    SignUp,
    TokenResponse,
)
from app.modules.notifications.models import Device, Notification, PushOptOut

router = APIRouter(prefix="/auth", tags=["auth"])

COOKIE = "flowdocs_refresh"
COOKIE_PATH = "/api/v1/auth"


def require_web_header(request: Request) -> None:
    """Cookie routes need a custom header, which another website cannot send (CSRF)."""
    if request.headers.get("x-flowdocs-client") != "web":
        raise HTTPException(403, "Missing client header.")


def deliver(response: Response, tokens: TokenResponse, client: str) -> TokenResponse:
    if client == "mobile":
        return tokens
    settings = get_settings()
    response.set_cookie(
        COOKIE,
        tokens.refresh_token or "",
        max_age=settings.refresh_token_days * 86400,
        path=COOKIE_PATH,
        httponly=True,
        secure=settings.is_deployed,
        samesite="lax",
    )
    return tokens.model_copy(update={"refresh_token": None})


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=201,
    operation_id="register",
    dependencies=[Depends(ratelimit.limit("register", 5, 3600))],
)
def register(body: SignUp, response: Response, db: Session = Depends(get_system_session)):
    user = service.create_company(db, body.company_name, body.name, body.email, body.password)
    return deliver(response, service.start_session(db, user, body.client), body.client)


@router.post(
    "/login",
    response_model=TokenResponse,
    operation_id="login",
    dependencies=[Depends(ratelimit.limit("login", 20, 300))],
)
def login(
    body: Login,
    request: Request,
    response: Response,
    db: Session = Depends(get_system_session),
):
    ratelimit.check(f"login-account:{body.email.lower()}", 10, 300)
    ip = request.client.host if request.client else None
    user = service.authenticate(db, body.email, body.password, ip, body.code)
    tokens = service.start_session(db, user, body.client, body.device_name)
    return deliver(response, tokens, body.client)


@router.post("/refresh", response_model=TokenResponse, operation_id="refresh")
def refresh(
    body: Refresh,
    request: Request,
    response: Response,
    db: Session = Depends(get_system_session),
):
    token, client = body.refresh_token, "mobile"
    if not token:
        require_web_header(request)
        token, client = request.cookies.get(COOKIE), "web"
    if not token:
        raise HTTPException(401, "Please sign in.")
    return deliver(response, service.rotate(db, token), client)


@router.post("/logout", status_code=204, operation_id="logout")
def logout(
    body: Refresh,
    request: Request,
    response: Response,
    db: Session = Depends(get_system_session),
):
    token = body.refresh_token
    if not token:
        require_web_header(request)
        token = request.cookies.get(COOKIE)
    if token:
        family = db.scalar(
            select(AuthSession.family_id).where(
                AuthSession.refresh_hash == security.hash_token(token)
            )
        )
        if family:
            service.revoke_family(db, family)
            db.commit()
    response.delete_cookie(COOKIE, path=COOKIE_PATH)


@router.post(
    "/password/forgot",
    response_model=Message,
    operation_id="forgotPassword",
    dependencies=[Depends(ratelimit.limit("forgot", 5, 900))],
)
def forgot_password(
    body: ForgotPassword, tasks: BackgroundTasks, db: Session = Depends(get_system_session)
):
    user = db.scalar(select(User).where(User.email == body.email, User.is_active))
    if user:
        token, token_hash = security.new_token()
        db.add(
            PasswordReset(
                company_id=user.company_id,
                user_id=user.id,
                token_hash=token_hash,
                expires_at=service.now() + timedelta(hours=1),
            )
        )
        db.commit()
        link = f"{get_settings().public_web_url}/reset-password#{token}"
        tasks.add_task(
            send_system_mail,
            user.email,
            "Reset your FlowDocs password",
            f"Open this link within one hour to choose a new password:\n\n{link}\n",
        )
    # The same answer either way, so addresses cannot be discovered.
    return Message(detail="If that account exists, a reset link has been sent.")


@router.post(
    "/password/reset",
    response_model=Message,
    operation_id="resetPassword",
    dependencies=[Depends(ratelimit.limit("reset", 10, 900))],
)
def reset_password(body: ResetPassword, db: Session = Depends(get_system_session)):
    reset = db.scalar(
        select(PasswordReset)
        .where(PasswordReset.token_hash == security.hash_token(body.token))
        .with_for_update()
    )
    if not reset or reset.used_at or reset.expires_at <= service.now():
        raise HTTPException(400, "This reset link is invalid or has expired.")
    user = db.get_one(User, reset.user_id)
    user.password_hash = security.hash_password(body.password)
    user.failed_logins, user.locked_until = 0, None
    reset.used_at = service.now()
    service.revoke_user(db, user.id)
    audit.record(db, user.company_id, user.id, "auth.password_reset", "user", user.id)
    db.commit()
    return Message(detail="Your password has been changed. Please sign in.")


@router.post(
    "/invitations/accept",
    response_model=TokenResponse,
    status_code=201,
    operation_id="acceptInvitation",
    dependencies=[Depends(ratelimit.limit("accept", 10, 900))],
)
def accept_invitation(
    body: AcceptInvitation, response: Response, db: Session = Depends(get_system_session)
):
    invitation = db.scalar(
        select(Invitation)
        .where(Invitation.token_hash == security.hash_token(body.token))
        .with_for_update()
    )
    if not invitation or invitation.accepted_at or invitation.expires_at <= service.now():
        raise HTTPException(400, "This invitation is invalid or has expired.")
    access.ensure_writable(db.get_one(Company, invitation.company_id))
    if db.scalar(select(User.id).where(User.email == invitation.email)):
        raise HTTPException(409, "An account with this email already exists.")
    user = User(
        company_id=invitation.company_id,
        email=invitation.email,
        name=body.name,
        password_hash=security.hash_password(body.password),
    )
    db.add(user)
    db.flush()
    db.add(UserRole(company_id=user.company_id, user_id=user.id, role_id=invitation.role_id))
    invitation.accepted_at = service.now()
    audit.record(db, user.company_id, user.id, "user.joined", "user", user.id)
    db.flush()
    db.expire(user, ["roles"])
    return deliver(response, service.start_session(db, user, body.client), body.client)


@router.get("/me", response_model=Me, operation_id="getMe")
def get_me(context: Context = Depends(current_context)):
    return service.me(context.db, context.user)


@router.get("/sessions", response_model=list[SessionOut], operation_id="listSessions")
def list_sessions(context: Context = Depends(current_context)):
    rows = context.db.scalars(
        select(AuthSession)
        .where(
            AuthSession.user_id == context.user.id,
            AuthSession.revoked_at.is_(None),
            AuthSession.rotated_at.is_(None),
            AuthSession.expires_at > service.now(),
        )
        .order_by(AuthSession.created_at.desc())
    )
    return [
        SessionOut(
            id=row.family_id,
            client=row.client,
            device_name=row.device_name,
            last_used_at=row.created_at,
            current=row.family_id == context.session_id,
        )
        for row in rows
    ]


@router.delete("/sessions/{session_id}", status_code=204, operation_id="revokeSession")
def revoke_session(session_id: uuid.UUID, context: Context = Depends(current_context)):
    family = context.db.scalar(
        select(AuthSession.family_id)
        .where(
            AuthSession.user_id == context.user.id,
            AuthSession.family_id == session_id,
        )
        .limit(1)
    )
    if not family:
        raise HTTPException(404, "Session not found.")
    service.revoke_family(context.db, family)
    context.db.commit()


def confirm_password(context: Context, password: str) -> None:
    ratelimit.check(f"confirm:{context.user.id}", 10, 900)
    if not security.verify_password(context.user.password_hash, password):
        raise HTTPException(403, "That password is not right.")


def record_own(context: Context, action: str) -> None:
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        action,
        "user",
        context.user.id,
        context.ip,
    )


@router.post("/mfa/setup", response_model=MfaSetup, operation_id="setupMfa")
def setup_mfa(body: PasswordCheck, context: Context = Depends(current_context)):
    confirm_password(context, body.password)
    if context.user.mfa_enabled:
        raise HTTPException(409, "Two-step sign-in is already on.")
    secret = totp.new_secret()
    context.user.mfa_secret = secrets_box.seal(secret)
    context.db.commit()
    return MfaSetup(secret=secret, uri=totp.uri(secret, context.user.email))


@router.post("/mfa/enable", response_model=RecoveryCodes, operation_id="enableMfa")
def enable_mfa(body: MfaCode, context: Context = Depends(current_context)):
    ratelimit.check(f"mfa:{context.user.id}", 10, 900)
    user = context.user
    secret = secrets_box.open_sealed(user.mfa_secret or "")
    step = totp.verify(secret, body.code.replace(" ", "")) if secret else None
    if user.mfa_enabled or not step:
        raise HTTPException(400, "That code is not right. Try the newest one.")
    codes = [secrets.token_hex(5) for _ in range(8)]
    user.mfa_enabled, user.mfa_last_step = True, step
    user.mfa_recovery = [security.hash_token(c) for c in codes]
    service.revoke_user(context.db, user.id, keep_family=context.session_id)
    record_own(context, "auth.mfa_enabled")
    context.db.commit()
    return RecoveryCodes(codes=codes)


@router.post("/mfa/disable", status_code=204, operation_id="disableMfa")
def disable_mfa(body: MfaDisable, context: Context = Depends(current_context)):
    confirm_password(context, body.password)
    user = context.user
    if not user.mfa_enabled or not service.use_code(user, body.code):
        raise HTTPException(400, "That code is not right. Try the newest one.")
    user.mfa_enabled, user.mfa_secret, user.mfa_recovery = False, None, []
    record_own(context, "auth.mfa_disabled")
    context.db.commit()


@router.post("/account/delete", status_code=204, operation_id="deleteAccount")
def delete_account(
    body: PasswordCheck, response: Response, context: Context = Depends(current_context)
):
    """Removes the person. Records they made stay, under the name "Deleted user"."""
    confirm_password(context, body.password)
    db, user = context.db, context.user
    db.execute(select(Company.id).where(Company.id == context.company_id).with_for_update())
    other_admin = db.scalar(
        select(User.id)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(User.id != user.id, User.is_active, Role.is_system, Role.name == ADMIN_ROLE)
        .limit(1)
    )
    is_admin = any(r.is_system and r.name == ADMIN_ROLE for r in user.roles)
    if is_admin and not other_admin:
        raise HTTPException(
            409,
            "You are the only Company Admin. Make someone else an admin, or close the company.",
        )
    record_own(context, "user.deleted")
    service.revoke_user(db, user.id)
    for model in (UserRole, Device, Notification, PushOptOut, PasswordReset):
        db.execute(delete(model).where(model.user_id == user.id))
    db.execute(delete(Invitation).where(Invitation.email == user.email))
    user.email = f"deleted-{user.id}@deleted.invalid"
    user.name = "Deleted user"
    user.password_hash = security.hash_password(secrets.token_urlsafe(32))
    user.is_active, user.is_operator = False, False
    user.mfa_enabled, user.mfa_secret, user.mfa_recovery = False, None, []
    user.deleted_at = service.now()
    db.commit()
    response.delete_cookie(COOKIE, path=COOKIE_PATH)
