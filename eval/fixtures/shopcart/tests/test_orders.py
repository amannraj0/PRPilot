import unittest

from shopcart.cart import Cart
from shopcart.inventory import Inventory, OutOfStock
from shopcart.orders import OrderStore, checkout
from tests.helpers import sample_catalog


class OrdersTest(unittest.TestCase):
    def test_checkout_creates_order_and_commits_stock(self):
        cart = Cart(sample_catalog())
        cart.add("TEA", 2)
        inv = Inventory({"TEA": 5})
        store = OrderStore()
        oid = checkout(cart, inv, store, "asha")
        self.assertEqual(store.by_customer("asha"), [(oid, 111_100, "placed")])
        self.assertEqual(inv.available("TEA"), 3)

    def test_checkout_releases_on_failure(self):
        cart = Cart(sample_catalog())
        cart.add("TEA", 2)
        cart.add("MUG", 9)
        inv = Inventory({"TEA": 5, "MUG": 1})
        with self.assertRaises(OutOfStock):
            checkout(cart, inv, OrderStore(), "asha")
        self.assertEqual(inv.available("TEA"), 5)


if __name__ == "__main__":
    unittest.main()
