"""Money helpers. All amounts are integer paise (1 rupee = 100 paise)."""
from decimal import Decimal, ROUND_HALF_UP


def to_paise(rupees) -> int:
    d = Decimal(str(rupees))
    return int((d * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def format_inr(paise: int) -> str:
    sign = "-" if paise < 0 else ""
    paise = abs(paise)
    return f"{sign}₹{paise // 100:,}.{paise % 100:02d}"


def percent_of(paise: int, percent) -> int:
    d = Decimal(paise) * Decimal(str(percent)) / Decimal(100)
    return int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def split_evenly(paise: int, parts: int) -> list[int]:
    """Split an amount into `parts` shares that add up exactly."""
    if parts <= 0:
        raise ValueError("parts must be positive")
    base, rem = divmod(paise, parts)
    return [base + 1 if i < rem else base for i in range(parts)]
