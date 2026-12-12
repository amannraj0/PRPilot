import sqlite3

from .cart import Cart
from .inventory import Inventory
from .pricing import quote

SCHEMA = """CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    customer TEXT NOT NULL,
    total INTEGER NOT NULL,
    status TEXT NOT NULL
)"""


class OrderStore:
    def __init__(self, path: str = ":memory:"):
        self.db = sqlite3.connect(path)
        self.db.execute(SCHEMA)

    def create(self, customer: str, total: int) -> int:
        cur = self.db.execute("INSERT INTO orders (customer, total, status) VALUES (?, ?, 'placed')", (customer, total))
        self.db.commit()
        return cur.lastrowid

    def by_customer(self, customer: str) -> list:
        return self.db.execute("SELECT id, total, status FROM orders WHERE customer = ? ORDER BY id", (customer,)).fetchall()

    def set_status(self, order_id: int, status: str) -> None:
        self.db.execute("UPDATE orders SET status = ? WHERE id = ?", (status, order_id))
        self.db.commit()


def checkout(cart: Cart, inventory: Inventory, store: OrderStore, customer: str) -> int:
    """Reserve stock for every item, create the order, then commit the stock."""
    reserved = []
    try:
        for item in cart.items.values():
            inventory.reserve(item.sku, item.qty)
            reserved.append(item)
    except Exception:
        for item in reserved:
            inventory.release(item.sku, item.qty)
        raise
    q = quote(cart)
    order_id = store.create(customer, q["total"])
    for item in reserved:
        inventory.commit(item.sku, item.qty)
    return order_id
