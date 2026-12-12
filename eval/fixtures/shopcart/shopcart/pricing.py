from decimal import Decimal

from .cart import Cart
from .money import percent_of

GST_RATE = Decimal("18")
# (minimum subtotal in paise, percent off), highest tier first
BULK_TIERS = [(500_000, 10), (200_000, 5)]
FREE_SHIPPING_FROM = 99_900
SHIPPING_FEE = 4_900


def bulk_discount(subtotal: int) -> int:
    for threshold, pct in BULK_TIERS:
        if subtotal >= threshold:
            return percent_of(subtotal, pct)
    return 0


def shipping(subtotal_after_discount: int) -> int:
    if subtotal_after_discount == 0:
        return 0
    return 0 if subtotal_after_discount >= FREE_SHIPPING_FROM else SHIPPING_FEE


def tax(cart: Cart, discount: int) -> int:
    subtotal = cart.subtotal()
    if subtotal == 0:
        return 0
    taxable = sum(i.total for i in cart.items.values() if cart.catalog.get(i.sku).taxable)
    # The discount is spread proportionally over taxable and non-taxable items.
    taxable_after = taxable - discount * taxable // subtotal
    return percent_of(taxable_after, GST_RATE)


def quote(cart: Cart) -> dict:
    subtotal = cart.subtotal()
    discount = bulk_discount(subtotal)
    after = subtotal - discount
    t = tax(cart, discount)
    ship = shipping(after)
    return {"subtotal": subtotal, "discount": discount, "tax": t, "shipping": ship, "total": after + t + ship}
