"""Hands a finished message to the company's mail service."""

import base64
import ipaddress
import logging
import smtplib
import socket
import ssl
from email.message import EmailMessage

import httpx

from app.core.config import get_settings
from app.core.secrets_box import open_sealed
from app.modules.messaging.models import EmailAccount

GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105 - an address
GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
logger = logging.getLogger("flowdocs")
SMTP_PORTS = {25, 465, 587, 2525}
GMAIL_HINT = (
    " Gmail needs an App Password (Google Account, Security, 2-Step Verification, App passwords),"
    " not your normal password, with your full Gmail address as the username."
)


class SendError(Exception):
    def __init__(self, message: str, retry: bool):
        super().__init__(message)
        self.retry = retry


def check_server(host: str, port: int, security: str) -> None:
    """A deployed server must not be used to reach its own private network."""
    if not get_settings().is_deployed:
        return
    if security not in ("starttls", "tls"):
        raise SendError("Encryption is required.", retry=False)
    if port not in SMTP_PORTS:
        raise SendError("Use mail port 25, 465, 587 or 2525.", retry=False)
    try:
        addresses = {info[4][0] for info in socket.getaddrinfo(host, port)}
    except socket.gaierror as error:
        raise SendError("The mail server name was not found.", retry=True) from error
    if any(not ipaddress.ip_address(a).is_global for a in addresses):
        raise SendError("That mail server address is not allowed.", retry=False)


def reason(error: Exception) -> str:
    """The kind of failure and a short detail, so a person can tell what went wrong."""
    detail = " ".join(str(error).split())[:120]
    return f"{type(error).__name__}: {detail}" if detail else type(error).__name__


def send_smtp(account: EmailAccount, message: EmailMessage) -> None:
    check_server(account.host, account.port, account.security)
    password = open_sealed(account.secret) if account.secret else ""
    if password is None:
        raise SendError("Saved password cannot be read. Enter it again.", retry=False)
    try:
        if account.security == "tls":
            client = smtplib.SMTP_SSL(
                account.host, account.port, timeout=30, context=ssl.create_default_context()
            )
        else:
            client = smtplib.SMTP(account.host, account.port, timeout=30)
        with client as smtp:
            if account.security == "starttls":
                smtp.starttls(context=ssl.create_default_context())
            if account.username:
                smtp.login(account.username, password)
            refused = smtp.send_message(message)
        if refused:
            raise SendError(f"Refused for: {', '.join(refused)}", retry=False)
    except smtplib.SMTPAuthenticationError as error:
        hint = GMAIL_HINT if account.host.lower() == "smtp.gmail.com" else ""
        raise SendError(
            f"The mail server rejected the username or password.{hint}", False
        ) from error
    except smtplib.SMTPRecipientsRefused as error:
        raise SendError("The mail server refused every recipient.", False) from error
    except smtplib.SMTPResponseException as error:
        detail = error.smtp_error.decode(errors="replace")[:200]
        raise SendError(f"{error.smtp_code} {detail}", retry=error.smtp_code < 500) from error
    except ssl.SSLError as error:
        logger.warning("Secure connection to %s failed", account.host, exc_info=True)
        raise SendError(
            f"A secure connection could not be made ({reason(error)}).", retry=False
        ) from error
    except (OSError, smtplib.SMTPException) as error:
        logger.warning("Could not reach %s:%s", account.host, account.port, exc_info=True)
        raise SendError(
            f"The mail server could not be reached ({reason(error)}).", retry=True
        ) from error


def send_gmail(account: EmailAccount, message: EmailMessage) -> None:
    settings = get_settings()
    refresh_token = open_sealed(account.secret)
    if not (settings.google_client_id and refresh_token):
        raise SendError("Gmail is not connected.", retry=False)
    try:
        token = httpx.post(
            GOOGLE_TOKEN_URL,
            data={
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
            timeout=20,
        )
        if token.status_code in (400, 401):
            raise SendError("Google access has ended. Connect Gmail again.", retry=False)
        token.raise_for_status()
        response = httpx.post(
            GMAIL_SEND_URL,
            headers={"Authorization": f"Bearer {token.json()['access_token']}"},
            json={"raw": base64.urlsafe_b64encode(message.as_bytes()).decode()},
            timeout=30,
        )
        response.raise_for_status()
    except httpx.HTTPStatusError as error:
        code = error.response.status_code
        raise SendError(f"Gmail answered {code}.", retry=code in (429,) or code >= 500) from error
    except httpx.HTTPError as error:
        raise SendError("Gmail could not be reached.", retry=True) from error


def send(account: EmailAccount, message: EmailMessage) -> None:
    (send_gmail if account.provider == "gmail" else send_smtp)(account, message)
