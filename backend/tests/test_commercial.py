import csv
import io
import zipfile
from datetime import UTC, datetime, timedelta

import pytest
from conftest import PASSWORD
from sqlalchemy import func, select, update
from test_documents import body as document_body
from test_documents import create, party

from app.cli import set_operator
from app.core import totp
from app.core.config import get_settings
from app.core.database import Base, SessionLocal
from app.modules.company import lifecycle
from app.modules.company.models import Company


@pytest.fixture
def billing(monkeypatch):
    monkeypatch.setattr(get_settings(), "billing_enabled", True)


@pytest.fixture
def operator(make_company):
    account = make_company("Operator Ltd")
    assert set_operator(account.email, True)
    return account


def set_company(account, **values):
    with SessionLocal(info={"system": True}) as db:
        db.execute(update(Company).where(Company.id == account.user["company_id"]).values(**values))
        db.commit()


def expire_trial(account):
    set_company(account, created_at=datetime.now(UTC) - timedelta(days=60))


def login(account, **extra):
    body = {"email": account.email, "password": PASSWORD, "client": "mobile", **extra}
    return account.client.post("/api/v1/auth/login", json=body)


def turn_on_mfa(account):
    secret = account.post("/auth/mfa/setup", json={"password": PASSWORD}).json()["secret"]
    code = totp.code_at(secret, totp.current_step())
    response = account.post("/auth/mfa/enable", json={"code": code})
    assert response.status_code == 200, response.text
    return secret, response.json()["codes"]


def test_totp_matches_the_published_test_values():
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # RFC 6238, "12345678901234567890"
    assert totp.code_at(secret, 59 // 30) == "287082"
    assert totp.code_at(secret, 1111111109 // 30) == "081804"


def test_two_step_sign_in(owner):
    secret, recovery = turn_on_mfa(owner)

    asked = login(owner)
    assert asked.status_code == 401 and asked.json()["code"] == "mfa_required"
    assert login(owner, code="000000").status_code == 401
    # The code used to switch it on cannot be used a second time.
    assert login(owner, code=totp.code_at(secret, totp.current_step())).status_code == 401
    assert login(owner, code=totp.code_at(secret, totp.current_step() + 1)).status_code == 200
    assert login(owner, code=recovery[0]).status_code == 200
    assert login(owner, code=recovery[0]).status_code == 401
    wrong = login(owner, password="nope", code=recovery[1])  # noqa: S106
    assert wrong.status_code == 401 and "code" not in wrong.json()

    body = {"password": PASSWORD, "code": recovery[1]}
    assert owner.post("/auth/mfa/disable", json=body).status_code == 204
    assert login(owner).status_code == 200


def test_a_person_can_delete_their_account(owner):
    colleague = owner.invite("Employee")
    alone = owner.post("/auth/account/delete", json={"password": PASSWORD})
    assert alone.status_code == 409 and "only Company Admin" in alone.json()["detail"]
    assert colleague.post("/auth/account/delete", json={"password": "wrong"}).status_code == 403

    assert colleague.post("/auth/account/delete", json={"password": PASSWORD}).status_code == 204
    assert colleague.get("/auth/me").status_code == 401
    assert login(colleague).status_code == 401
    assert [u["name"] for u in owner.get("/users").json()] == ["Owner"]
    # The address is free again, so the same person could be invited later.
    invite = {"email": colleague.email, "role_id": owner.role_id("Employee")}
    assert owner.post("/invitations", json=invite).status_code == 201


def test_closing_a_company_and_purging_it(owner, make_company, operator):
    other = make_company("Keeps Going")
    customer = party(owner, email="a@example.com")
    create(owner, document_body(customer))
    wrong = {"password": PASSWORD, "company_name": "Someone Else"}
    assert owner.post("/company/close", json=wrong).status_code == 422
    body = {"password": PASSWORD, "company_name": "Acme Traders"}
    assert owner.post("/company/close", json=body).status_code == 204
    assert owner.get("/auth/me").status_code == 401
    assert login(owner).status_code == 401

    assert lifecycle.purge_closed() == 0  # still inside the waiting period
    company_id = owner.user["company_id"]
    reopened = operator.post(f"/platform/companies/{company_id}/reopen")
    assert reopened.json()["state"] == "active"
    again = login(owner)
    assert again.status_code == 200

    set_company(owner, closed_at=datetime.now(UTC) - timedelta(days=31))
    assert lifecycle.purge_closed() == 1
    with SessionLocal(info={"system": True}) as db:
        for table in Base.metadata.sorted_tables:
            if "company_id" in table.c:
                query = select(func.count()).select_from(table)
                assert db.scalar(query.where(table.c.company_id == company_id)) == 0, table.name
    assert other.get("/auth/me").status_code == 200


def test_the_export_holds_the_records_but_no_secrets(owner, make_company):
    party(owner, name="=HYPERLINK(1)")
    party(make_company("Other"), name="Not mine")
    response = owner.get("/company/export")
    assert response.status_code == 200
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    customers = archive.read("customers.csv").decode()
    assert "'=HYPERLINK(1)" in customers and "Not mine" not in customers
    header = next(csv.reader(io.StringIO(archive.read("users.csv").decode())))
    assert "email" in header and "password_hash" not in header
    assert owner.invite("Manager").get("/company/export").status_code == 403


def upload(account, text, dry_run):
    files = {"file": ("people.csv", text.encode("utf-8-sig"), "text/csv")}
    return account.post(f"/customers/import?dry_run={str(dry_run).lower()}", files=files)


def test_customers_are_imported_from_csv(owner):
    party(owner, name="Already Here")
    good = "Name,Email,City\nBilal Stores,b@example.com,Lahore\nalready here,,\n,,\n"
    checked = upload(owner, good, True).json()
    assert checked == {"added": 1, "skipped": ["already here"], "errors": []}
    assert owner.get("/customers").json()["total"] == 1
    assert upload(owner, good, False).json()["added"] == 1
    assert owner.get("/customers").json()["total"] == 2

    bad = upload(owner, "name,email\nFine Co,f@example.com\nBroken,not-an-email\n", False).json()
    assert bad["added"] == 0 and bad["errors"][0]["row"] == 3
    assert owner.get("/customers").json()["total"] == 2
    assert upload(owner, "email\na@example.com\n", True).status_code == 422


def test_nothing_is_locked_while_billing_is_off(owner):
    expire_trial(owner)
    assert owner.get("/auth/me").json()["access"] == "active"
    party(owner)


def test_an_ended_trial_is_read_only_until_the_operator_confirms_payment(billing, owner, operator):
    assert owner.get("/auth/me").json()["access"] == "trial"
    customer = party(owner)
    expire_trial(owner)
    assert owner.get("/auth/me").json()["access"] == "lapsed"
    refused = owner.post("/customers", json={"name": "More"})
    assert refused.status_code == 402 and "read-only" in refused.json()["detail"]
    assert owner.get(f"/customers/{customer}").status_code == 200
    assert owner.get("/company/export").status_code == 200
    assert login(owner).status_code == 200

    plan = operator.post(
        "/platform/plans",
        json={
            "name": "Small",
            "price": "1500.00",
            "currency": "PKR",
            "period_months": 1,
            "max_users": 2,
            "max_documents_per_month": 1,
        },
    ).json()
    text = {"payment_instructions": "Pay to the test account"}
    assert operator.put("/platform/settings", json=text).status_code == 200
    seen = owner.get("/billing").json()
    assert seen["payment_instructions"] == "Pay to the test account"
    assert seen["plans"][0]["price"] == "1500.00"

    claim = {"plan_id": plan["id"], "reference": "TXN-123"}
    made = owner.post("/billing/claims", json=claim)
    assert made.status_code == 201, made.text
    assert owner.post("/billing/claims", json=claim).status_code == 409
    waiting = operator.get("/platform/claims").json()
    assert waiting[0]["company_name"] == "Acme Traders"
    path = f"/platform/claims/{made.json()['id']}/approve"
    assert operator.post(path, json={}).status_code == 200
    assert operator.post(path, json={}).status_code == 409
    assert owner.get("/auth/me").json()["access"] == "active"

    # The plan's limits now apply.
    create(owner, document_body(customer))
    owner.invite("Employee")
    full = owner.post(
        "/invitations", json={"email": "x@example.com", "role_id": owner.role_id("Employee")}
    )
    assert full.status_code == 409 and "2 users" in full.json()["detail"]
    second = owner.post("/documents", json=document_body(customer, "quotation"))
    assert second.status_code == 409 and "a month" in second.json()["detail"]


def test_the_console_is_hidden_and_suspension_stops_changes(owner, operator):
    assert owner.get("/platform/companies").status_code == 404
    assert owner.post("/platform/plans", json={}).status_code in (404, 422)
    rows = operator.get("/platform/companies", params={"q": "acme"}).json()
    assert rows["total"] == 1 and rows["items"][0]["users"] == 1

    company_id = owner.user["company_id"]
    assert operator.post(f"/platform/companies/{company_id}/suspend").json()["state"] == "suspended"
    assert owner.post("/customers", json={"name": "No"}).status_code == 402
    assert operator.post(f"/platform/companies/{company_id}/resume").status_code == 200
    party(owner)
    actions = [e["action"] for e in owner.get("/audit-logs").json()]
    assert "operator.suspended" in actions


def test_a_tenant_cannot_change_plans_in_the_database(billing, owner):
    from app.modules.billing.models import Plan

    with SessionLocal(info={"company_id": owner.user["company_id"]}) as db:
        db.add(Plan(name="Free", price=0, currency="PKR", period_months=1))
        with pytest.raises(Exception, match="row-level security"):
            db.flush()
