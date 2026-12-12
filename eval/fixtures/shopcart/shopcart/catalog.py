from dataclasses import dataclass


@dataclass(frozen=True)
class Product:
    sku: str
    name: str
    price: int  # paise
    category: str
    taxable: bool = True


class Catalog:
    def __init__(self, products=None):
        self._by_sku = {p.sku: p for p in (products or [])}

    def get(self, sku: str):
        return self._by_sku.get(sku)

    def add(self, p: Product) -> None:
        self._by_sku[p.sku] = p

    def search(self, text: str) -> list:
        t = text.lower()
        return [p for p in self._by_sku.values() if t in p.name.lower()]
