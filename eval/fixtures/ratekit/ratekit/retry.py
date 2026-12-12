import random
import time


class RetryError(Exception):
    def __init__(self, attempts, last):
        super().__init__(f"gave up after {attempts} attempts: {last!r}")
        self.attempts = attempts
        self.last = last


def backoff_delays(attempts: int, base: float = 0.1, cap: float = 5.0, jitter: bool = False) -> list:
    """Delays to sleep between attempts (one fewer than the number of attempts)."""
    delays = []
    for i in range(attempts - 1):
        d = min(cap, base * (2 ** i))
        if jitter:
            d = random.uniform(0, d)
        delays.append(d)
    return delays


def retry(fn, attempts: int = 3, retry_on=(Exception,), base: float = 0.1, sleep=time.sleep):
    """Call fn until it succeeds, retrying only exceptions listed in retry_on."""
    if attempts < 1:
        raise ValueError("attempts must be >= 1")
    last = None
    delays = backoff_delays(attempts, base)
    for i in range(attempts):
        try:
            return fn()
        except retry_on as e:
            last = e
            if i < attempts - 1:
                sleep(delays[i])
    raise RetryError(attempts, last)
