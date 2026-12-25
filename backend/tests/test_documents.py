import concurrent.futures
import io
from datetime import date, timedelta
from decimal import Decimal

import pytest
from PIL import Image
from pypdf import PdfReader

TODAY = date.today()


def party(account, kind="customers", **extra) -> str:
    response = account.post(f"/{kind}", json={"name": "Bright Foods", **extra})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def body(customer_id, doc_type="invoice", **extra) -> dict:
    return {
        "doc_type": doc_type,
        "customer_id": customer_id,
        "issue_date": str(TODAY),
        "items": [{"description": "Paper", "quantity": "2", "unit_price": "100.00"}],
        **extra,
    }


def create(account, data) -> dict:
    response = account.post("/documents", json=data)
    assert response.status_code == 201, response.text
    return response.json()


def approve(account, document) -> dict:
    response = account.post(
        f"/documents/{document['id']}/approve", json={"version": document["version"]}
    )
    assert response.status_code == 200, response.text
    return response.json()


def png() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (60, 30), "green").save(out, "PNG")
    return out.getvalue()


def pdf_text(account, document) -> str:
    link = account.post(f"/documents/{document['id']}/pdf-link").json()["url"]
    response = account.client.get(link.split("localhost:8000")[1])
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/pdf"
    return " ".join(page.extract_text() for page in PdfReader(io.BytesIO(response.content)).pages)


def test_totals_are_calculated_by_the_server(owner):
    items = [
        {"description": "A", "quantity": "3", "unit_price": "33.33", "tax_percent": "17"},
        {"description": "B", "quantity": "1", "unit_price": "100", "discount_percent": "10"},
    ]
    totals = owner.post("/documents/preview", json={"items": items, "discount_percent": "5"}).json()
    # 99.99 and 90.00; 5% off gives 94.99 and 85.50; tax 16.15 on the first line only.
    assert totals == {
        "amounts": ["99.99", "90.00"],
        "subtotal": "189.99",
        "discount": "9.50",
        "tax": "16.15",
        "total": "196.64",
    }
    saved = create(owner, body(party(owner), items=items, discount_percent="5"))
    assert saved["total"] == "196.64" and saved["status"] == "draft" and saved["number"] is None


@pytest.mark.parametrize(
    "item",
    [
        {"description": "x", "quantity": "0", "unit_price": "1"},
        {"description": "x", "quantity": "1", "unit_price": "-1"},
        {"description": " ", "quantity": "1", "unit_price": "1"},
        {"description": "x", "quantity": "1", "unit_price": "1", "tax_percent": "101"},
    ],
)
def test_bad_lines_are_refused(owner, item):
    assert owner.post("/documents", json=body(party(owner), items=[item])).status_code == 422


def test_numbers_are_assigned_at_approval_in_order(owner):
    customer = party(owner)
    first, second = create(owner, body(customer)), create(owner, body(customer))
    year = TODAY.year
    assert approve(owner, second)["number"] == f"INV-{year}-0001"
    assert approve(owner, first)["number"] == f"INV-{year}-0002"
    quote = approve(owner, create(owner, body(customer, "quotation")))
    assert quote["number"] == f"QUO-{year}-0001"


def test_simultaneous_approvals_get_different_numbers(owner):
    customer = party(owner)
    drafts = [create(owner, body(customer)) for _ in range(6)]
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        numbers = list(pool.map(lambda d: approve(owner, d)["number"], drafts))
    assert sorted(numbers) == [f"INV-{TODAY.year}-{n:04d}" for n in range(1, 7)]


def test_approving_twice_keeps_one_number(owner):
    draft = create(owner, body(party(owner)))
    assert approve(owner, draft)["number"] == approve(owner, draft)["number"]


def test_prefix_can_be_changed(owner):
    owner.put("/number-formats", json=[{"doc_type": "invoice", "prefix": "ACME"}])
    assert approve(owner, create(owner, body(party(owner))))["number"].startswith("ACME-")


def test_stale_edits_are_refused_and_approved_documents_are_locked(owner):
    customer = party(owner)
    draft = create(owner, body(customer))
    update = body(customer, version=1, notes="first")
    assert owner.put(f"/documents/{draft['id']}", json=update).json()["version"] == 2
    stale = owner.put(f"/documents/{draft['id']}", json=update)
    assert stale.status_code == 409
    approved = approve(owner, owner.get(f"/documents/{draft['id']}").json())
    change = body(customer, version=approved["version"])
    assert owner.put(f"/documents/{draft['id']}", json=change).status_code == 409


def test_repeated_create_with_the_same_key_makes_one_document(owner):
    data, headers = body(party(owner)), {"Idempotency-Key": "abc-123"}
    first = owner.client.post(
        "/api/v1/documents", json=data, headers=owner.headers | headers
    ).json()
    again = owner.client.post(
        "/api/v1/documents", json=data, headers=owner.headers | headers
    ).json()
    assert first["id"] == again["id"]
    assert owner.get("/documents").json()["total"] == 1
    other = owner.client.post(
        "/api/v1/documents", json=data | {"notes": "x"}, headers=owner.headers | headers
    )
    assert other.status_code == 422


def test_party_must_match_the_document_type(owner):
    vendor = party(owner, "vendors")
    assert owner.post("/documents", json=body(vendor)).status_code == 404
    order = body(None, "purchase_order", vendor_id=vendor)
    assert create(owner, order)["party_name"] == "Bright Foods"
    assert owner.post("/documents", json=body(None)).status_code == 422


def test_quotation_becomes_invoice(owner):
    quote = approve(owner, create(owner, body(party(owner), "quotation")))
    invoice = owner.post(f"/documents/{quote['id']}/convert", json={"doc_type": "invoice"}).json()
    assert invoice["source_number"] == quote["number"] and invoice["total"] == quote["total"]
    wrong = owner.post(f"/documents/{quote['id']}/convert", json={"doc_type": "receipt"})
    assert wrong.status_code == 422


def test_credit_note_reduces_the_invoice_and_voiding_restores_it(owner):
    customer = party(owner)
    invoice = approve(owner, create(owner, body(customer)))
    half = [{"description": "Returned", "quantity": "1", "unit_price": "100"}]
    credit_body = body(customer, "credit_note", source_id=invoice["id"], items=half)
    credit = approve(owner, create(owner, credit_body))
    assert owner.get(f"/documents/{invoice['id']}").json()["balance"] == "100.00"

    too_much = create(owner, credit_body | {"items": [half[0] | {"quantity": "2"}]})
    refused = owner.post(f"/documents/{too_much['id']}/approve", json={"version": 1})
    assert refused.status_code == 409
    # The refused approval must not use up a number.
    third = approve(owner, create(owner, credit_body))
    assert third["number"] == f"CN-{TODAY.year}-0002"

    void_invoice = owner.post(f"/documents/{invoice['id']}/void", json={"reason": "wrong"})
    assert void_invoice.status_code == 409
    for note in (credit, third):
        owner.post(f"/documents/{note['id']}/void", json={"reason": "entered twice"})
    assert owner.get(f"/documents/{invoice['id']}").json()["balance"] == "200.00"


def test_credit_note_needs_an_invoice(owner):
    assert owner.post("/documents", json=body(party(owner), "credit_note")).status_code == 422


def test_overdue_is_derived_and_filterable(owner):
    customer = party(owner)
    past = {"issue_date": str(TODAY - timedelta(40)), "due_date": str(TODAY - timedelta(10))}
    late = approve(owner, create(owner, body(customer, **past)))
    current = approve(owner, create(owner, body(customer)))
    assert late["status"] == "overdue" and current["status"] == "approved"

    def ids(status):
        return [d["id"] for d in owner.get(f"/documents?status={status}").json()["items"]]

    assert ids("overdue") == [late["id"]]
    assert ids("approved") == [current["id"]]


def test_search_archive_duplicate_and_history(owner):
    customer = party(owner, name="Zeta 100% Mills")
    document = create(owner, body(customer, reference="PO-77"))
    assert owner.get("/documents?q=PO-77").json()["total"] == 1
    assert owner.get("/documents?q=100%25").json()["total"] == 1
    assert owner.get("/documents?q=10_%25").json()["total"] == 0
    copy = owner.post(f"/documents/{document['id']}/duplicate").json()
    assert copy["id"] != document["id"] and copy["number"] is None
    owner.post(f"/documents/{document['id']}/archive")
    assert owner.get("/documents").json()["total"] == 1
    assert owner.get("/documents?archived=true").json()["total"] == 1
    actions = [e["action"] for e in owner.get(f"/documents/{document['id']}/timeline").json()]
    assert actions == ["created", "archived"]


def test_employee_prepares_but_cannot_approve(owner):
    employee = owner.invite("Employee")
    customer = party(owner)
    draft = create(employee, body(customer))
    refused = employee.post(f"/documents/{draft['id']}/approve", json={"version": 1})
    assert refused.status_code == 403
    assert employee.post("/customers", json={"name": "New"}).status_code == 403
    manager = owner.invite("Manager")
    assert approve(manager, draft)["status"] == "approved"


def test_pdf_shows_the_document(owner):
    customer = party(owner, address="12 Mall Road", city="Lahore")
    assert (
        owner.client.put(
            "/api/v1/branding/logo", headers=owner.headers, files={"file": ("l.png", png())}
        ).status_code
        == 200
    )
    hostile = "<b>not markup</b> & <img src=x>"
    items = [{"description": hostile, "quantity": "2", "unit_price": "1500"}]
    draft = create(owner, body(customer, items=items, notes="Thank you"))
    text = " ".join(pdf_text(owner, draft).split())
    assert "DRAFT" in text and hostile in text and "3,000.00" in text and "Bright Foods" in text
    approved = approve(owner, draft)
    text = pdf_text(owner, approved)
    assert approved["number"] in text and "DRAFT" not in text
    note = create(owner, body(customer, "delivery_note"))
    assert "Unit price" not in pdf_text(owner, note)


def test_invoice_pdf_lists_every_item_with_quantity_and_unit(owner):
    customer = party(owner)
    items = [
        {"description": "Rice", "quantity": "5", "unit": "kg", "unit_price": "200"},
        {"description": "Cooking oil", "quantity": "12", "unit": "litre", "unit_price": "450"},
        {"description": "Delivery", "quantity": "1", "unit": "trip", "unit_price": "1000"},
    ]
    text = pdf_text(owner, create(owner, body(customer, items=items)))
    for expected in ("Rice", "Cooking oil", "Delivery", "kg", "litre", "trip", "Unit", "7,400.00"):
        assert expected in text


def test_pdf_links_cannot_be_forged(owner):
    assert owner.client.get("/api/v1/pdf?token=nonsense").status_code == 401
    # A sign-in token must not work as a download token.
    token = owner.tokens["access_token"]
    assert owner.client.get(f"/api/v1/pdf?token={token}").status_code == 401


def test_uploads_are_checked_by_content(owner):
    def upload(data, name="x.png"):
        return owner.client.put(
            "/api/v1/branding/logo", headers=owner.headers, files={"file": (name, data)}
        )

    assert upload(b"<svg onload=alert(1)>").status_code == 422
    assert upload(b"0" * (2 * 1024 * 1024 + 1)).status_code == 413
    assert upload(png()).json()["has_logo"] is True
    stored = owner.get("/branding/logo")
    assert stored.status_code == 200 and stored.content.startswith(b"\x89PNG")


def test_tax_rates_keep_one_default(owner):
    first = owner.post("/tax-rates", json={"name": "GST", "rate": "17", "is_default": True}).json()
    owner.post("/tax-rates", json={"name": "Zero", "rate": "0", "is_default": True})
    rates = {r["name"]: r["is_default"] for r in owner.get("/tax-rates").json()}
    assert rates == {"GST": False, "Zero": True}
    assert owner.delete(f"/tax-rates/{first['id']}").status_code == 204


def test_customers_can_be_searched_and_edited(owner):
    contact = {"name": "Sara", "email": "sara@example.com"}
    customer = party(owner, email="ap@bright.example", contacts=[contact])
    saved = owner.get(f"/customers/{customer}").json()
    assert saved["contacts"][0]["name"] == "Sara"
    owner.put(f"/customers/{customer}", json={"name": "Bright Foods Ltd", "contacts": []})
    assert owner.get("/customers?q=ltd").json()["items"][0]["contacts"] == []
    owner.post(f"/customers/{customer}/archive")
    assert owner.get("/customers").json()["total"] == 0
    assert owner.post("/documents", json=body(customer)).status_code == 409


def test_documents_stay_inside_their_company(make_company):
    first, second = make_company("First"), make_company("Second")
    theirs = party(second)
    document = create(second, body(theirs))
    mine = party(first)
    attempts = [
        first.get(f"/documents/{document['id']}"),
        first.get(f"/documents/{document['id']}/timeline"),
        first.post(f"/documents/{document['id']}/pdf-link"),
        first.post(f"/documents/{document['id']}/approve", json={"version": 1}),
        first.post(f"/documents/{document['id']}/duplicate"),
        first.get(f"/customers/{theirs}"),
        first.put(f"/customers/{theirs}", json={"name": "x"}),
        first.post("/documents", json=body(theirs)),
        first.post("/documents", json=body(mine, source_id=document["id"])),
    ]
    assert [a.status_code for a in attempts] == [404] * len(attempts)
    assert first.get("/documents").json()["total"] == 0
    assert approve(second, document)["number"] == f"INV-{TODAY.year}-0001"
    own = approve(first, create(first, body(mine)))
    assert Decimal(own["total"]) == 200 and own["number"] == f"INV-{TODAY.year}-0001"
