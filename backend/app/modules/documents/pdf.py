"""Draws a document as an A4 PDF."""

from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table

from app.modules.company.models import Company
from app.modules.documents.models import Branding, Document
from app.modules.documents.types import KINDS

INK = colors.HexColor("#22252A")
MUTED = colors.HexColor("#5F6570")
BODY = ParagraphStyle("body", fontName="Helvetica", fontSize=9, leading=12, textColor=INK)
SMALL = ParagraphStyle("small", parent=BODY, textColor=MUTED)
RIGHT = ParagraphStyle("right", parent=BODY, alignment=TA_RIGHT)
BOLD = ParagraphStyle("bold", parent=BODY, fontName="Helvetica-Bold")


def text(value: str, style: ParagraphStyle = BODY) -> Paragraph:
    """User text is escaped: Paragraph would otherwise read it as markup."""
    return Paragraph(escape(value or "").replace("\n", "<br/>"), style)


def picture(data: bytes, max_width: float, max_height: float) -> Image:
    width, height = ImageReader(BytesIO(data)).getSize()
    scale = min(max_width / width, max_height / height)
    return Image(BytesIO(data), width=width * scale, height=height * scale, hAlign="LEFT")


def amount(value) -> str:
    return f"{value:,.2f}"


def render(
    document: Document,
    company: Company,
    party,
    branding: Branding | None,
    logo: bytes | None,
    signature: bytes | None,
    source_number: str | None,
) -> bytes:
    kind = KINDS[document.doc_type]
    accent = colors.HexColor(branding.accent_color if branding else "#556B2F")
    title = ParagraphStyle(
        "title", parent=RIGHT, fontName="Helvetica-Bold", fontSize=18, leading=22, textColor=accent
    )
    out = BytesIO()
    page = SimpleDocTemplate(
        out,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=20 * mm,
        title=f"{kind.title} {document.number or 'draft'}",
        author=company.name,
    )
    width = page.width - 12  # the frame pads 6pt on each side

    address = "\n".join(
        line
        for line in (
            company.address,
            ", ".join(x for x in (company.city, company.country) if x),
            company.phone,
            company.email,
            f"Tax no: {company.tax_number}" if company.tax_number else "",
        )
        if line
    )
    sender = [picture(logo, 45 * mm, 20 * mm), Spacer(1, 3 * mm)] if logo else []
    sender += [text(company.legal_name or company.name, BOLD), text(address, SMALL)]

    facts = [f"Date: {document.issue_date:%d %b %Y}"]
    if document.due_date:
        label = "Valid until" if document.doc_type == "quotation" else "Due"
        facts.append(f"{label}: {document.due_date:%d %b %Y}")
    if document.reference:
        facts.append(f"Reference: {document.reference}")
    if source_number:
        facts.append(f"Against: {source_number}")
    heading = [
        Paragraph(kind.title.upper(), title),
        text(document.number or "DRAFT - NOT APPROVED", RIGHT),
        *([text("VOID", title)] if document.lifecycle == "void" else []),
        *[text(f, RIGHT) for f in facts],
    ]
    plain = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
    ]
    story = [
        Table([[sender, heading]], colWidths=[width * 0.55, width * 0.45], style=plain),
        Spacer(1, 7 * mm),
        text("Supplier" if kind.party == "vendor" else "To", SMALL),
        text(party.name, BOLD),
        text(
            "\n".join(
                x
                for x in (
                    party.shipping_address if document.doc_type == "delivery_note" else "",
                    party.address
                    if document.doc_type != "delivery_note" or not party.shipping_address
                    else "",
                    ", ".join(y for y in (party.city, party.country) if y),
                    party.email,
                    f"Tax no: {party.tax_number}" if party.tax_number else "",
                )
                if x
            ),
            SMALL,
        ),
        Spacer(1, 6 * mm),
    ]

    head = ParagraphStyle("head", parent=BOLD, textColor=colors.white)
    head_right = ParagraphStyle("headRight", parent=head, alignment=TA_RIGHT)
    if kind.priced:
        rows = [["#", "Description", "Qty", "Unit", "Unit price", "Disc.", "Tax %", "Amount"]]
        shares = [0.04, 0.35, 0.08, 0.08, 0.14, 0.06, 0.06, 0.19]
    else:
        rows = [["#", "Description", "Qty", "Unit"]]
        shares = [0.07, 0.66, 0.15, 0.12]
    rows[0] = [Paragraph(c, head if i < 2 else head_right) for i, c in enumerate(rows[0])]
    for item in document.items:
        quantity = f"{item.quantity.normalize():,f}"
        row = [text(str(item.position)), text(item.description), text(quantity, RIGHT)]
        if kind.priced:
            row += [
                text(item.unit, RIGHT),
                text(amount(item.unit_price), RIGHT),
                text(f"{item.discount_percent.normalize():f}", RIGHT),
                text(f"{item.tax_percent.normalize():f}", RIGHT),
                text(amount(item.amount), RIGHT),
            ]
        else:
            row.append(text(item.unit, RIGHT))
        rows.append(row)
    story.append(
        Table(
            rows,
            colWidths=[width * s for s in shares],
            repeatRows=1,
            style=[
                ("BACKGROUND", (0, 0), (-1, 0), accent),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 1), (-1, -1), 0.4, colors.HexColor("#D9D6CC")),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ],
        )
    )

    if kind.priced:
        totals = [("Subtotal", document.subtotal)]
        if document.discount:
            totals.append(("Discount", -document.discount))
        totals += [("Tax", document.tax), (f"Total ({document.currency})", document.total)]
        if kind.payable and document.lifecycle == "approved" and document.balance != document.total:
            totals.append(("Balance due", document.balance))
        story += [
            Spacer(1, 3 * mm),
            Table(
                [[text(k, BOLD), text(amount(v), RIGHT)] for k, v in totals],
                colWidths=[width * 0.22, width * 0.18],
                hAlign="RIGHT",
                style=plain,
            ),
        ]

    for label, value in (
        ("Notes", document.notes),
        ("Terms", document.terms),
        (
            "Payment instructions",
            branding.payment_instructions if branding and kind.payable else "",
        ),
    ):
        if value:
            story += [Spacer(1, 4 * mm), text(label, BOLD), text(value, SMALL)]

    if signature and document.lifecycle == "approved":
        story.append(
            KeepTogether(
                [
                    Spacer(1, 10 * mm),
                    picture(signature, 45 * mm, 18 * mm),
                    text("Authorised signature", SMALL),
                ]
            )
        )

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(MUTED)
        canvas.drawString(18 * mm, 10 * mm, (branding.footer if branding else "")[:120])
        canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
        canvas.restoreState()

    page.build(story, onFirstPage=footer, onLaterPages=footer)
    return out.getvalue()
