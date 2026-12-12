"""Account emails (invitations, password resets). Business documents use the messaging module."""

import logging
import smtplib
import time
from email.message import EmailMessage
from pathlib import Path

from app.core.config import get_settings

logger = logging.getLogger("flowdocs")

# Local and test runs without SMTP keep messages here instead of sending them.
captured: list[EmailMessage] = []


def send_system_mail(to: str, subject: str, body: str) -> None:
    settings = get_settings()
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = settings.mail_from, to, subject
    message.set_content(body)

    if not settings.smtp_host:
        captured.append(message)
        del captured[:-50]
        if settings.mail_outbox_dir:
            outbox = Path(settings.mail_outbox_dir)
            outbox.mkdir(parents=True, exist_ok=True)
            (outbox / f"{time.time_ns()}.txt").write_text(f"To: {to}\n{body}")
        if settings.environment == "local":
            logger.warning("SMTP is not configured. Email not sent:\nTo: %s\n%s", to, body)
        return
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as smtp:
            smtp.ehlo()
            if smtp.has_extn("starttls"):
                smtp.starttls()
                smtp.ehlo()
            elif settings.is_deployed:
                raise smtplib.SMTPNotSupportedError("The mail server does not offer TLS")
            if settings.smtp_username:
                smtp.login(settings.smtp_username, settings.smtp_password or "")
            smtp.send_message(message)
    except (OSError, smtplib.SMTPException):
        logger.error("Could not send account email '%s'", subject, exc_info=True)
