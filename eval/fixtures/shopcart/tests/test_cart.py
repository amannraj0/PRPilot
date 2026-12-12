import unittest

from shopcart.cart import Cart, CartError, MAX_QTY_PER_ITEM
from tests.helpers import sample_catalog


class CartTest(unittest.TestCase):
    def setUp(self):
        self.cart = Cart(sample_catalog())

    def test_add_and_subtotal(self):
        self.cart.add("TEA", 2)
        self.cart.add("MUG")
        self.assertEqual(self.cart.subtotal(), 115_000)
        self.assertEqual(self.cart.count(), 3)

    def test_add_merges_quantity(self):
        self.cart.add("TEA", 2)
        self.cart.add("TEA", 3)
        self.assertEqual(self.cart.items["TEA"].qty, 5)

    def test_limit(self):
        self.cart.add("MUG", MAX_QTY_PER_ITEM)
        with self.assertRaises(CartError):
            self.cart.add("MUG", 1)

    def test_unknown_sku(self):
        with self.assertRaises(CartError):
            self.cart.add("NOPE")

    def test_remove_partial_and_all(self):
        self.cart.add("TEA", 3)
        self.cart.remove("TEA", 1)
        self.assertEqual(self.cart.items["TEA"].qty, 2)
        self.cart.remove("TEA")
        self.assertNotIn("TEA", self.cart.items)

    def test_carts_are_independent(self):
        other = Cart(sample_catalog())
        self.cart.add("TEA")
        self.assertEqual(other.count(), 0)


if __name__ == "__main__":
    unittest.main()
