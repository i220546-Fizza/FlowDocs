import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import update

from app.core.database import SessionLocal
from app.modules.documents.models import Document
from app.modules.messaging import service as messaging
from app.modules.messaging.models import EmailLog
from app.modules.workflows import engine
from app.modules.workflows.examples import EXAMPLES
from app.modules.workflows.models import Workflow
from tests.test_documents import approve, body, create, party
from tests.test_email import (  # noqa: F401  (smtp is a fixture)
    ACCOUNT,
    logs,
    send_by_hand_only,
    smtp,
)

APPROVAL = {
    "trigger": {"type": "document.created", "doc_type": "invoice"},
    "conditions": [{"field": "total", "op": "gt", "value": "1000"}],
    "actions": [{"type": "request_approval"}],
}


def example(key):
    return next(e["definition"] for e in EXAMPLES if e["key"] == key)


def workflow(account, definition, name="Flow", on=True):
    response = account.post("/workflows", json={"name": name, "definition": definition})
    assert response.status_code == 201, response.text
    if on:
        account.post(f"/workflows/{response.json()['id']}/enabled", json={"enabled": True})
    return response.json()


def work():
    """What the worker does."""
    engine.process_outbox()
    for company_id, log_id in engine.run_pending():
        messaging.deliver(company_id, log_id)


def scan():
    engine.scan_timed()
    work()


def runs(account):
    return account.get("/workflows/executions").json()["items"]


def status(account, document):
    return account.get(f"/documents/{document['id']}").json()["status"]


def change(account, model, **values):
    with SessionLocal(info={"company_id": account.user["company_id"]}) as db:
        db.execute(update(model).values(**values))
        db.commit()


def big(account, customer, price="5000"):
    items = [{"description": "Work", "quantity": "1", "unit_price": price}]
    return create(account, body(customer, items=items))


def test_large_invoice_is_sent_for_approval_once(owner):
    manager = owner.invite("Manager")
    workflow(owner, APPROVAL)
    customer = party(owner)
    large, small = big(owner, customer), big(owner, customer, "10")
    work()
    work()

    assert status(owner, large) == "pending_approval"
    assert status(owner, small) == "draft"
    assert sorted(r["status"] for r in runs(owner)) == ["skipped", "succeeded"]
    notes = manager.get("/notifications").json()["items"]
    assert [n["kind"] for n in notes] == ["approval_requested"]


def test_switched_off_workflows_ignore_events_even_after_switching_on(owner):
    owner.invite("Manager")
    saved = workflow(owner, APPROVAL, on=False)
    document = big(owner, party(owner))
    owner.post(f"/workflows/{saved['id']}/enabled", json={"enabled": True})
    work()
    assert status(owner, document) == "draft" and runs(owner) == []


def test_approved_invoice_is_emailed_and_failures_can_be_retried(owner, smtp):  # noqa: F811
    send_by_hand_only(owner)  # the workflow is what sends here
    workflow(owner, example("email-on-approval"))
    customer = party(owner, email="ap@bright.example")
    document = approve(owner, create(owner, body(customer)))
    work()

    [run] = runs(owner)
    assert run["status"] == "failed" and "account" in run["detail"]
    assert owner.put("/email/account", json=ACCOUNT).status_code == 200
    assert owner.post(f"/workflows/executions/{run['id']}/retry").status_code == 200
    work()
    work()

    assert runs(owner)[0]["status"] == "succeeded"
    assert [e.rcpt_tos for e in smtp.messages] == [["ap@bright.example"]]
    assert status(owner, document) == "sent"


def test_a_workflow_does_not_email_again_what_approval_sent(owner, smtp):  # noqa: F811
    assert owner.put("/email/account", json=ACCOUNT).status_code == 200
    workflow(owner, example("email-on-approval"))
    approve(owner, create(owner, body(party(owner, email="ap@bright.example"))))
    work()
    for log in logs(owner):
        messaging.deliver(uuid.UUID(owner.user["company_id"]), uuid.UUID(log["id"]))

    assert len(smtp.messages) == 1 and len(logs(owner)) == 1


def sent_document(account, doc_type="invoice", **extra):
    assert account.put("/email/account", json=ACCOUNT).status_code == 200
    send_by_hand_only(account)
    customer = party(account, email="ap@bright.example")
    document = approve(account, create(account, body(customer, doc_type=doc_type, **extra)))
    change(account, Document, delivery="sent")
    return document


def test_reminder_is_sent_once_before_the_due_date(owner, smtp):  # noqa: F811
    today = datetime.now(UTC).date()
    sent_document(owner, issue_date=str(today), due_date=str(today + timedelta(days=2)))
    workflow(owner, example("due-reminder"))
    scan()
    scan()
    [message] = smtp.messages
    assert b"Reminder:" in message.content
    assert len(logs(owner)) == 1


def test_paid_and_long_overdue_invoices_are_not_chased(owner, smtp):  # noqa: F811
    today = datetime.now(UTC).date()
    sent_document(
        owner, issue_date=str(today - timedelta(days=90)), due_date=str(today - timedelta(days=60))
    )
    workflow(
        owner,
        {"trigger": {"type": "invoice.overdue", "days": 1}, "actions": [{"type": "email_party"}]},
    )
    scan()
    assert smtp.messages == []


def test_unanswered_quotation_is_followed_up(owner, smtp):  # noqa: F811
    quotation = sent_document(owner, "quotation")
    saved = workflow(owner, example("quotation-follow-up"))
    response = owner.client.post(
        "/api/v1/email/send",
        json={
            "document_id": quotation["id"],
            "to": ["ap@bright.example"],
            "subject": "Quote",
            "body": "Hi",
        },
        headers=owner.headers | {"Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 202
    work()
    messaging.deliver(uuid.UUID(owner.user["company_id"]), uuid.UUID(response.json()["id"]))
    scan()
    assert len(smtp.messages) == 1  # too soon to follow up

    ago = datetime.now(UTC) - timedelta(days=6)
    change(owner, EmailLog, sent_at=ago)
    change(owner, Workflow, enabled_at=ago)
    scan()
    assert saved["id"] == runs(owner)[0]["workflow_id"]
    assert b"Following up" in smtp.messages[-1].content


def test_workflows_are_private_and_need_permission(owner, make_company):
    owner.invite("Manager")
    saved = workflow(owner, APPROVAL)
    other = make_company("Other Co")
    assert other.get("/workflows").json() == []
    assert (
        other.post(f"/workflows/{saved['id']}/enabled", json={"enabled": False}).status_code == 404
    )
    big(other, party(other))
    work()
    assert runs(owner) == [] and runs(other) == []

    clerk = owner.invite("Accounts Department")
    assert clerk.get("/workflows").status_code == 200
    assert clerk.post("/workflows", json={"name": "x", "definition": APPROVAL}).status_code == 403


def test_impossible_workflows_are_refused(owner):
    bad = {"trigger": {"type": "document.created"}, "actions": [{"type": "email_party"}]}
    assert owner.post("/workflows", json={"name": "x", "definition": bad}).status_code == 422
    examples = owner.get("/workflows/examples").json()
    assert len(examples) == 5
    for definition in (e["definition"] for e in examples):
        assert (
            owner.post("/workflows", json={"name": "x", "definition": definition}).status_code
            == 201
        )
