import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, StringConstraints

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Password = Annotated[str, StringConstraints(min_length=10, max_length=128)]
Token = Annotated[str, StringConstraints(min_length=20, max_length=200)]
ClientKind = Literal["web", "mobile"]


class SignUp(BaseModel):
    company_name: Name
    name: Name
    email: EmailStr
    password: Password
    client: ClientKind = "web"


class Login(BaseModel):
    email: EmailStr
    password: str = Field(max_length=128)
    client: ClientKind = "web"
    device_name: str = Field(default="", max_length=120)
    code: str = Field(default="", max_length=20)
    """Two-step sign-in: a code from the authenticator app, or a recovery code."""


class Refresh(BaseModel):
    refresh_token: str | None = Field(default=None, max_length=200)


class ForgotPassword(BaseModel):
    email: EmailStr


class ResetPassword(BaseModel):
    token: Token
    password: Password


class AcceptInvitation(BaseModel):
    token: Token
    name: Name
    password: Password
    client: ClientKind = "web"


class RoleRef(BaseModel):
    id: uuid.UUID
    name: str


class Me(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    company_id: uuid.UUID
    company_name: str
    currency: str
    roles: list[RoleRef]
    permissions: list[str]
    access: str
    """active, trial, lapsed or suspended. The last two are read-only."""
    mfa_enabled: bool
    is_operator: bool


class PasswordCheck(BaseModel):
    password: str = Field(max_length=128)


class MfaSetup(BaseModel):
    secret: str
    uri: str


class MfaCode(BaseModel):
    code: str = Field(max_length=20)


class MfaDisable(PasswordCheck, MfaCode):
    pass


class RecoveryCodes(BaseModel):
    codes: list[str]


class TokenResponse(BaseModel):
    access_token: str
    expires_in: int
    refresh_token: str | None = None
    """Returned to mobile clients only. The web receives it as an HttpOnly cookie."""
    user: Me


class Message(BaseModel):
    detail: str


class UserOut(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    is_active: bool
    roles: list[RoleRef]


class UserUpdate(BaseModel):
    name: Name | None = None
    is_active: bool | None = None
    role_ids: list[uuid.UUID] | None = Field(default=None, min_length=1)


class Invite(BaseModel):
    email: EmailStr
    role_id: uuid.UUID


class InvitationOut(BaseModel):
    id: uuid.UUID
    email: str
    role: RoleRef
    expires_at: datetime


class RoleIn(BaseModel):
    name: Name
    description: str = Field(default="", max_length=300)
    permissions: list[str]


class RoleOut(RoleIn):
    id: uuid.UUID
    is_system: bool
    locked: bool


class PermissionOut(BaseModel):
    code: str
    label: str


class SessionOut(BaseModel):
    id: uuid.UUID
    client: str
    device_name: str
    last_used_at: datetime
    current: bool
