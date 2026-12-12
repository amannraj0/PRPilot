import unittest

from ratekit.paginate import decode_cursor, paginate


class PaginateTest(unittest.TestCase):
    def test_walk_all_pages(self):
        items = list(range(45))
        seen, cursor = [], None
        while True:
            page = paginate(items, cursor, limit=20)
            seen.extend(page.items)
            cursor = page.next_cursor
            if cursor is None:
                break
        self.assertEqual(seen, items)

    def test_last_page_has_no_cursor(self):
        page = paginate(list(range(20)), None, limit=20)
        self.assertIsNone(page.next_cursor)

    def test_bad_cursor(self):
        with self.assertRaises(ValueError):
            decode_cursor("not-base64!!")


if __name__ == "__main__":
    unittest.main()
