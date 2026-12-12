import unittest

from ratekit.retry import RetryError, backoff_delays, retry


class RetryTest(unittest.TestCase):
    def test_delays(self):
        self.assertEqual(backoff_delays(4, base=1), [1, 2, 4])

    def test_succeeds_after_failures(self):
        calls = []

        def flaky():
            calls.append(1)
            if len(calls) < 3:
                raise ConnectionError("boom")
            return "ok"

        self.assertEqual(retry(flaky, attempts=3, sleep=lambda s: None), "ok")

    def test_gives_up(self):
        def broken():
            raise ConnectionError("down")

        with self.assertRaises(RetryError) as ctx:
            retry(broken, attempts=2, sleep=lambda s: None)
        self.assertEqual(ctx.exception.attempts, 2)


if __name__ == "__main__":
    unittest.main()
