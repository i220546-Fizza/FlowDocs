"""Turns events and due dates into executions, and runs their actions exactly once."""

import logging
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from operator import eq, ge, gt, le, lt, ne
from zoneinfo import ZoneInfo

from sqlalchemy import exists, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, aliased

from app.core.database import SessionLocal
from app.modules.audit import service as audit
from app.modules.billing import access
from app.modules.company.models import Company
from app.modules.documents import pdf_source
from app.modules.documents.models import Approval, Document, DocumentEvent
from app.modules.documents.types import KINDS
from app.modules.identity.models import User, UserRole
from app.modules.intake.models import IncomingDocument
from app.modules.messaging import service as messaging
from app.modules.messaging.models import EmailAccount, EmailLog
from app.modules.notifications import service as notifications
from app.modules.workflows.models import Execution, OutboxEvent, Step, Workflow, WorkflowVersion
from app.modules.workflows.schemas import EVENT_TRIGGERS, Action, Definition

logger = logging.getLogger("flowdocs")

OPERATORS = {"gt": gt, "gte": ge, "lt": lt, "lte": le, "eq": eq, "ne": ne}

REMINDER_SUBJECT = "Reminder: {type} {number} is due on {due_date}"
REMINDER_BODY = """Dear {party},

This is a reminder that {type} {number} for {balance} is due on {due_date}.
If you have already paid, please ignore this message.

Regards,
{company}"""
FOLLOW_UP_SUBJECT = "Following up on {type} {number}"
FOLLOW_UP_BODY = """Dear {party},

We wanted to check whether you have had a chance to look at {type} {number} for {total}.

Regards,
{company}"""


class ActionError(Exception):
    """A problem the person who runs the workflow can fix and then retry."""


def current_version(db: Session, workflow: Workflow) -> WorkflowVersion:
    return db.scalar(
        select(WorkflowVersion).where(
            WorkflowVersion.workflow_id == workflow.id, WorkflowVersion.number == workflow.version
        )
    )


def start(
    db: Session, workflow: Workflow, version_id, event_id, document_id=None, incoming_id=None
) -> None:
    db.execute(
        insert(Execution)
        .values(
            id=uuid.uuid4(),
            company_id=workflow.company_id,
            workflow_id=workflow.id,
            version_id=version_id,
            event_id=event_id,
            document_id=document_id,
            incoming_id=incoming_id,
        )
        .on_conflict_do_nothing(index_elements=["workflow_id", "event_id"])
    )


def enabled_workflows(db: Session, company_id: uuid.UUID | None = None):
    query = (
        select(Workflow)
        .join(Company, Company.id == Workflow.company_id)
        .where(Workflow.enabled, Workflow.archived_at.is_(None), *access.working_companies())
    )
    if company_id:
        query = query.where(Workflow.company_id == company_id)
    return [(w, current_version(db, w)) for w in db.scalars(query)]


def process_outbox() -> None:
    with SessionLocal(info={"system": True}) as db:
        events = db.scalars(
            select(OutboxEvent)
            .where(OutboxEvent.processed_at.is_(None))
            .order_by(OutboxEvent.created_at)
            .limit(200)
            .with_for_update(skip_locked=True)
        ).all()
        for event in events:
            subject = (
                db.get(Document, event.document_id)
                if event.document_id
                else db.get(IncomingDocument, event.incoming_id)
            )
            kind = subject.doc_type if event.document_id else subject.kind
            for workflow, version in enabled_workflows(db, event.company_id):
                trigger = version.definition["trigger"]
                # Switching a workflow on does not apply it to things that already happened.
                if (
                    trigger["type"] == event.type
                    and trigger.get("doc_type") in (None, kind)
                    and workflow.enabled_at <= event.created_at
                ):
                    start(db, workflow, version.id, event.id, event.document_id, event.incoming_id)
            event.processed_at = datetime.now(UTC)
        db.commit()


def timed_matches(db: Session, workflow: Workflow, trigger: dict, today: date, zone: ZoneInfo):
    """Documents that have reached the trigger's moment, with the date that identifies it."""
    days = timedelta(days=trigger["days"])
    switched_on = workflow.enabled_at.astimezone(zone).date()
    live = select(Document).where(
        Document.company_id == workflow.company_id,
        Document.lifecycle == "approved",
        Document.delivery == "sent",
        Document.archived_at.is_(None),
    )
    if trigger["type"] in ("invoice.due_soon", "invoice.overdue"):
        unpaid = live.where(
            Document.doc_type == "invoice", Document.payment != "paid", Document.balance > 0
        )
        if trigger["type"] == "invoice.due_soon":
            unpaid = unpaid.where(Document.due_date.between(today, today + days))
        else:
            # Not the whole backlog: only invoices that pass this point from now on.
            unpaid = unpaid.where(
                Document.due_date <= today - days,
                Document.due_date >= switched_on - days,
                Document.due_date < today,
            )
        return [(d, d.due_date) for d in db.scalars(unpaid)]

    reply = aliased(Document)
    first_sent = (
        select(EmailLog.document_id, func.min(EmailLog.sent_at).label("sent_at"))
        .where(EmailLog.company_id == workflow.company_id, EmailLog.status == "sent")
        .group_by(EmailLog.document_id)
        .subquery()
    )
    rows = db.execute(
        live.add_columns(first_sent.c.sent_at)
        .join(first_sent, first_sent.c.document_id == Document.id)
        .where(
            Document.doc_type == "quotation",
            # A quotation is answered once something is made from it.
            ~exists().where(reply.source_id == Document.id, reply.lifecycle != "void"),
        )
    )
    matches = []
    for document, sent_at in rows:
        sent = sent_at.astimezone(zone).date()
        if switched_on <= sent + days <= today:
            matches.append((document, sent))
    return matches


def scan_timed() -> None:
    with SessionLocal(info={"system": True}) as db:
        for workflow, version in enabled_workflows(db):
            trigger = version.definition["trigger"]
            if trigger["type"] in EVENT_TRIGGERS:
                continue
            zone = ZoneInfo(db.get_one(Company, workflow.company_id).timezone)
            today = datetime.now(zone).date()
            for document, marker in timed_matches(db, workflow, trigger, today, zone):
                event_id = uuid.uuid5(
                    uuid.NAMESPACE_URL, f"{trigger['type']}:{document.id}:{marker}"
                )
                start(db, workflow, version.id, event_id, document.id)
        db.commit()


def matches(definition: Definition, subject: Document | IncomingDocument) -> bool:
    for condition in definition.conditions:
        if isinstance(subject, Document):
            actual = getattr(subject, condition.field)
        else:
            actual = subject.data.get(condition.field)
            if actual is None:  # it could not be read, so no condition on it is met
                return False
            if condition.field == "total":
                actual = Decimal(actual)
        wanted = Decimal(condition.value) if condition.field == "total" else condition.value
        if not OPERATORS[condition.op](actual, wanted):
            return False
    return True


def note(db: Session, document: Document, action: str, workflow: Workflow) -> None:
    db.add(
        DocumentEvent(
            company_id=document.company_id,
            document_id=document.id,
            actor_id=None,
            action=action,
            version=document.version,
            data={"workflow": workflow.name},
        )
    )
    audit.record(
        db,
        document.company_id,
        None,
        f"workflow.{action.replace(' ', '_')}",
        "document",
        document.id,
        workflow=workflow.name,
    )


def role_members(db: Session, role_id: uuid.UUID) -> list[uuid.UUID]:
    return list(db.scalars(select(UserRole.user_id).where(UserRole.role_id == role_id)))


def request_approval(db, document, action: Action, execution, workflow, version, position):
    if document.lifecycle != "draft":
        return "skipped", "The document had already moved on from draft.", None
    approvers = notifications.users_with(db, "documents.approve")
    if action.role_id:
        approvers = [u for u in approvers if u in set(role_members(db, action.role_id))]
    others = [u for u in approvers if u != document.created_by]
    if not others:
        raise ActionError("Nobody else is able to approve this document.")
    document.lifecycle = "pending_approval"
    db.add(
        Approval(
            company_id=document.company_id,
            document_id=document.id,
            document_version=document.version,
            requested_by=document.created_by,
        )
    )
    notifications.notify(
        db,
        document.company_id,
        others,
        "approval_requested",
        f"Approval needed: {KINDS[document.doc_type].title}",
        f"{workflow.name}: {document.currency} {document.total:,.2f}",
        document.id,
    )
    note(db, document, "submitted", workflow)
    return "done", f"Sent to {len(others)} approver(s).", None


def email_party(db, document, action: Action, execution, workflow, version, position):
    if document.lifecycle != "approved":
        return "skipped", "The document is no longer approved.", None
    trigger = version.definition["trigger"]["type"]
    if trigger.startswith("invoice.") and (document.payment == "paid" or document.balance <= 0):
        return "skipped", "The invoice has been paid.", None
    if trigger.endswith(".approved") and db.scalar(
        select(EmailLog.id)
        .where(
            EmailLog.document_id == document.id,
            EmailLog.idempotency_key.startswith(f"auto:{document.id}:"),
        )
        .limit(1)
    ):
        return "skipped", "It was already emailed when it was approved.", None
    account = db.get(EmailAccount, document.company_id)
    if not account:
        raise ActionError("No sending email account is set up.")
    party = pdf_source.party_of(db, document)
    if not party.email:
        raise ActionError(f"{party.name} has no email address.")
    subject, body = messaging.draft_for(db, document, party)
    if trigger.startswith("invoice."):
        subject, body = REMINDER_SUBJECT, REMINDER_BODY
    elif trigger == "quotation.unanswered":
        subject, body = FOLLOW_UP_SUBJECT, FOLLOW_UP_BODY
    values = messaging.values_for(db, document, party)
    log = EmailLog(
        id=uuid.uuid4(),
        company_id=document.company_id,
        document_id=document.id,
        recipients=[party.email],
        cc=list(dict.fromkeys([*account.default_cc, *action.cc])),
        bcc=list(action.bcc),
        subject=messaging.fill(action.subject or subject, values),
        body=messaging.fill(action.body or body, values),
        next_attempt_at=datetime.now(UTC),
        idempotency_key=f"workflow:{execution.id}:{position}",
        created_by=version.published_by,
    )
    db.add(log)
    note(db, document, "email queued", workflow)
    return "done", f"Email to {party.email} queued.", log.id


def forward(db, incoming, action: Action, execution, workflow, version, position):
    """Sends the received file to colleagues only, never to an address typed into the workflow."""
    addresses = list(
        db.scalars(
            select(User.email)
            .join(UserRole, UserRole.user_id == User.id)
            .where(UserRole.role_id == action.role_id, User.is_active)
            .order_by(User.email)
        )
    )
    if not addresses:
        raise ActionError("Nobody has the role to forward this to.")
    if not db.get(EmailAccount, incoming.company_id):
        raise ActionError("No sending email account is set up.")
    data = incoming.data
    lines = [
        f"A {incoming.kind.replace('_', ' ')} was received: {incoming.filename}",
        f"Vendor: {data.get('vendor_name') or 'not read'}",
        f"Number: {data.get('number') or 'not read'}",
        f"Total: {data.get('currency') or ''} {data.get('total') or 'not read'}",
        "",
        "These details were read automatically. Check them against the attached file.",
    ]
    log = EmailLog(
        id=uuid.uuid4(),
        company_id=incoming.company_id,
        incoming_id=incoming.id,
        recipients=addresses[:10],
        cc=[],
        bcc=[],
        subject=action.subject or f"Received: {incoming.filename}",
        body=action.body or "\n".join(lines),
        next_attempt_at=datetime.now(UTC),
        idempotency_key=f"workflow:{execution.id}:{position}",
        created_by=version.published_by,
    )
    db.add(log)
    return "done", f"Forwarded to {len(log.recipients)} colleague(s).", log.id


def notify(db, subject, action: Action, execution, workflow, version, position):
    people = role_members(db, action.role_id)
    if not people:
        raise ActionError("Nobody has the role to be notified.")
    if isinstance(subject, Document):
        about = f"{KINDS[subject.doc_type].title} {subject.number or '(draft)'}"
        document_id = subject.id
    else:
        about, document_id = subject.filename, None
    notifications.notify(
        db,
        subject.company_id,
        people,
        "workflow_notice",
        workflow.name,
        action.message or about,
        document_id,
    )
    return "done", f"Notified {len(people)} person(s).", None


ACTIONS = {
    "request_approval": request_approval,
    "email_party": email_party,
    "notify": notify,
    "forward": forward,
}


def run(company_id: uuid.UUID, execution_id: uuid.UUID) -> list[uuid.UUID]:
    """Runs what is left of one execution. Returns the emails it queued.

    Actions and their step records commit together, so a crash repeats nothing.
    """
    with SessionLocal(info={"company_id": company_id}) as db:
        execution = db.scalar(
            select(Execution)
            .where(Execution.id == execution_id, Execution.status == "pending")
            .with_for_update(skip_locked=True)
        )
        if not execution:
            return []
        workflow = db.get_one(Workflow, execution.workflow_id)
        version = db.get_one(WorkflowVersion, execution.version_id)
        definition = Definition.model_validate(version.definition)
        document = (
            db.get_one(Document, execution.document_id, with_for_update=True)
            if execution.document_id
            else db.get_one(IncomingDocument, execution.incoming_id, with_for_update=True)
        )
        steps = {
            s.position: s for s in db.scalars(select(Step).where(Step.execution_id == execution.id))
        }
        emails: list[uuid.UUID] = []

        def finish(status: str, detail: str = "") -> list[uuid.UUID]:
            execution.status, execution.detail = status, detail
            execution.finished_at = datetime.now(UTC)
            db.commit()
            return emails

        if not workflow.enabled or workflow.archived_at:
            return finish("skipped", "The workflow is switched off.")
        if not steps and not matches(definition, document):
            return finish("skipped", "Conditions not met.")

        for position, action in enumerate(definition.actions):
            step = steps.get(position)
            if step and step.status != "failed":
                continue
            step = step or Step(
                company_id=company_id,
                execution_id=execution.id,
                position=position,
                action=action.type,
            )
            savepoint = db.begin_nested()
            try:
                status, detail, email_id = ACTIONS[action.type](
                    db, document, action, execution, workflow, version, position
                )
                savepoint.commit()
            except ActionError as error:
                savepoint.rollback()
                status, detail, email_id = "failed", str(error), None
            except Exception:
                logger.exception("Workflow action failed in execution %s", execution.id)
                savepoint.rollback()
                status, detail, email_id = "failed", "Something went wrong. Try again.", None
            step.status, step.detail = status, detail
            db.add(step)
            if email_id:
                emails.append(email_id)
            if status == "failed":
                notifications.notify(
                    db,
                    company_id,
                    [version.published_by],
                    "workflow_failed",
                    f"Automation failed: {workflow.name}",
                    detail,
                    execution.document_id,
                )
                return finish("failed", detail)
        return finish("succeeded")


def run_pending() -> list[tuple[uuid.UUID, uuid.UUID]]:
    """Runs waiting executions. Returns (company, email) pairs to deliver."""
    with SessionLocal(info={"system": True}) as db:
        waiting = db.execute(
            select(Execution.company_id, Execution.id)
            .where(Execution.status == "pending")
            .order_by(Execution.created_at)
            .limit(200)
        ).all()
    queued = []
    for company_id, execution_id in waiting:
        try:
            queued += [(company_id, email) for email in run(company_id, execution_id)]
        except Exception:  # one broken execution must not hold up the others
            logger.exception("Could not run execution %s", execution_id)
    return queued
