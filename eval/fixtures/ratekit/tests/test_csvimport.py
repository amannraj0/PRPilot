import unittest

from ratekit.csvimport import parse_users


class CsvTest(unittest.TestCase):
    def test_valid_rows(self):
        rows, errors = parse_users("name,email,age\nAsha,ASHA@x.in,31\n")
        self.assertEqual(rows, [{"name": "Asha", "email": "asha@x.in", "age": 31}])
        self.assertEqual(errors, [])

    def test_bad_age(self):
        rows, errors = parse_users("name,email,age\nRavi,r@x.in,abc\n")
        self.assertEqual(rows, [])
        self.assertEqual(errors, ["line 2: age is not a number"])

    def test_missing_column(self):
        with self.assertRaises(ValueError):
            parse_users("name,email\nA,a@x\n")


if __name__ == "__main__":
    unittest.main()
