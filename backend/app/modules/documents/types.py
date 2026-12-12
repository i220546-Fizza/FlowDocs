"""The eight document types and how each one behaves."""

from dataclasses import dataclass
from typing import Literal

DocType = Literal[
    "invoice",
    "quotation",
    "purchase_order",
    "sales_order",
    "delivery_note",
    "receipt",
    "payment_reminder",
    "credit_note",
]


@dataclass(frozen=True)
class Kind:
    title: str
    prefix: str
    party: str = "customer"
    priced: bool = True
    payable: bool = False
    needs_invoice: bool = False
    converts_to: tuple[str, ...] = ()


KINDS: dict[str, Kind] = {
    "invoice": Kind(
        "Invoice",
        "INV",
        payable=True,
        converts_to=("delivery_note", "receipt", "credit_note", "payment_reminder"),
    ),
    "quotation": Kind("Quotation", "QUO", converts_to=("sales_order", "invoice")),
    "purchase_order": Kind("Purchase Order", "PO", party="vendor"),
    "sales_order": Kind("Sales Order", "SO", converts_to=("invoice", "delivery_note")),
    "delivery_note": Kind("Delivery Note", "DN", priced=False),
    "receipt": Kind("Receipt", "RCT"),
    "payment_reminder": Kind("Payment Reminder", "REM", needs_invoice=True),
    "credit_note": Kind("Credit Note", "CN", needs_invoice=True),
}
