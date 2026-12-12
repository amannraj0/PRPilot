import base64
import json
from dataclasses import dataclass


@dataclass
class Page:
    items: list
    next_cursor: str | None
    total: int


def encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(json.dumps({"o": offset}).encode()).decode()


def decode_cursor(cursor) -> int:
    if not cursor:
        return 0
    try:
        data = json.loads(base64.urlsafe_b64decode(cursor.encode()))
        offset = int(data["o"])
    except (ValueError, KeyError, TypeError) as e:
        raise ValueError("invalid cursor") from e
    if offset < 0:
        raise ValueError("invalid cursor")
    return offset


def paginate(items: list, cursor=None, limit: int = 20) -> Page:
    if not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100")
    start = decode_cursor(cursor)
    chunk = items[start:start + limit]
    end = start + len(chunk)
    nxt = encode_cursor(end) if end < len(items) else None
    return Page(chunk, nxt, len(items))
