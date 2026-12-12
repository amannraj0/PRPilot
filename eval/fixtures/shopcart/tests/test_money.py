import unittest

from shopcart.money import format_inr, percent_of, split_evenly, to_paise


class MoneyTest(unittest.TestCase):
    def test_to_paise(self):
        self.assertEqual(to_paise("12.345"), 1235)
        self.assertEqual(to_paise(5), 500)

    def test_format(self):
        self.assertEqual(format_inr(123_456), "₹1,234.56")
        self.assertEqual(format_inr(5), "₹0.05")

    def test_format_negative(self):
        self.assertEqual(format_inr(-150), "-₹1.50")

    def test_percent_rounds_half_up(self):
        self.assertEqual(percent_of(1005, 10), 101)

    def test_split_adds_up(self):
        parts = split_evenly(1000, 3)
        self.assertEqual(sum(parts), 1000)
        self.assertEqual(parts, [334, 333, 333])


if __name__ == "__main__":
    unittest.main()
