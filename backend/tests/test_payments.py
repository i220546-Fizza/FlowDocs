import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from tests.test_documents import approve, body, create, party

TODAY = date.today()


def invoice(account, customer, price="1000", **extra):
    items = [{"description": "Work", "quantity": "1", "unit_price": price}]
    return approve(account, create(account, body(customer, items=items, **extra)))


def pay(account, customer, *parts, key=None):
    return account.client.post(
        "/api/v1/payments",
        json={
            "customer_id": customer,
            "paid_on": str(TODAY),
            "method": "bank_transfer",
            "allocations": [{"document_id": d["id"], "amount": a} for d, a in parts],
        },
        headers=account.headers | {"Idempotency-Key": key or str(uuid.uuid4())},
    )


def fresh(account, document):
    return account.get(f"/documents/{document['id']}").json()


def test_part_and_full_payment_update_the_invoice_and_reversal_restores_it(owner):
    customer = party(owner)
    first, second = invoice(owner, customer), invoice(owner, customer, "500")
    part = pay(owner, customer, (first, "400"))
    assert part.status_code == 201, part.text
    assert (fresh(owner, first)["status"], fresh(owner, first)["balance"]) == (
        "partially_paid",
        "600.00",
    )

    both = pay(owner, customer, (first, "600"), (second, "500")).json()
    assert both["amount"] == "1100.00"
    assert fresh(owner, first)["status"] == fresh(owner, second)["status"] == "paid"
    listed = owner.get("/documents?status=paid").json()["items"]
    assert {d["id"] for d in listed} == {first["id"], second["id"]}

    assert owner.post(f"/payments/{both['id']}/void", json={"reason": "Bounced"}).status_code == 200
    assert fresh(owner, first)["balance"] == "600.00"
    assert fresh(owner, second)["status"] == "approved"
    assert owner.post(f"/payments/{both['id']}/void", json={"reason": "Again"}).status_code == 409


def test_overpayment_repeats_and_voiding_a_paid_invoice_are_refused(owner):
    customer, other = party(owner), party(owner, name="Other")
    document = invoice(owner, customer)
    assert pay(owner, customer, (document, "1000.01")).status_code == 409
    assert pay(owner, other, (document, "1")).status_code == 422

    key = str(uuid.uuid4())
    one = pay(owner, customer, (document, "600"), key=key)
    again = pay(owner, customer, (document, "600"), key=key)
    assert one.json()["id"] == again.json()["id"]
    assert fresh(owner, document)["balance"] == "400.00"
    assert (
        owner.post(f"/documents/{document['id']}/void", json={"reason": "x" * 5}).status_code == 409
    )


def test_two_payments_at_once_cannot_overpay(owner):
    customer = party(owner)
    document = invoice(owner, customer)
    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(lambda _: pay(owner, customer, (document, "700")).status_code, "ab"))
    assert sorted(codes) == [201, 409]
    assert fresh(owner, document)["balance"] == "300.00"


def test_dashboard_and_reports_add_up(owner):
    customer = party(owner, name="=HYPERLINK(1)")
    late = invoice(
        owner,
        customer,
        issue_date=str(TODAY - timedelta(days=50)),
        due_date=str(TODAY - timedelta(days=45)),
    )
    current = invoice(owner, customer, "300", issue_date=str(TODAY))
    pay(owner, customer, (current, "100"))

    data = owner.get("/dashboard").json()
    assert data["counts"]["invoices"] == 2
    assert data["money"]["states"] == {"paid": 0, "partially_paid": 1, "unpaid": 0, "overdue": 1}
    assert data["money"]["outstanding"] == [
        {"currency": "PKR", "total": "1200.00", "overdue": "1000.00"}
    ]
    assert data["money"]["months"][-1]["collected"] == "100.00"
    assert sum(float(m["invoiced"]) for m in data["money"]["months"]) == 1300

    [row] = owner.get("/reports/receivables").json()
    assert (row["days_31_60"], row["current"], row["total"]) == ("1000.00", "200.00", "1200.00")
    csv = owner.get("/reports/receivables.csv")
    assert "'=HYPERLINK(1)" in csv.text and csv.headers["content-type"].startswith("text/csv")
    assert late["id"]


def test_money_is_hidden_from_people_without_permission(owner, make_company):
    customer = party(owner)
    document = invoice(owner, customer)
    clerk = owner.invite("Employee")
    assert clerk.get("/dashboard").json()["money"] is None
    assert clerk.get("/payments").status_code == 403
    assert clerk.get("/reports/receivables").status_code == 403

    outsider = make_company("Other Co")
    assert pay(outsider, customer, (document, "1")).status_code == 404
    assert outsider.get("/dashboard").json()["money"]["outstanding"] == []
