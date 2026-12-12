import threading


class OutOfStock(Exception):
    pass


class Inventory:
    def __init__(self, stock=None):
        self._stock = dict(stock or {})
        self._reserved = {}
        self._lock = threading.Lock()

    def available(self, sku: str) -> int:
        return self._stock.get(sku, 0) - self._reserved.get(sku, 0)

    def reserve(self, sku: str, qty: int) -> None:
        with self._lock:
            if self.available(sku) < qty:
                raise OutOfStock(sku)
            self._reserved[sku] = self._reserved.get(sku, 0) + qty

    def release(self, sku: str, qty: int) -> None:
        with self._lock:
            held = self._reserved.get(sku, 0)
            self._reserved[sku] = max(0, held - qty)

    def commit(self, sku: str, qty: int) -> None:
        """Turn a reservation into a sale."""
        with self._lock:
            if self._reserved.get(sku, 0) < qty:
                raise ValueError("cannot commit more than reserved")
            self._reserved[sku] -= qty
            self._stock[sku] -= qty
