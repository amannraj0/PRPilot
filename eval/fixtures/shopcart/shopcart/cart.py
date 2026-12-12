from dataclasses import dataclass

from .catalog import Catalog

MAX_QTY_PER_ITEM = 10


@dataclass
class LineItem:
    sku: str
    unit_price: int
    qty: int

    @property
    def total(self) -> int:
        return self.unit_price * self.qty


class CartError(Exception):
    pass


class Cart:
    def __init__(self, catalog: Catalog):
        self.catalog = catalog
        self.items = {}

    def add(self, sku: str, qty: int = 1) -> LineItem:
        if qty <= 0:
            raise CartError("quantity must be positive")
        product = self.catalog.get(sku)
        if product is None:
            raise CartError(f"unknown sku {sku}")
        current = self.items.get(sku)
        new_qty = qty + (current.qty if current else 0)
        if new_qty > MAX_QTY_PER_ITEM:
            raise CartError(f"at most {MAX_QTY_PER_ITEM} per item")
        item = LineItem(sku, product.price, new_qty)
        self.items[sku] = item
        return item

    def remove(self, sku: str, qty=None) -> None:
        item = self.items.get(sku)
        if item is None:
            raise CartError(f"{sku} not in cart")
        if qty is None or qty >= item.qty:
            del self.items[sku]
        else:
            item.qty -= qty

    def subtotal(self) -> int:
        return sum(i.total for i in self.items.values())

    def count(self) -> int:
        return sum(i.qty for i in self.items.values())
