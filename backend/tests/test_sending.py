"""What approving and sending do to invoices and quotations, against a real mail server."""

import email
import uuid
from email.message import EmailMessage

import pytest

from app.modules.messaging import service
from app.workers import dispatch
from tests.test_documents import approve, body, create, party
from tests.test_email import ACCOUNT, logs, smtp  # noqa: F401 - the mail server fixture

RULES = {
    "invoice_needs_approval": True,
    "invoice_auto_send": True,
    "quotation_needs_approval": True,
    "quotation_auto_send": False,
}


def setup(owner, address="ap@bright.example", account=True):
    if account:
        assert owner.put("/email/account", json=ACCOUNT).status_code == 200
    return party(owner, email=address) if address else party(owner)


def act(account, document, action):
    return account.post(
        f"/documents/{document['id']}/{action}", json={"version": document["version"]}
    )


def fetch(account, document):
    return account.get(f"/documents/{document['id']}").json()


def deliver_all(account):
    for log in logs(account):
        service.deliver(uuid.UUID(account.user["company_id"]), uuid.UUID(log["id"]))


def quotation(account, customer):
    return create(account, body(customer, doc_type="quotation", due_date=None))


def test_saving_a_draft_sends_nothing(owner, smtp):  # noqa: F811
    document = create(owner, body(setup(owner)))
    deliver_all(owner)
    assert document["status"] == "draft"
    assert logs(owner) == [] and smtp.messages == []


def test_approving_an_invoice_emails_its_pdf_once(owner, smtp):  # noqa: F811
    document = create(owner, body(setup(owner)))
    approved = approve(owner, document)
    assert approved["email_notice"] == ""
    approve(owner, document)  # a second click
    deliver_all(owner)

    assert len(logs(owner)) == 1 and len(smtp.messages) == 1
    message = email.message_from_bytes(smtp.messages[0].content)
    assert smtp.messages[0].rcpt_tos == ["ap@bright.example"]
    assert [p.get_content_type() for p in message.walk()][-1] == "application/pdf"
    assert fetch(owner, document)["status"] == "sent"


def test_a_failed_email_never_marks_the_invoice_sent(owner, smtp):  # noqa: F811
    smtp.reply = "550 No such mailbox"
    document = create(owner, body(setup(owner)))
    approve(owner, document)
    deliver_all(owner)

    saved = fetch(owner, document)
    assert (saved["status"], saved["delivery"]) == ("approved", "failed")
    assert logs(owner)[0]["status"] == "failed" and "550" in logs(owner)[0]["error"]


def test_approval_stands_when_there_is_no_address_or_account(owner):
    nobody = create(owner, body(setup(owner, address=None, account=False)))
    result = approve(owner, nobody)
    assert result["lifecycle"] == "approved" and "no email address" in result["email_notice"]
    assert logs(owner) == []

    reachable = create(owner, body(party(owner, name="Cedar", email="a@cedar.example")))
    result = approve(owner, reachable)
    assert "account" in result["email_notice"] and result["delivery"] == "failed"
    assert [log["status"] for log in logs(owner)] == ["failed"]


def test_without_auto_send_approval_emails_nothing(owner, smtp):  # noqa: F811
    assert owner.put("/email/rules", json=RULES | {"invoice_auto_send": False}).status_code == 200
    approve(owner, create(owner, body(setup(owner))))
    deliver_all(owner)
    assert logs(owner) == [] and smtp.messages == []


def test_send_quotation_approves_and_emails(owner, smtp):  # noqa: F811
    document = quotation(owner, setup(owner))
    response = act(owner, document, "send")
    assert response.status_code == 200, response.text
    deliver_all(owner)
    assert len(smtp.messages) == 1
    assert fetch(owner, document)["status"] == "sent"
    assert act(owner, document, "send").status_code == 409  # already approved


def test_sending_keeps_the_draft_when_it_cannot_be_emailed(owner, smtp):  # noqa: F811
    document = quotation(owner, setup(owner, address=None))
    response = act(owner, document, "send")
    assert response.status_code == 409 and "email address" in response.json()["detail"]
    assert fetch(owner, document)["status"] == "draft"


def test_sending_needs_approval_unless_the_company_says_otherwise(owner, smtp):  # noqa: F811
    permissions = ["documents.view", "documents.manage", "email.send"]
    role = owner.post("/roles", json={"name": "Clerk", "permissions": permissions})
    assert role.status_code == 201, role.text
    clerk = owner.invite("Clerk")
    document = create(owner, body(setup(owner)))
    assert act(clerk, document, "send").status_code == 403
    assert act(clerk, document, "approve").status_code == 403
    assert fetch(owner, document)["status"] == "draft"

    assert clerk.put("/email/rules", json=RULES).status_code == 403
    owner.put("/email/rules", json=RULES | {"invoice_needs_approval": False})
    assert act(clerk, document, "send").status_code == 200
    deliver_all(owner)
    assert len(smtp.messages) == 1


def test_without_a_queue_the_email_is_sent_straight_away(owner, smtp, monkeypatch):  # noqa: F811
    from app.workers.tasks import send_email

    def no_queue(*args, **kwargs):
        raise ConnectionError("no broker")

    monkeypatch.setattr(send_email, "apply_async", no_queue)
    document = create(owner, body(setup(owner)))
    approve(owner, document)
    assert len(smtp.messages) == 1 and logs(owner)[0]["status"] == "sent"
    assert dispatch.service is service


def test_the_test_email_reports_success_and_failure(owner, smtp):  # noqa: F811
    setup(owner)
    assert owner.client.post("/api/v1/email/account/test", headers=owner.headers).json()["sent"]
    smtp.reply = "550 Refused"
    result = owner.client.post("/api/v1/email/account/test", headers=owner.headers).json()
    assert result["sent"] is False and "550" in result["detail"]


def test_gmail_app_passwords_are_saved_without_spaces(owner):
    from app.core.database import SessionLocal
    from app.core.secrets_box import open_sealed
    from app.modules.messaging.models import EmailAccount

    values = ACCOUNT | {"host": "smtp.gmail.com", "port": 587, "security": "starttls"}
    made_up = "abcd efgh ijkl mnop"
    assert owner.put("/email/account", json=values | {"password": made_up}).status_code == 200
    with SessionLocal(info={"company_id": owner.user["company_id"]}) as db:
        saved = db.get(EmailAccount, uuid.UUID(owner.user["company_id"]))
        assert open_sealed(saved.secret) == "abcdefghijklmnop"


def test_an_unreachable_mail_server_says_why():
    from unittest import mock

    from app.modules.messaging import providers

    account = mock.Mock(
        host="smtp.example.com", port=587, security="starttls", username="", secret=""
    )
    with (
        mock.patch.object(providers, "check_server"),
        mock.patch("smtplib.SMTP", side_effect=TimeoutError("timed out")),
        pytest.raises(providers.SendError) as caught,
    ):
        providers.send_smtp(account, EmailMessage())
    assert "TimeoutError: timed out" in str(caught.value) and caught.value.retry
