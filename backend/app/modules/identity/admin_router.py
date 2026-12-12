"""Users, invitations, roles and the audit log of the caller's company."""

import uuid
from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.core import security
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.mail import send_system_mail
from app.core.permissions import ADMIN_ROLE, PERMISSIONS
from app.modules.audit import service as audit
from app.modules.billing import access
from app.modules.company.models import Company
from app.modules.identity import service
from app.modules.identity.deps import Context, permissions_of, require
from app.modules.identity.models import Invitation, Role, RolePermission, User, UserRole
from app.modules.identity.schemas import (
    InvitationOut,
    Invite,
    PermissionOut,
    RoleIn,
    RoleOut,
    RoleRef,
    UserOut,
    UserUpdate,
)

router = APIRouter()


def is_admin_role(role: Role) -> bool:
    return role.is_system and role.name == ADMIN_ROLE


def role_permissions(role: Role) -> set[str]:
    if is_admin_role(role):
        return set(PERMISSIONS)
    return {g.permission for g in role.grants if g.permission in PERMISSIONS}


def role_out(role: Role) -> RoleOut:
    return RoleOut(
        id=role.id,
        name=role.name,
        description=role.description,
        permissions=sorted(role_permissions(role)),
        is_system=role.is_system,
        locked=is_admin_role(role),
    )


def user_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        is_active=user.is_active,
        roles=[RoleRef(id=r.id, name=r.name) for r in user.roles],
    )


def get_role(context: Context, role_id: uuid.UUID) -> Role:
    role = context.db.get(Role, role_id)
    if not role:  # row-level security hides other companies' roles
        raise HTTPException(404, "Role not found.")
    return role


def ensure_within_own(context: Context, permissions: set[str]) -> None:
    """Nobody can hand out, or take over, more access than they have."""
    if not permissions <= context.permissions:
        raise HTTPException(403, "This includes permissions that you do not have.")


@router.get("/users", response_model=list[UserOut], operation_id="listUsers", tags=["users"])
def list_users(context: Context = Depends(require("users.view"))):
    return [
        user_out(u)
        for u in context.db.scalars(
            select(User).where(User.deleted_at.is_(None)).order_by(User.name)
        )
    ]


@router.patch("/users/{user_id}", response_model=UserOut, operation_id="updateUser", tags=["users"])
def update_user(
    user_id: uuid.UUID, body: UserUpdate, context: Context = Depends(require("users.manage"))
):
    db = context.db
    # Locking the company row stops two admins from removing each other at the same moment.
    db.execute(select(Company.id).where(Company.id == context.company_id).with_for_update())
    user = db.get(User, user_id)
    if not user or user.deleted_at:
        raise HTTPException(404, "User not found.")
    ensure_within_own(context, permissions_of(user))
    if body.is_active is False and user.id == context.user.id:
        raise HTTPException(409, "You cannot disable your own account.")

    if body.name is not None:
        user.name = body.name
    if body.role_ids is not None:
        roles = [get_role(context, role_id) for role_id in set(body.role_ids)]
        for role in roles:
            ensure_within_own(context, role_permissions(role))
        db.execute(delete(UserRole).where(UserRole.user_id == user.id))
        db.add_all(
            UserRole(company_id=context.company_id, user_id=user.id, role_id=r.id) for r in roles
        )
    if body.is_active is not None:
        if body.is_active and not user.is_active:
            access.ensure_seat(db, context.company_id)
        user.is_active = body.is_active
        if not user.is_active:
            service.revoke_user(db, user.id)
    db.flush()

    admins = db.scalar(
        select(User.id)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(User.is_active, Role.is_system, Role.name == ADMIN_ROLE)
        .limit(1)
    )
    if not admins:
        db.rollback()
        raise HTTPException(409, "The company needs at least one active Company Admin.")
    audit.record(
        db,
        context.company_id,
        context.user.id,
        "user.updated",
        "user",
        user.id,
        context.ip,
        **body.model_dump(mode="json", exclude_none=True),
    )
    db.commit()
    db.refresh(user)
    db.refresh(user, ["roles"])
    return user_out(user)


@router.get(
    "/invitations",
    response_model=list[InvitationOut],
    operation_id="listInvitations",
    tags=["users"],
)
def list_invitations(context: Context = Depends(require("users.view"))):
    rows = context.db.execute(
        select(Invitation, Role.name)
        .join(Role, Role.id == Invitation.role_id)
        .where(Invitation.accepted_at.is_(None), Invitation.expires_at > service.now())
        .order_by(Invitation.created_at.desc())
    )
    return [
        InvitationOut(
            id=i.id, email=i.email, role=RoleRef(id=i.role_id, name=name), expires_at=i.expires_at
        )
        for i, name in rows
    ]


@router.post(
    "/invitations",
    response_model=InvitationOut,
    status_code=201,
    operation_id="createInvitation",
    tags=["users"],
)
def create_invitation(
    body: Invite, tasks: BackgroundTasks, context: Context = Depends(require("users.manage"))
):
    db = context.db
    role = get_role(context, body.role_id)
    ensure_within_own(context, role_permissions(role))
    # Email is unique across companies, so this check must see all of them.
    with SessionLocal(info={"system": True}) as system:
        if system.scalar(select(User.id).where(User.email == body.email)):
            raise HTTPException(409, "This email already has a FlowDocs account.")
    db.execute(delete(Invitation).where(Invitation.email == body.email))
    access.ensure_seat(db, context.company_id)
    token, token_hash = security.new_token()
    invitation = Invitation(
        company_id=context.company_id,
        email=body.email,
        role_id=role.id,
        token_hash=token_hash,
        expires_at=service.now() + timedelta(days=7),
    )
    db.add(invitation)
    db.flush()
    audit.record(
        db,
        context.company_id,
        context.user.id,
        "user.invited",
        "invitation",
        invitation.id,
        context.ip,
        email=body.email,
        role=role.name,
    )
    company = db.get_one(Company, context.company_id)
    db.commit()
    link = f"{get_settings().public_web_url}/accept-invitation#{token}"
    tasks.add_task(
        send_system_mail,
        body.email,
        f"{context.user.name} invited you to {company.name} on FlowDocs",
        f"Accept the invitation within seven days:\n\n{link}\n",
    )
    return InvitationOut(
        id=invitation.id,
        email=invitation.email,
        role=RoleRef(id=role.id, name=role.name),
        expires_at=invitation.expires_at,
    )


@router.delete(
    "/invitations/{invitation_id}",
    status_code=204,
    operation_id="revokeInvitation",
    tags=["users"],
)
def revoke_invitation(
    invitation_id: uuid.UUID, context: Context = Depends(require("users.manage"))
):
    invitation = context.db.get(Invitation, invitation_id)
    if not invitation:
        raise HTTPException(404, "Invitation not found.")
    context.db.delete(invitation)
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        "user.invitation_revoked",
        "invitation",
        invitation_id,
        context.ip,
    )
    context.db.commit()


@router.get(
    "/permissions",
    response_model=list[PermissionOut],
    operation_id="listPermissions",
    tags=["roles"],
)
def list_permissions(context: Context = Depends(require("users.view"))):
    return [PermissionOut(code=code, label=label) for code, label in PERMISSIONS.items()]


@router.get("/roles", response_model=list[RoleOut], operation_id="listRoles", tags=["roles"])
def list_roles(context: Context = Depends(require("users.view"))):
    query = select(Role).order_by(Role.is_system.desc(), Role.name)
    return [role_out(r) for r in context.db.scalars(query)]


def save_role(context: Context, role: Role, body: RoleIn, action: str) -> RoleOut:
    unknown = set(body.permissions) - set(PERMISSIONS)
    if unknown:
        raise HTTPException(422, f"Unknown permissions: {', '.join(sorted(unknown))}")
    ensure_within_own(context, set(body.permissions))
    if role.is_system and body.name != role.name:
        raise HTTPException(409, "Built-in roles cannot be renamed.")
    role.name, role.description = body.name, body.description
    role.grants = [
        RolePermission(company_id=context.company_id, permission=p)
        for p in sorted(set(body.permissions))
    ]
    context.db.add(role)
    try:
        context.db.flush()
    except IntegrityError as error:
        context.db.rollback()
        raise HTTPException(409, "A role with this name already exists.") from error
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        action,
        "role",
        role.id,
        context.ip,
        name=role.name,
        permissions=sorted(set(body.permissions)),
    )
    context.db.commit()
    return role_out(role)


@router.post(
    "/roles", response_model=RoleOut, status_code=201, operation_id="createRole", tags=["roles"]
)
def create_role(body: RoleIn, context: Context = Depends(require("roles.manage"))):
    return save_role(context, Role(company_id=context.company_id), body, "role.created")


@router.put("/roles/{role_id}", response_model=RoleOut, operation_id="updateRole", tags=["roles"])
def update_role(
    role_id: uuid.UUID, body: RoleIn, context: Context = Depends(require("roles.manage"))
):
    role = get_role(context, role_id)
    if is_admin_role(role):
        raise HTTPException(409, "The Company Admin role cannot be changed.")
    ensure_within_own(context, role_permissions(role))
    # Remove old grants first so re-added permissions do not collide.
    role.grants = []
    context.db.flush()
    return save_role(context, role, body, "role.updated")


@router.delete("/roles/{role_id}", status_code=204, operation_id="deleteRole", tags=["roles"])
def delete_role(role_id: uuid.UUID, context: Context = Depends(require("roles.manage"))):
    role = get_role(context, role_id)
    if role.is_system:
        raise HTTPException(409, "Built-in roles cannot be deleted.")
    ensure_within_own(context, role_permissions(role))
    in_use = context.db.scalar(
        select(UserRole.user_id).where(UserRole.role_id == role_id).limit(1)
    ) or context.db.scalar(
        select(Invitation.id)
        .where(Invitation.role_id == role_id, Invitation.accepted_at.is_(None))
        .limit(1)
    )
    if in_use:
        raise HTTPException(409, "This role is still assigned to a user or invitation.")
    context.db.delete(role)
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        "role.deleted",
        "role",
        role_id,
        context.ip,
        name=role.name,
    )
    context.db.commit()
