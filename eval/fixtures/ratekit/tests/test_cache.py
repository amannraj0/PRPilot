import unittest

from ratekit.cache import TTLCache


class Clock:
    t = 0.0

    def __call__(self):
        return self.t


class CacheTest(unittest.TestCase):
    def test_get_set(self):
        c = TTLCache(maxsize=2, ttl=10, clock=Clock())
        c.set("a", 1)
        self.assertEqual(c.get("a"), 1)
        self.assertEqual(c.get("b", "x"), "x")
        self.assertEqual((c.hits, c.misses), (1, 1))

    def test_expires_exactly_at_ttl(self):
        clock = Clock()
        c = TTLCache(ttl=5, clock=clock)
        c.set("a", 1)
        clock.t = 5
        self.assertIsNone(c.get("a"))

    def test_lru_eviction_order(self):
        c = TTLCache(maxsize=2, ttl=100, clock=Clock())
        c.set("a", 1)
        c.set("b", 2)
        c.get("a")
        c.set("c", 3)
        self.assertEqual(c.get("a"), 1)
        self.assertIsNone(c.get("b"))
        self.assertEqual(len(c), 2)


if __name__ == "__main__":
    unittest.main()
