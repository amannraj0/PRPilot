import unittest

from ratekit.bucket import TokenBucket


class FakeClock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


class BucketTest(unittest.TestCase):
    def test_burst_then_block(self):
        clock = FakeClock()
        b = TokenBucket(rate=1, capacity=3, clock=clock)
        self.assertTrue(all(b.allow() for _ in range(3)))
        self.assertFalse(b.allow())

    def test_refill(self):
        clock = FakeClock()
        b = TokenBucket(rate=2, capacity=2, clock=clock)
        b.allow(2)
        clock.t = 0.5
        self.assertTrue(b.allow())
        self.assertFalse(b.allow())

    def test_capacity_cap(self):
        clock = FakeClock()
        b = TokenBucket(rate=10, capacity=2, clock=clock)
        clock.t = 100
        self.assertTrue(b.allow(2))
        self.assertFalse(b.allow())

    def test_retry_after(self):
        clock = FakeClock()
        b = TokenBucket(rate=2, capacity=1, clock=clock)
        b.allow()
        self.assertAlmostEqual(b.retry_after(), 0.5)


if __name__ == "__main__":
    unittest.main()
