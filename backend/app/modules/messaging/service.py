"""Queues document emails and delivers them exactly once where that can be known."""

import logging
import uuid
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.modules.company.models import Company
from app.modules.documents import pdf_source
from app.modules.documents.models import Document, DocumentEvent
from app.modules.documents.types import KINDS
from app.modules.files import storage
from app.modules.files.models import StoredFile
from app.modules.intake.models import IncomingDocument
from app.modules.messaging import providers
from app.modules.messaging.models import EmailAccount, EmailLog, EmailTemplate
from app.modules.notifications import service as notifications

logger = logging.getLogger("flowdocs")

RETRY_MINUTES = [1, 5, 15, 60]
STUCK_AFTER = timedelta(minutes=15)

DEFAULT_SUBJECT = "{type} {number} from {company}"
DEFAULT_BODY = """Dear {party},

Please find attached {type} {number} for {total}.

Regards,
{company}"""


def template(db: Session, company_id: uuid.UUID, doc_type: str) -> tuple[str, str]:
    saved = db.get(EmailTemplate, (company_id, doc_type))
    return (saved.subject, saved.body) if saved else (DEFAULT_SUBJECT, DEFAULT_BODY)


def fill(text: str, values: dict[str, str]) -> str:
    """Plain replacement: templates cannot reach into objects."""
    for key, value in values.items():
        text = text.replace("{" + key + "}", value)
    return text


def draft_for(db: Session, document: Document, party) -> tuple[str, str]:
    values = values_for(db, document, party)
    subject, body = template(db, document.company_id, document.doc_type)
    return fill(subject, values), fill(body, values)


def values_for(db: Session, document: Document, party) -> dict[str, str]:
    company = db.get_one(Company, document.company_id)
    return {
        "type": KINDS[document.doc_type].title,
        "number": document.number or "",
        "company": company.name,
        "party": party.name,
        "total": f"{document.currency} {document.total:,.2f}",
        "due_date": f"{document.due_date:%d %b %Y}" if document.due_date else "",
        "balance": f"{document.currency} {document.balance:,.2f}",
    }


def build(db: Session, log: EmailLog, account: EmailAccount) -> EmailMessage:
    message = EmailMessage()
    message["From"] = formataddr((account.from_name, account.from_email))
    message["To"] = ", ".join(log.recipients)
    if log.cc:
        message["Cc"] = ", ".join(log.cc)
    if log.bcc:
        # Used to address the envelope; the sending step keeps it out of what others receive.
        message["Bcc"] = ", ".join(log.bcc)
    message["Subject"] = " ".join(log.subject.split())
    log.message_id = log.message_id or make_msgid(domain=account.from_email.split("@")[-1])
    message["Message-ID"] = log.message_id
    message.set_content(log.body)
    if log.document_id:
        document = db.get_one(Document, log.document_id)
        data, name = pdf_source.render_document(db, document)
        message.add_attachment(data, maintype="application", subtype="pdf", filename=name)
    if log.incoming_id:
        incoming = db.get_one(IncomingDocument, log.incoming_id)
        record = db.get_one(StoredFile, incoming.file_id)
        data = storage.read(record.storage_key)
        if data is None:
            raise providers.SendError("The received file is missing.", retry=False)
        maintype, subtype = record.content_type.split("/")
        message.add_attachment(data, maintype=maintype, subtype=subtype, filename=incoming.filename)
    return message


def record_on_document(db: Session, log: EmailLog, delivered: bool) -> None:
    if not log.document_id:
        return
    document = db.get_one(Document, log.document_id)
    if delivered:
        document.delivery = "sent"
    elif document.delivery != "sent":
        document.delivery = "failed"
    db.add(
        DocumentEvent(
            company_id=log.company_id,
            document_id=document.id,
            actor_id=log.created_by,
            action="emailed" if delivered else "email failed",
            version=document.version,
            data={"to": log.recipients, "cc": log.cc, "error": log.error},
        )
    )


def deliver(company_id: uuid.UUID, log_id: uuid.UUID, retries: bool = True) -> str | None:
    """Sends one queued email. Returns its new status, or None if it was not due."""
    now = datetime.now(UTC)
    with SessionLocal(info={"company_id": company_id}) as db:
        # Claiming the row means two workers cannot send the same message.
        log = db.scalar(
            select(EmailLog)
            .where(
                EmailLog.id == log_id,
                EmailLog.status == "queued",
                EmailLog.next_attempt_at <= now,
            )
            .with_for_update(skip_locked=True)
        )
        if not log:
            return None
        log.status, log.sending_since = "sending", now
        log.attempts += 1
        db.commit()

        retry = False
        try:
            company = db.get_one(Company, company_id)
            if company.closed_at or company.suspended_at:
                raise providers.SendError("This company account is not active.", retry=False)
            account = db.get(EmailAccount, company_id)
            if not account:
                raise providers.SendError("No sending email account is set up.", retry=False)
            message = build(db, log, account)
            providers.send(account, message)
        except providers.SendError as error:
            log.error, retry = str(error), error.retry
        except Exception:
            logger.exception("Could not prepare email %s", log_id)
            db.rollback()
            log.error = "The message could not be prepared."
        else:
            log.error, log.status, log.sent_at = "", "sent", datetime.now(UTC)
            record_on_document(db, log, delivered=True)
            db.commit()
            return log.status

        if retry and retries and log.attempts <= len(RETRY_MINUTES):
            log.status = "queued"
            log.next_attempt_at = now + timedelta(minutes=RETRY_MINUTES[log.attempts - 1])
        else:
            give_up(db, log)
        db.commit()
        return log.status


def give_up(db: Session, log: EmailLog) -> None:
    log.status = "failed"
    record_on_document(db, log, delivered=False)
    notifications.notify(
        db,
        log.company_id,
        [log.created_by],
        "email_failed",
        "Email not delivered",
        f"{log.subject}: {log.error}",
        log.document_id,
    )


def due_emails() -> list[tuple[uuid.UUID, uuid.UUID]]:
    """Also fails messages whose worker died mid-send: resending could duplicate them."""
    now = datetime.now(UTC)
    with SessionLocal(info={"system": True}) as db:
        stuck = db.scalars(
            select(EmailLog)
            .where(EmailLog.status == "sending", EmailLog.sending_since < now - STUCK_AFTER)
            .with_for_update(skip_locked=True)
        )
        for log in stuck:
            log.error = "Sending was interrupted. Check your Sent folder before retrying."
            give_up(db, log)
        db.commit()
        rows = db.execute(
            select(EmailLog.company_id, EmailLog.id)
            .where(EmailLog.status == "queued", EmailLog.next_attempt_at <= now)
            .order_by(EmailLog.next_attempt_at)
            .limit(100)
        )
        return [(c, i) for c, i in rows]
