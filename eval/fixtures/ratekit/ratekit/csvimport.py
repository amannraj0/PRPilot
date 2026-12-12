import csv
import io

REQUIRED = {"name", "email", "age"}


def parse_users(text: str):
    """Parse CSV with a name,email,age header. Returns (rows, errors)."""
    rows, errors = [], []
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames or not REQUIRED.issubset(reader.fieldnames):
        missing = sorted(REQUIRED - set(reader.fieldnames or []))
        raise ValueError(f"missing columns: {missing}")
    for n, row in enumerate(reader, start=2):
        name = (row["name"] or "").strip()
        email = (row["email"] or "").strip().lower()
        try:
            age = int(row["age"])
        except (TypeError, ValueError):
            errors.append(f"line {n}: age is not a number")
            continue
        if not name:
            errors.append(f"line {n}: name is empty")
            continue
        if "@" not in email:
            errors.append(f"line {n}: invalid email")
            continue
        if not 0 < age < 150:
            errors.append(f"line {n}: age out of range")
            continue
        rows.append({"name": name, "email": email, "age": age})
    return rows, errors
