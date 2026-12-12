import email
import io
import uuid

from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas

from app.modules.intake import parsing, service
from tests.test_documents import party
from tests.test_email import ACCOUNT, smtp  # noqa: F401  (smtp is a fixture)
from tests.test_workflows import runs, work, workflow

LINES = [
    "Sunrise Packaging",
    "TAX INVOICE",
    "Invoice No: SP-2041",
    "Invoice Date: 05/11/2026",
    "Due Date: 20 Nov 2026",
    "Cartons 500 x PKR 90.00",
    "Subtotal PKR 45,000.00",
    "GST 18% PKR 8,100.00",
    "Grand Total PKR 53,100.00",
]


def pdf(lines=LINES) -> bytes:
    out = io.BytesIO()
    page = canvas.Canvas(out)
    for n, line in enumerate(lines):
        page.drawString(72, 780 - n * 22, line)
    page.save()
    return out.getvalue()


def photo() -> bytes:
    image = Image.new("RGB", (1400, 900), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=44)
    for n, line in enumerate(LINES):
        draw.text((80, 60 + n * 80), line, fill="black", font=font)
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def upload(account, data, name="bill.pdf"):
    return account.client.post(
        "/api/v1/incoming",
        files={"file": (name, data, "application/octet-stream")},
        headers=account.headers,
    )


def read(account, response):
    assert response.status_code == 201, response.text
    service.process(uuid.UUID(account.user["company_id"]), uuid.UUID(response.json()["id"]))
    return account.get(f"/incoming/{response.json()['id']}").json()


def test_rules_read_the_usual_fields():
    data = parsing.extract("\n".join(LINES))
    assert data == {
        "vendor_name": "Sunrise Packaging",
        "number": "SP-2041",
        "issue_date": "2026-11-05",
        "due_date": "2026-11-20",
        "currency": "PKR",
        "total": "53100.00",
        "tax": "8100.00",
    }
    assert parsing.classify("Credit Note\nFor invoice 12") == "credit_note"
    assert parsing.parse_date("31/02/2026") is None


def test_a_pdf_is_read_matched_checked_and_filed(owner):
    vendor = party(owner, "vendors", name="Sunrise Packaging")
    found = read(owner, upload(owner, pdf()))
    assert (found["status"], found["kind"], found["vendor_id"]) == (
        "needs_review",
        "invoice",
        vendor,
    )
    assert found["fields"]["total"] == "53100.00" and found["missing"] == []
    assert found["suggested_department"] == "Accounts Department"
    assert found["duplicate_of"] is None

    again = read(owner, upload(owner, pdf()))
    assert again["duplicate_of"] == found["id"]

    body = {
        "kind": "invoice",
        "vendor_id": vendor,
        "fields": found["fields"] | {"number": "SP-2042"},
    }
    filed = owner.put(f"/incoming/{found['id']}", json=body).json()
    assert (filed["status"], filed["number"]) == ("filed", "SP-2042")
    listed = owner.get("/incoming?q=sp-2042").json()["items"]
    assert [d["id"] for d in listed] == [found["id"]]
    original = owner.get(f"/incoming/{found['id']}/file")
    assert original.content == pdf() or original.content.startswith(b"%PDF")


def test_a_photo_is_read_by_text_recognition(owner):
    found = read(owner, upload(owner, photo(), "scan.png"))
    assert found["fields"]["total"] == "53100.00", found["text"]
    assert found["fields"]["number"] == "SP-2041", found["text"]
    assert "vendor" in found["missing"]


def test_wrong_and_damaged_files_are_handled(owner):
    assert upload(owner, b"MZ not a document", "invoice.pdf").status_code == 422
    broken = read(owner, upload(owner, b"%PDF-1.4 broken"))
    assert broken["status"] == "failed" and broken["error"]


def test_received_invoices_are_forwarded_to_accounts_only(owner, smtp):  # noqa: F811
    clerk = owner.invite("Accounts Department")
    assert owner.put("/email/account", json=ACCOUNT).status_code == 200
    example = next(
        e for e in owner.get("/workflows/examples").json() if e["key"] == "forward-incoming"
    )
    workflow(owner, example["definition"])
    read(owner, upload(owner, pdf()))
    work()

    [run] = runs(owner)
    assert run["status"] == "succeeded", run
    [envelope] = smtp.messages
    assert envelope.rcpt_tos == [clerk.email]
    message = email.message_from_bytes(envelope.content)
    attached = next(p for p in message.walk() if p.get_content_type() == "application/pdf")
    assert attached.get_filename() == "bill.pdf"


def test_mail_can_deliver_documents_with_the_company_token(owner, client):
    token = owner.post("/inbound-address").json()["token"]
    message = email.message.EmailMessage()
    message["From"], message["Subject"] = "vendor@sunrise.example", "Invoice"
    message.set_content("See attached")
    message.add_attachment(pdf(), maintype="application", subtype="pdf", filename="inv.pdf")
    message.add_attachment(b"BEGIN", maintype="text", subtype="calendar", filename="x.ics")

    def post(secret):
        return client.post(
            "/api/v1/inbound",
            content=message.as_bytes(),
            headers={"X-FlowDocs-Inbound-Token": secret},
        )

    assert post("wrong").status_code == 401
    assert post(token).json() == {"documents": 1}
    [row] = owner.get("/incoming").json()["items"]
    assert (row["source"], row["sender"]) == ("email", "vendor@sunrise.example")


def test_received_documents_are_private(owner, make_company):
    mine = read(owner, upload(owner, pdf()))
    other = make_company("Other Co")
    assert other.get("/incoming").json()["items"] == []
    assert other.get(f"/incoming/{mine['id']}/file").status_code == 404
    assert owner.invite("Employee").get("/incoming").status_code == 403


def test_hidden_copies_are_delivered_but_not_disclosed(owner, smtp):  # noqa: F811
    from tests.test_documents import approve, body, create
    from tests.test_email import deliver, send

    assert owner.put("/email/account", json=ACCOUNT).status_code == 200
    document = approve(owner, create(owner, body(party(owner, email="ap@bright.example"))))
    log = send(owner, document, bcc=["audit@acme.example"]).json()
    assert deliver(owner, log) == "sent"
    [envelope] = smtp.messages
    assert "audit@acme.example" in envelope.rcpt_tos
    assert b"audit@acme.example" not in envelope.content
