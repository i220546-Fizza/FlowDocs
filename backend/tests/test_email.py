import email
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from aiosmtpd.controller import Controller
from sqlalchemy import select, update

from app.core.database import SessionLocal
from app.modules.messaging import providers, service
from app.modules.messaging.models import EmailAccount, EmailLog
from app.modules.notifications import service as notifications
from tests.test_documents import approve, body, create, party


class Sink:
    """A real SMTP server that keeps what it receives."""

    def __init__(self):
        self.messages = []
        self.reply = "250 OK"

    async def handle_DATA(self, server, session, envelope):
        if self.reply.startswith("250"):
            self.messages.append(envelope)
        return self.reply


@pytest.fixture
def smtp():
    sink = Sink()
    controller = Controller(sink, hostname="127.0.0.1", port=8025)
    controller.start()
    yield sink
    controller.stop()


ACCOUNT = {
    "from_email": "billing@acme.example",
    "from_name": "Acme Billing",
    "host": "127.0.0.1",
    "port": 8025,
    "security": "none",
}


@pytest.fixture
def ready(owner, smtp):
    assert owner.put("/email/account", json=ACCOUNT).status_code == 200
    send_by_hand_only(owner)
    customer = party(owner, email="ap@bright.example")
    return approve(owner, create(owner, body(customer)))


def send_by_hand_only(account):
    """These tests are about emails somebody chooses to send, not the one approval sends."""
    rules = account.get("/email/rules").json() | {"invoice_auto_send": False}
    assert account.put("/email/rules", json=rules).status_code == 200


def send(account, document, key=None, **extra):
    draft = account.get(f"/email/draft?document_id={document['id']}").json()
    payload = {k: draft[k] for k in ("to", "cc", "subject", "body")} | extra
    return account.client.post(
        "/api/v1/email/send",
        json={"document_id": document["id"], **payload},
        headers=account.headers | {"Idempotency-Key": key or str(uuid.uuid4())},
    )


def deliver(account, log):
    return service.deliver(uuid.UUID(account.user["company_id"]), uuid.UUID(log["id"]))


def logs(account):
    return account.get("/email/logs").json()["items"]


def make_due(account):
    with SessionLocal(info={"company_id": account.user["company_id"]}) as db:
        db.execute(update(EmailLog).values(next_attempt_at=datetime.now(UTC)))
        db.commit()


def test_document_is_delivered_with_its_pdf(owner, smtp, ready):
    response = send(owner, ready, cc=["boss@acme.example"])
    assert response.status_code == 202 and response.json()["status"] == "queued"
    assert deliver(owner, response.json()) == "sent"

    [envelope] = smtp.messages
    assert envelope.rcpt_tos == ["ap@bright.example", "boss@acme.example"]
    message = email.message_from_bytes(envelope.content)
    assert message["Subject"] == f"Invoice {ready['number']} from Acme Traders"
    attachment = next(p for p in message.walk() if p.get_content_type() == "application/pdf")
    assert attachment.get_payload(decode=True).startswith(b"%PDF")

    assert owner.get(f"/documents/{ready['id']}").json()["status"] == "sent"
    history = owner.get(f"/documents/{ready['id']}/timeline").json()
    assert history[-1]["action"] == "emailed"
    # A second worker, or a repeated job, does nothing.
    assert deliver(owner, response.json()) is None
    assert len(smtp.messages) == 1


def test_the_same_request_is_queued_once(owner, ready):
    first, second = send(owner, ready, key="key-12345"), send(owner, ready, key="key-12345")
    assert first.json()["id"] == second.json()["id"] and len(logs(owner)) == 1


def test_drafts_cannot_be_emailed(owner, ready):
    draft = create(owner, body(party(owner, email="x@bright.example")))
    assert send(owner, draft).status_code == 409


def test_temporary_failure_is_retried_then_given_up(owner, smtp, ready):
    smtp.reply = "451 Try again later"
    log = send(owner, ready).json()
    assert deliver(owner, log) == "queued"
    assert logs(owner)[0]["error"].startswith("451")
    assert deliver(owner, log) is None  # not due yet
    for _ in service.RETRY_MINUTES:
        make_due(owner)
        deliver(owner, log)
    assert logs(owner)[0]["status"] == "failed" and logs(owner)[0]["attempts"] == 5
    assert owner.get(f"/documents/{ready['id']}").json()["delivery"] == "failed"
    assert owner.get("/notifications").json()["items"][0]["kind"] == "email_failed"

    smtp.reply = "250 OK"
    assert owner.post(f"/email/logs/{log['id']}/retry").status_code == 200
    assert deliver(owner, log) == "sent"


def test_permanent_refusal_is_not_retried(owner, smtp, ready):
    smtp.reply = "550 No such user"
    log = send(owner, ready).json()
    assert deliver(owner, log) == "failed"


def test_interrupted_send_is_not_repeated_automatically(owner, smtp, ready):
    send(owner, ready)
    with SessionLocal(info={"system": True}) as db:
        db.execute(
            update(EmailLog).values(
                status="sending", sending_since=datetime.now(UTC) - timedelta(hours=1)
            )
        )
        db.commit()
    assert service.due_emails() == []
    assert "interrupted" in logs(owner)[0]["error"] and smtp.messages == []


def test_password_is_encrypted_and_never_returned(owner):
    owner.put("/email/account", json=ACCOUNT | {"username": "u", "password": "mail-secret"})
    response = owner.get("/email/account")
    assert response.json()["has_password"] and "mail-secret" not in response.text
    with SessionLocal(info={"system": True}) as db:
        assert db.scalar(select(EmailAccount.secret)) != "mail-secret"
    # Pointing the account at another server forgets the password.
    owner.put("/email/account", json=ACCOUNT | {"username": "u", "host": "smtp.other.example"})
    assert owner.get("/email/account").json()["has_password"] is False


def test_deployed_servers_refuse_private_mail_hosts(monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "environment", "production")
    for host, port, security in (
        ("127.0.0.1", 587, "starttls"),
        ("10.0.0.5", 587, "starttls"),
        ("8.8.8.8", 22, "starttls"),
        ("8.8.8.8", 587, "none"),
    ):
        with pytest.raises(providers.SendError):
            providers.check_server(host, port, security)


def test_gmail_is_sent_through_the_api(owner, ready, monkeypatch):
    """Google is imitated here; this has not been run against a real Google account."""
    from app.core.config import get_settings
    from app.core.secrets_box import seal

    monkeypatch.setattr(get_settings(), "google_client_id", "client")
    monkeypatch.setattr(get_settings(), "google_client_secret", "secret")
    with SessionLocal(info={"company_id": owner.user["company_id"]}) as db:
        account = db.get(EmailAccount, uuid.UUID(owner.user["company_id"]))
        account.provider, account.secret = "gmail", seal("refresh")
        db.commit()
    calls = []

    def fake_post(url, **kwargs):
        calls.append((url, kwargs))
        return httpx.Response(200, json={"access_token": "t"}, request=httpx.Request("POST", url))

    monkeypatch.setattr(providers.httpx, "post", fake_post)
    assert deliver(owner, send(owner, ready).json()) == "sent"
    assert [url for url, _ in calls] == [providers.GOOGLE_TOKEN_URL, providers.GMAIL_SEND_URL]


def test_approval_round_trip_and_notifications(owner):
    employee = owner.invite("Employee")
    draft = create(employee, body(party(owner)))
    submitted = employee.post(f"/documents/{draft['id']}/submit", json={"version": 1}).json()
    assert submitted["status"] == "pending_approval"
    assert (
        employee.put(
            f"/documents/{draft['id']}", json=body(draft["customer_id"], version=1)
        ).status_code
        == 409
    )

    inbox = owner.get("/notifications").json()
    assert inbox["unread"] == 1 and inbox["items"][0]["kind"] == "approval_requested"
    refused = owner.post(
        f"/documents/{draft['id']}/reject", json={"version": 1, "comment": "Wrong price"}
    )
    assert refused.json()["status"] == "rejected"
    assert employee.get("/notifications").json()["items"][0]["body"] == "Wrong price"

    edited = employee.put(
        f"/documents/{draft['id']}", json=body(draft["customer_id"], version=1)
    ).json()
    assert edited["status"] == "draft" and edited["version"] == 2
    employee.post(f"/documents/{draft['id']}/submit", json={"version": 2})
    assert approve(owner, edited)["status"] == "approved"
    assert "approved" in employee.get("/notifications").json()["items"][0]["title"]

    owner.post("/notifications/read-all")
    assert owner.get("/notifications").json()["unread"] == 0


def test_withdrawn_request_returns_to_draft(owner):
    draft = create(owner, body(party(owner)))
    owner.post(f"/documents/{draft['id']}/submit", json={"version": 1})
    assert owner.post(f"/documents/{draft['id']}/withdraw").json()["status"] == "draft"


def test_push_reaches_signed_in_phones_only(owner, monkeypatch):
    """Expo's service is imitated here; push has not been tried on a real phone."""
    employee = owner.invite("Employee")
    token = {"push_token": "ExponentPushToken[abc]", "platform": "android"}
    assert owner.post("/devices", json=token).status_code == 204
    draft = create(employee, body(party(owner)))
    employee.post(f"/documents/{draft['id']}/submit", json={"version": 1})
    sent = []

    def fake_post(url, json, **kwargs):
        sent.extend(json)
        return httpx.Response(200, json={"data": [{}]}, request=httpx.Request("POST", url))

    monkeypatch.setattr(notifications.httpx, "post", fake_post)
    with SessionLocal(info={"system": True}) as db:
        assert notifications.push_pending(db) == 1
        assert notifications.push_pending(db) == 0
    assert sent[0]["to"] == token["push_token"]


def test_other_companies_cannot_see_or_send(make_company, smtp):
    first, second = make_company("First"), make_company("Second")
    second.put("/email/account", json=ACCOUNT)
    document = approve(second, create(second, body(party(second, email="a@b.example"))))
    log = send(second, document).json()
    assert first.get("/email/logs").json()["total"] == 0
    assert first.get(f"/email/draft?document_id={document['id']}").status_code == 404
    assert first.post(f"/email/logs/{log['id']}/retry").status_code == 404
    assert first.get("/email/account").json()["provider"] is None
    assert service.deliver(uuid.UUID(first.user["company_id"]), uuid.UUID(log["id"])) is None
