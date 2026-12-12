import unittest

from shopcart.cart import Cart
from shopcart.pricing import bulk_discount, quote, shipping, tax
from tests.helpers import sample_catalog


class PricingTest(unittest.TestCase):
    def test_no_discount_below_tiers(self):
        self.assertEqual(bulk_discount(199_999), 0)

    def test_bulk_discount_at_threshold(self):
        self.assertEqual(bulk_discount(200_000), 10_000)
        self.assertEqual(bulk_discount(500_000), 50_000)

    def test_shipping(self):
        self.assertEqual(shipping(0), 0)
        self.assertEqual(shipping(50_000), 4_900)
        self.assertEqual(shipping(99_900), 0)

    def test_tax_mixed_cart(self):
        cart = Cart(sample_catalog())
        cart.add("KETTLE", 1)   # 150_000 taxable
        cart.add("BOOK", 5)     # 50_000 not taxable
        # subtotal 200_000 -> 5% = 10_000 discount, 7_500 of it on taxable items
        self.assertEqual(tax(cart, 10_000), 25_650)

    def test_quote_totals(self):
        cart = Cart(sample_catalog())
        cart.add("TEA", 2)
        q = quote(cart)
        self.assertEqual(q["subtotal"], 90_000)
        self.assertEqual(q["discount"], 0)
        self.assertEqual(q["tax"], 16_200)
        self.assertEqual(q["shipping"], 4_900)
        self.assertEqual(q["total"], 111_100)


if __name__ == "__main__":
    unittest.main()
