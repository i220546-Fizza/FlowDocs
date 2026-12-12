"""Finds the fields in a document's text with plain rules. A person always checks them."""

import re
from datetime import date
from decimal import Decimal, InvalidOperation

KINDS = (
    "invoice",
    "quotation",
    "purchase_order",
    "delivery_note",
    "receipt",
    "credit_note",
    "other",
)
# Most specific first: a credit note also mentions the invoice it corrects.
TITLES = (
    ("credit_note", r"credit\s+note|credit\s+memo"),
    ("purchase_order", r"purchase\s+order"),
    ("delivery_note", r"delivery\s+(note|challan)"),
    ("quotation", r"quotation|\bquote\b|estimate"),
    ("receipt", r"\breceipt\b"),
    ("invoice", r"invoice|\bbill\b"),
)
DEPARTMENTS = {"invoice": "Accounts Department", "receipt": "Accounts Department"}
DEPARTMENTS["credit_note"] = "Accounts Department"

MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
DATE = (
    r"(\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|"
    r"\d{1,2}[ -][A-Za-z]{3,9}[ ,-]+\d{4}|[A-Za-z]{3,9} \d{1,2},? \d{4})"
)
NUMBER = r"(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)"


def classify(text: str) -> str:
    head = "\n".join(text.splitlines()[:12]).lower()
    for haystack in (head, text.lower()):
        for kind, pattern in TITLES:
            if re.search(pattern, haystack):
                return kind
    return "other"


def parse_date(value: str) -> str | None:
    value = value.strip().replace(",", " ")
    try:
        if m := re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", value):
            return date(int(m[1]), int(m[2]), int(m[3])).isoformat()
        if m := re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})", value):
            # Day first, as written in Pakistan, unless that is impossible.
            day, month = int(m[1]), int(m[2])
            if month > 12:
                day, month = month, day
            return date(int(m[3]), month, day).isoformat()
        parts = [p for p in re.split(r"[ -]+", value) if p]
        if len(parts) == 3:
            day, name = (parts[0], parts[1]) if parts[0].isdigit() else (parts[1], parts[0])
            return date(int(parts[2]), MONTHS.index(name[:3].lower()) + 1, int(day)).isoformat()
    except ValueError:
        pass
    return None


def parse_amount(value: str) -> str | None:
    try:
        return f"{Decimal(value.replace(',', '')):.2f}"
    except InvalidOperation:
        return None


def first_date(text: str, label: str) -> str | None:
    for match in re.finditer(rf"(?:{label})\s*[:#.]?\s*{DATE}", text, re.IGNORECASE):
        if parsed := parse_date(match[1]):
            return parsed
    return None


def amount_after(text: str, label: str) -> str | None:
    """The last figure on the last line carrying the label."""
    found = None
    for line in text.splitlines():
        if match := re.search(label, line, re.IGNORECASE):
            # Percentages such as "GST 18%" are rates, not amounts.
            figures = re.findall(rf"{NUMBER}(?![\d%]|\.\d)", line[match.end() :])
            if figures:
                found = parse_amount(figures[-1])
    return found


def currency_of(text: str) -> str | None:
    for code, pattern in (
        ("PKR", r"\bPKR\b|\bRs\.?(?=\s|\d)"),
        ("USD", r"\bUSD\b|\$"),
        ("EUR", r"\bEUR\b|€"),
        ("GBP", r"\bGBP\b|£"),
        ("AED", r"\bAED\b"),
        ("SAR", r"\bSAR\b"),
    ):
        if re.search(pattern, text):
            return code
    return None


def extract(text: str) -> dict[str, str | None]:
    number = re.search(
        r"(?:invoice|quotation|quote|order|receipt|bill|note)\s*(?:no\.?|number|#)\s*[:#]?\s*"
        r"([A-Z0-9][A-Z0-9/_-]*\d[A-Z0-9/_-]*)",
        text,
        re.IGNORECASE,
    )
    heading = next(
        (
            line.strip()
            for line in text.splitlines()
            if len(line.strip()) > 2
            and not any(
                re.fullmatch(rf".{{0,12}}(?:{p}).{{0,12}}", line.strip(), re.I) for _, p in TITLES
            )
        ),
        None,
    )
    total = None
    for label in (
        r"grand\s+total|total\s+due|amount\s+due|balance\s+due",
        r"(?<!sub)(?<!sub )total",
    ):
        if total := amount_after(text, label):
            break
    return {
        "vendor_name": heading[:120] if heading else None,
        "number": number[1][:60] if number else None,
        "issue_date": first_date(text, r"(?<!due )(?:invoice |issue |bill )?date(?: of issue)?"),
        "due_date": first_date(text, r"due date|due on|payment due|due by|valid until"),
        "currency": currency_of(text),
        "total": total,
        "tax": amount_after(text, r"\b(?:sales tax|gst|vat|tax)\b(?!\s*(?:no|number|reg|id|ntn))"),
    }


def missing(kind: str, data: dict, vendor_id) -> list[str]:
    wanted = ["number", "issue_date", "total"] if kind != "other" else []
    if kind == "invoice":
        wanted += ["due_date", "currency"]
    result = [field for field in wanted if not data.get(field)]
    return result if vendor_id else ["vendor", *result]
