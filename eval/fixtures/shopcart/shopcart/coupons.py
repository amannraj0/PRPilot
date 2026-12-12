from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class Coupon:
    code: str
    percent: int
    expires: date
    min_subtotal: int = 0
    max_uses: int | None = None


class CouponError(Exception):
    pass


class CouponBook:
    def __init__(self):
        self._coupons = {}
        self._uses = {}

    def add(self, c: Coupon) -> None:
        self._coupons[c.code.upper()] = c

    def validate(self, code: str, subtotal: int, today: date) -> Coupon:
        c = self._coupons.get(code.strip().upper())
        if c is None:
            raise CouponError("unknown coupon")
        if today > c.expires:
            raise CouponError("coupon expired")
        if subtotal < c.min_subtotal:
            raise CouponError("subtotal too low for this coupon")
        if c.max_uses is not None and self._uses.get(c.code.upper(), 0) >= c.max_uses:
            raise CouponError("coupon fully used")
        return c

    def redeem(self, code: str, subtotal: int, today: date) -> int:
        """Validate, record one use, and return the discount in paise."""
        c = self.validate(code, subtotal, today)
        key = c.code.upper()
        self._uses[key] = self._uses.get(key, 0) + 1
        return subtotal * c.percent // 100
