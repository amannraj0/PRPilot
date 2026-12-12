import unittest
from datetime import date

from shopcart.coupons import Coupon, CouponBook, CouponError


class CouponTest(unittest.TestCase):
    def setUp(self):
        self.book = CouponBook()
        self.book.add(Coupon("DIWALI10", 10, date(2026, 11, 15), min_subtotal=50_000, max_uses=2))

    def test_redeem(self):
        self.assertEqual(self.book.redeem("diwali10", 100_000, date(2026, 11, 1)), 10_000)

    def test_expired(self):
        with self.assertRaises(CouponError):
            self.book.redeem("DIWALI10", 100_000, date(2026, 12, 1))

    def test_min_subtotal(self):
        with self.assertRaises(CouponError):
            self.book.redeem("DIWALI10", 10_000, date(2026, 11, 1))

    def test_max_uses(self):
        self.book.redeem("DIWALI10", 100_000, date(2026, 11, 1))
        self.book.redeem("DIWALI10", 100_000, date(2026, 11, 1))
        with self.assertRaises(CouponError):
            self.book.redeem("DIWALI10", 100_000, date(2026, 11, 1))


if __name__ == "__main__":
    unittest.main()
