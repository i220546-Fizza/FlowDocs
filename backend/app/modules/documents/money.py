"""All totals are worked out here, on the server, with decimals."""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Protocol

CENT = Decimal("0.01")
HUNDRED = Decimal(100)


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


class Line(Protocol):
    quantity: Decimal
    unit_price: Decimal
    discount_percent: Decimal
    tax_percent: Decimal


@dataclass
class Totals:
    amounts: list[Decimal]
    subtotal: Decimal
    discount: Decimal
    tax: Decimal
    total: Decimal


def calculate(lines: Sequence[Line], discount_percent: Decimal = Decimal(0)) -> Totals:
    """Each line is rounded on its own. The document discount applies before tax."""
    amounts, discounted, taxes = [], [], []
    for line in lines:
        amount = money(line.quantity * line.unit_price * (1 - line.discount_percent / HUNDRED))
        net = money(amount * (1 - discount_percent / HUNDRED))
        amounts.append(amount)
        discounted.append(net)
        taxes.append(money(net * line.tax_percent / HUNDRED))
    subtotal = sum(amounts, Decimal("0.00"))
    net_total = sum(discounted, Decimal("0.00"))
    tax = sum(taxes, Decimal("0.00"))
    return Totals(amounts, subtotal, subtotal - net_total, tax, net_total + tax)
