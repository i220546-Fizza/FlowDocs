import uuid
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from email.utils import formataddr
from typing import Annotated, Literal
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Query
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints
from sqlalchemy import func, select

from app.core import ratelimit
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.secrets_box import seal
from app.modules.audit import service as audit
from app.modules.company.models import Company
from app.modules.documents import pdf_source
from app.modules.documents import service as documents
from app.modules.documents.types import KINDS, DocType
from app.modules.identity.deps import Context, require
from app.modules.messaging import providers, service
from app.modules.messaging.models import EmailAccount, EmailLog, EmailTemplate
from app.workers.dispatch import dispatch_email

router = APIRouter(prefix="/email", tags=["email"])

Addresses = Annotated[list[EmailStr], Field(max_length=10)]
Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Body = Annotated[str, Field(min_length=1, max_length=10_000)]
Status = Literal["queued", "sending", "sent", "failed"]

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
SCOPES = "openid email https://www.googleapis.com/auth/gmail.send"


class AccountIn(BaseModel):
    from_email: EmailStr
    from_name: Annotated[str, Field(max_length=120)] = ""
    host: Line
    port: int = Field(587, ge=1, le=65535)
    security: Literal["starttls", "tls", "none"] = "starttls"
    username: Annotated[str, Field(max_length=200)] = ""
    password: Annotated[str, Field(max_length=500)] | None = None
    """Leave empty to keep the saved password."""
    default_cc: Addresses = Field(default_factory=list)


class AccountOut(BaseModel):
    provider: str | None
    from_email: str = ""
    from_name: str = ""
    host: str = ""
    port: int = 587
    security: str = "starttls"
    username: str = ""
    has_password: bool = False
    default_cc: list[str] = Field(default_factory=list)
    gmail_available: bool


class TestResult(BaseModel):
    sent: bool
    detail: str


class SendingRules(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    invoice_needs_approval: bool
    invoice_auto_send: bool
    quotation_needs_approval: bool
    quotation_auto_send: bool


class TemplateData(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    doc_type: DocType
    subject: Line
    body: Body


class SendIn(BaseModel):
    document_id: uuid.UUID
    to: Addresses = Field(min_length=1)
    cc: Addresses = Field(default_factory=list)
    bcc: Addresses = Field(default_factory=list)
    subject: Line
    body: Body


class SendDraft(BaseModel):
    to: list[str]
    cc: list[str]
    subject: str
    body: str
    account_ready: bool


class LogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID | None
    recipients: list[str]
    cc: list[str]
    bcc: list[str]
    subject: str
    status: Status
    attempts: int
    error: str
    created_at: datetime
    sent_at: datetime | None
    next_attempt_at: datetime


class LogPage(BaseModel):
    items: list[LogOut]
    total: int


class ConnectUrl(BaseModel):
    url: str


def account_out(account: EmailAccount | None) -> AccountOut:
    available = bool(get_settings().google_client_id)
    if not account:
        return AccountOut(provider=None, gmail_available=available)
    return AccountOut(
        provider=account.provider,
        from_email=account.from_email,
        from_name=account.from_name,
        host=account.host,
        port=account.port,
        security=account.security,
        username=account.username,
        has_password=bool(account.secret),
        default_cc=account.default_cc,
        gmail_available=available,
    )


def log_action(context: Context, action: str, **data: object) -> None:
    audit.record(
        context.db,
        context.company_id,
        context.user.id,
        action,
        "company",
        context.company_id,
        context.ip,
        **data,
    )


@router.get("/account", response_model=AccountOut, operation_id="getEmailAccount")
def get_account(context: Context = Depends(require("email.send"))):
    return account_out(context.db.get(EmailAccount, context.company_id))


@router.put("/account", response_model=AccountOut, operation_id="saveEmailAccount")
def save_account(body: AccountIn, context: Context = Depends(require("company.manage"))):
    try:
        providers.check_server(body.host, body.port, body.security)
    except providers.SendError as error:
        raise HTTPException(422, str(error)) from error
    account = context.db.get(EmailAccount, context.company_id)
    if not account:
        account = EmailAccount(company_id=context.company_id, secret="")
        context.db.add(account)
    moved = (account.provider, account.host, account.username) != ("smtp", body.host, body.username)
    if body.password:
        password = body.password
        if body.host.lower() == "smtp.gmail.com":
            password = "".join(password.split())  # Google shows App Passwords in spaced groups
        account.secret = seal(password)
    elif moved:
        # A saved password must never be sent to a different server or user.
        account.secret = ""
    account.provider = "smtp"
    for key, value in body.model_dump(exclude={"password"}).items():
        setattr(account, key, value)
    log_action(context, "email.account_saved", host=body.host, from_email=body.from_email)
    context.db.commit()
    return account_out(account)


@router.delete("/account", status_code=204, operation_id="removeEmailAccount")
def remove_account(context: Context = Depends(require("company.manage"))):
    account = context.db.get(EmailAccount, context.company_id)
    if account:
        context.db.delete(account)
        log_action(context, "email.account_removed")
        context.db.commit()


@router.post(
    "/account/test",
    response_model=TestResult,
    operation_id="testEmailAccount",
    dependencies=[Depends(ratelimit.limit("email-test", 10, 600))],
)
def test_account(context: Context = Depends(require("company.manage"))):
    """Sends a short message to the person asking, and says at once what happened."""
    account = context.db.get(EmailAccount, context.company_id)
    if not account:
        raise HTTPException(409, "Save a sending account first.")
    message = EmailMessage()
    message["From"] = formataddr((account.from_name, account.from_email))
    message["To"] = context.user.email
    message["Subject"] = "FlowDocs test email"
    message.set_content("Your FlowDocs sending account works.")
    try:
        providers.send(account, message)
    except providers.SendError as error:
        return TestResult(sent=False, detail=str(error))
    return TestResult(sent=True, detail=f"Test email accepted for {context.user.email}.")


def rules_of(context: Context) -> SendingRules:
    return SendingRules.model_validate(context.db.get_one(Company, context.company_id))


@router.get("/rules", response_model=SendingRules, operation_id="getSendingRules")
def get_rules(context: Context = Depends(require("documents.view"))):
    return rules_of(context)


@router.put("/rules", response_model=SendingRules, operation_id="saveSendingRules")
def save_rules(body: SendingRules, context: Context = Depends(require("company.manage"))):
    company = context.db.get_one(Company, context.company_id)
    for key, value in body.model_dump().items():
        setattr(company, key, value)
    log_action(context, "email.rules_saved", **body.model_dump())
    context.db.commit()
    return rules_of(context)


@router.get("/templates", response_model=list[TemplateData], operation_id="listEmailTemplates")
def list_templates(context: Context = Depends(require("email.send"))):
    result = []
    for doc_type in KINDS:
        subject, body = service.template(context.db, context.company_id, doc_type)
        result.append(TemplateData(doc_type=doc_type, subject=subject, body=body))
    return result


@router.put("/templates", response_model=TemplateData, operation_id="saveEmailTemplate")
def save_template(body: TemplateData, context: Context = Depends(require("company.manage"))):
    context.db.merge(EmailTemplate(company_id=context.company_id, **body.model_dump()))
    log_action(context, "email.template_saved", doc_type=body.doc_type)
    context.db.commit()
    return body


@router.get("/draft", response_model=SendDraft, operation_id="draftEmail")
def draft(document_id: uuid.UUID, context: Context = Depends(require("email.send"))):
    document = documents.get(context, document_id)
    party = pdf_source.party_of(context.db, document)
    account = context.db.get(EmailAccount, context.company_id)
    subject, body = service.draft_for(context.db, document, party)
    return SendDraft(
        to=[party.email] if party.email else [],
        cc=account.default_cc if account else [],
        subject=subject,
        body=body,
        account_ready=account is not None,
    )


@router.post("/send", response_model=LogOut, status_code=202, operation_id="sendEmail")
def send(
    body: SendIn,
    tasks: BackgroundTasks,
    idempotency_key: Annotated[str, Header(min_length=8, max_length=100)],
    context: Context = Depends(require("email.send")),
):
    db = context.db
    document = documents.get(context, body.document_id, lock=True)
    existing = db.scalar(select(EmailLog).where(EmailLog.idempotency_key == idempotency_key))
    if existing:
        return existing
    if document.lifecycle != "approved":
        raise HTTPException(409, "Only approved documents can be emailed.")
    if not db.get(EmailAccount, context.company_id):
        raise HTTPException(409, "Set up a sending email account first.")
    log = EmailLog(
        company_id=context.company_id,
        document_id=document.id,
        recipients=list(body.to),
        cc=list(body.cc),
        bcc=list(body.bcc),
        subject=body.subject,
        body=body.body,
        next_attempt_at=datetime.now(UTC),
        idempotency_key=idempotency_key,
        created_by=context.user.id,
    )
    db.add(log)
    documents.event(context, document, "email queued", to=list(body.to))
    db.commit()
    tasks.add_task(dispatch_email, context.company_id, log.id)
    return log


@router.get("/logs", response_model=LogPage, operation_id="listEmailLogs")
def list_logs(
    status: Status | None = None,
    document_id: uuid.UUID | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    context: Context = Depends(require("email.send")),
):
    query = select(EmailLog)
    if status:
        query = query.where(EmailLog.status == status)
    if document_id:
        query = query.where(EmailLog.document_id == document_id)
    total = context.db.scalar(select(func.count()).select_from(query.subquery()))
    rows = context.db.scalars(
        query.order_by(EmailLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    )
    return LogPage(items=[LogOut.model_validate(r) for r in rows], total=total or 0)


@router.post("/logs/{log_id}/retry", response_model=LogOut, operation_id="retryEmail")
def retry(
    log_id: uuid.UUID,
    tasks: BackgroundTasks,
    context: Context = Depends(require("email.send")),
):
    log = context.db.get(EmailLog, log_id, with_for_update=True)
    if not log:
        raise HTTPException(404, "Email not found.")
    if log.status != "failed":
        raise HTTPException(409, "Only failed emails can be retried.")
    log.status, log.attempts, log.error = "queued", 0, ""
    log.next_attempt_at = datetime.now(UTC)
    log_action(context, "email.retried", subject=log.subject)
    context.db.commit()
    tasks.add_task(dispatch_email, context.company_id, log.id)
    return log


def redirect_uri() -> str:
    return f"{get_settings().public_api_url}/api/v1/email/google/callback"


@router.post("/google/connect", response_model=ConnectUrl, operation_id="connectGmail")
def connect_gmail(context: Context = Depends(require("company.manage"))):
    settings = get_settings()
    if not settings.google_client_id:
        raise HTTPException(409, "Gmail is not configured on this server.")
    state = jwt.encode(
        {
            "use": "gmail",
            "cid": str(context.company_id),
            "exp": datetime.now(UTC) + timedelta(minutes=10),
        },
        settings.secret_key,
        algorithm="HS256",
    )
    query = {
        "client_id": settings.google_client_id,
        "redirect_uri": redirect_uri(),
        "response_type": "code",
        "scope": SCOPES,
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
    }
    return ConnectUrl(url=f"{GOOGLE_AUTH_URL}?{urlencode(query)}")


@router.get("/google/callback", include_in_schema=False)
def gmail_callback(state: str = Query(max_length=1000), code: str = Query("", max_length=2000)):
    settings = get_settings()
    back = f"{settings.public_web_url}/email?tab=account&gmail="
    try:
        claims = jwt.decode(state, settings.secret_key, algorithms=["HS256"])
        if claims["use"] != "gmail":
            raise ValueError("wrong token")
        company_id = uuid.UUID(claims["cid"])
        response = httpx.post(
            providers.GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": redirect_uri(),
                "grant_type": "authorization_code",
            },
            timeout=20,
        )
        response.raise_for_status()
        tokens = response.json()
        # The ID token came straight from Google over TLS in this exchange.
        email = jwt.decode(tokens["id_token"], options={"verify_signature": False})["email"]
        refresh_token = tokens["refresh_token"]
    except (jwt.PyJWTError, httpx.HTTPError, ValueError, KeyError):
        return RedirectResponse(back + "failed")
    with SessionLocal(info={"company_id": company_id}) as db:
        account = db.get(EmailAccount, company_id) or EmailAccount(company_id=company_id)
        account.provider, account.from_email = "gmail", email
        account.host, account.username, account.secret = "", email, seal(refresh_token)
        db.add(account)
        audit.record(db, company_id, None, "email.gmail_connected", "company", company_id)
        db.commit()
    return RedirectResponse(back + "connected")
