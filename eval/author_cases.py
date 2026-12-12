"""
Authoring script for the PR Pilot benchmark.

Each case is a realistic pull request against one of the fixture repos:
a feature or refactor, with one planted bug (or none, for "clean" cases).
This script applies the edits to a copy of the fixture, produces a real
unified diff with git, checks the bug marker, and writes:

    eval/cases/<id>/case.json   metadata + ground truth
    eval/cases/<id>/pr.diff     the pull request as a patch

Run:  python3 eval/author_cases.py
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FIX = ROOT / "fixtures"
OUT = ROOT / "cases"

CASES = []


def case(id, repo, title, body, edits, bug=None):
    CASES.append(dict(id=id, repo=repo, title=title, body=body, edits=edits, bug=bug))


def bug(file, marker, category, severity, explain):
    return dict(file=file, marker=marker, category=category, severity=severity, explain=explain)


# ---------------------------------------------------------------- shopcart
case("sc-01", "shopcart", "Add a 15% bulk tier for orders above ₹10,000",
     "Marketing wants a new top tier. Also tidied the tier loop.",
     [("shopcart/pricing.py", "BULK_TIERS = [(500_000, 10), (200_000, 5)]", "BULK_TIERS = [(1_000_000, 15), (500_000, 10), (200_000, 5)]"),
      ("shopcart/pricing.py", "        if subtotal >= threshold:\n", "        if subtotal > threshold:\n")],
     bug("shopcart/pricing.py", "if subtotal > threshold:", "bug", "high", "Orders exactly at a tier threshold (e.g. ₹2,000.00) no longer get the discount."))

case("sc-02", "shopcart", "Add Cart.set_qty for the quantity stepper",
     "The new cart page has a +/- stepper, so we need to set an absolute quantity.",
     [("shopcart/cart.py", "    def subtotal(self) -> int:\n",
       "    def set_qty(self, sku: str, qty: int) -> None:\n"
       "        \"\"\"Set the absolute quantity of an item already in the cart.\"\"\"\n"
       "        item = self.items.get(sku)\n"
       "        if item is None:\n"
       "            raise CartError(f\"{sku} not in cart\")\n"
       "        if qty == 0:\n"
       "            del self.items[sku]\n"
       "            return\n"
       "        item.qty = qty\n\n"
       "    def subtotal(self) -> int:\n")],
     bug("shopcart/cart.py", "        item.qty = qty", "bug", "medium", "set_qty skips the MAX_QTY_PER_ITEM limit and accepts negative quantities (negative subtotal)."))

case("sc-03", "shopcart", "Simplify format_inr",
     "Removes the separate sign handling, the f-string already handles it.",
     [("shopcart/money.py", "    sign = \"-\" if paise < 0 else \"\"\n    paise = abs(paise)\n    return f\"{sign}₹{paise // 100:,}.{paise % 100:02d}\"\n",
       "    return f\"₹{paise // 100:,}.{paise % 100:02d}\"\n")],
     bug("shopcart/money.py", "return f\"₹{paise // 100:,}", "bug", "high", "Negative amounts (refunds) format wrongly: floor division and modulo of negatives give ₹-2.50 for -150."))

case("sc-04", "shopcart", "Add split_bill so friends can share an order",
     "Splits the quote total between n people.",
     [("shopcart/pricing.py", "def quote(cart: Cart) -> dict:\n",
       "def split_bill(cart: Cart, people: int) -> list:\n"
       "    \"\"\"Each person's share of the order total, in paise.\"\"\"\n"
       "    if people < 1:\n"
       "        raise ValueError(\"need at least one person\")\n"
       "    total = quote(cart)[\"total\"]\n"
       "    return [total // people] * people\n\n\n"
       "def quote(cart: Cart) -> dict:\n")],
     bug("shopcart/pricing.py", "return [total // people] * people", "bug", "medium", "Shares do not add up to the total: the remainder of the division is dropped (use money.split_evenly)."))

case("sc-05", "shopcart", "Simplify tax calculation",
     "The proportional discount maths was hard to read.",
     [("shopcart/pricing.py", "    # The discount is spread proportionally over taxable and non-taxable items.\n    taxable_after = taxable - discount * taxable // subtotal\n",
       "    taxable_after = max(0, taxable - discount)\n")],
     bug("shopcart/pricing.py", "taxable_after = max(0, taxable - discount)", "bug", "high", "The whole discount is now taken off the taxable part, so carts with non-taxable items are under-taxed."))

case("sc-06", "shopcart", "Trim and normalise coupon codes on add",
     "Support codes pasted with spaces; clarify the expiry check.",
     [("shopcart/coupons.py", "        self._coupons[c.code.upper()] = c\n", "        self._coupons[c.code.strip().upper()] = c\n"),
      ("shopcart/coupons.py", "        if today > c.expires:\n", "        if today >= c.expires:  # expired on or after the expiry date\n")],
     bug("shopcart/coupons.py", "if today >= c.expires:", "bug", "medium", "Coupons are now rejected on their last valid day (expires is inclusive)."))

case("sc-07", "shopcart", "Normalise the coupon key once in redeem",
     "validate() and redeem() computed the usage key in slightly different ways; compute it up front.",
     [("shopcart/coupons.py",
       "        c = self.validate(code, subtotal, today)\n        key = c.code.upper()\n        self._uses[key] = self._uses.get(key, 0) + 1\n",
       "        key = code.strip().upper()\n        self._uses[key] = self._uses.get(key, 0) + 1\n        c = self.validate(code, subtotal, today)\n")],
     bug("shopcart/coupons.py", "        self._uses[key] = self._uses.get(key, 0) + 1\n        c = self.validate", "bug", "high", "Uses are counted before validation, so failed attempts (too-low subtotal) burn the coupon's max_uses."))

case("sc-08", "shopcart", "Add Inventory.restock for the warehouse sync job",
     "The nightly sync calls restock() from several worker threads.",
     [("shopcart/inventory.py", "    def commit(self, sku: str, qty: int) -> None:\n",
       "    def restock(self, sku: str, qty: int) -> None:\n"
       "        if qty <= 0:\n"
       "            raise ValueError(\"qty must be positive\")\n"
       "        self._stock[sku] = self._stock.get(sku, 0) + qty\n\n"
       "    def commit(self, sku: str, qty: int) -> None:\n")],
     bug("shopcart/inventory.py", "self._stock[sku] = self._stock.get(sku, 0) + qty", "concurrency", "medium", "restock updates stock without holding self._lock, racing with reserve/commit from other threads."))

case("sc-09", "shopcart", "Add OrderStore.by_status for the admin dashboard",
     "Admins filter orders by status.",
     [("shopcart/orders.py", "    def set_status(self, order_id: int, status: str) -> None:\n",
       "    def by_status(self, status: str) -> list:\n"
       "        return self.db.execute(f\"SELECT id, customer, total FROM orders WHERE status = '{status}' ORDER BY id\").fetchall()\n\n"
       "    def set_status(self, order_id: int, status: str) -> None:\n")],
     bug("shopcart/orders.py", "WHERE status = '{status}'", "security", "critical", "SQL injection: status is interpolated into the query instead of passed as a parameter."))

case("sc-10", "shopcart", "Allow creating a cart with initial items",
     "Used by the 'buy again' button.",
     [("shopcart/cart.py", "    def __init__(self, catalog: Catalog):\n        self.catalog = catalog\n        self.items = {}\n",
       "    def __init__(self, catalog: Catalog, items: dict = {}):\n        self.catalog = catalog\n        self.items = items\n")],
     bug("shopcart/cart.py", "items: dict = {}", "bug", "high", "Mutable default: every Cart created without items shares one dict, so carts leak items into each other."))

case("sc-c1", "shopcart", "Add Catalog.by_category", "Category pages need products grouped.",
     [("shopcart/catalog.py", "    def search(self, text: str) -> list:\n",
       "    def by_category(self, category: str) -> list:\n"
       "        \"\"\"Products in a category, cheapest first.\"\"\"\n"
       "        return sorted((p for p in self._by_sku.values() if p.category == category), key=lambda p: (p.price, p.sku))\n\n"
       "    def search(self, text: str) -> list:\n"),
      ("tests/test_cart.py", "    def test_carts_are_independent(self):\n",
       "    def test_by_category(self):\n"
       "        names = [p.sku for p in self.cart.catalog.by_category(\"kitchen\")]\n"
       "        self.assertEqual(names, [\"MUG\", \"KETTLE\"])\n\n"
       "    def test_carts_are_independent(self):\n")])

case("sc-c2", "shopcart", "Document pricing constants", "Docs only, plus a named constant for the GST label.",
     [("shopcart/pricing.py", "GST_RATE = Decimal(\"18\")\n", "# Goods and Services Tax, in percent.\nGST_RATE = Decimal(\"18\")\nGST_LABEL = \"GST 18%\"\n"),
      ("shopcart/pricing.py", "def shipping(subtotal_after_discount: int) -> int:\n", "def shipping(subtotal_after_discount: int) -> int:\n    \"\"\"Flat shipping fee, waived from FREE_SHIPPING_FROM upwards and for empty carts.\"\"\"\n")])

# ---------------------------------------------------------------- ratekit
case("rk-01", "ratekit", "Add TokenBucket.peek and simplify refill",
     "peek() lets the API return X-RateLimit-Remaining without consuming.",
     [("ratekit/bucket.py", "        self.tokens = min(self.capacity, self.tokens + elapsed * self.rate)\n", "        self.tokens += elapsed * self.rate\n"),
      ("ratekit/bucket.py", "    def allow(self, cost: int = 1) -> bool:\n",
       "    def peek(self) -> int:\n        \"\"\"Whole tokens currently available.\"\"\"\n        self._refill()\n        return int(self.tokens)\n\n    def allow(self, cost: int = 1) -> bool:\n")],
     bug("ratekit/bucket.py", "self.tokens += elapsed * self.rate", "bug", "high", "Refill no longer caps at capacity: after idling, a client can burst far beyond the limit."))

case("rk-02", "ratekit", "Add retry_after_ms for the Retry-After header",
     "Gateways want milliseconds.",
     [("ratekit/bucket.py", "        return max(0.0, missing / self.rate)\n",
       "        return max(0.0, missing / self.rate)\n\n"
       "    def retry_after_ms(self, cost: int = 1) -> int:\n"
       "        self._refill()\n"
       "        return int((cost - self.tokens) / self.rate * 1000)\n")],
     bug("ratekit/bucket.py", "return int((cost - self.tokens) / self.rate * 1000)", "bug", "medium", "Returns a negative wait when tokens are available (no clamp to 0), producing an invalid Retry-After."))

case("rk-03", "ratekit", "Make cache expiry check clearer", "Readability only.",
     [("ratekit/cache.py", "        if self.clock() >= expires:\n", "        if self.clock() > expires:\n")],
     bug("ratekit/cache.py", "if self.clock() > expires:", "bug", "medium", "Entries are served one tick past their TTL; an entry read exactly at expiry is still returned."))

case("rk-04", "ratekit", "Add TTLCache.delete and stats()",
     "Ops dashboard shows hit rate.",
     [("ratekit/cache.py", "        while len(self._data) > self.maxsize:\n            self._data.popitem(last=False)\n",
       "        if len(self._data) > self.maxsize:\n            self._data.popitem()\n\n"
       "    def delete(self, key) -> bool:\n        return self._data.pop(key, None) is not None\n\n"
       "    def stats(self) -> dict:\n        total = self.hits + self.misses\n        return {\"hits\": self.hits, \"misses\": self.misses, \"hit_rate\": self.hits / total if total else 0.0}\n")],
     bug("ratekit/cache.py", "            self._data.popitem()", "bug", "high", "popitem() with no argument removes the NEWEST entry, so the cache evicts what was just inserted instead of the least recently used."))

case("rk-05", "ratekit", "Add on_retry callback for logging",
     "So callers can log each failed attempt.",
     [("ratekit/retry.py", "def retry(fn, attempts: int = 3, retry_on=(Exception,), base: float = 0.1, sleep=time.sleep):\n",
       "def retry(fn, attempts: int = 3, retry_on=(Exception,), base: float = 0.1, sleep=time.sleep, on_retry=None):\n"),
      ("ratekit/retry.py", "        except retry_on as e:\n            last = e\n",
       "        except Exception as e:\n            last = e\n            if on_retry:\n                on_retry(i + 1, e)\n")],
     bug("ratekit/retry.py", "        except Exception as e:", "error-handling", "high", "Catches every exception instead of retry_on, so non-retryable errors (e.g. ValueError) are retried and wrapped."))

case("rk-06", "ratekit", "Simplify the retry loop", "Remove the special case for the last attempt.",
     [("ratekit/retry.py", "            last = e\n            if i < attempts - 1:\n                sleep(delays[i])\n", "            last = e\n            sleep(delays[i])\n")],
     bug("ratekit/retry.py", "            sleep(delays[i])", "bug", "high", "delays has attempts-1 entries; on the final attempt delays[i] raises IndexError instead of RetryError."))

case("rk-07", "ratekit", "Add has_more to Page", "Clients asked for an explicit flag.",
     [("ratekit/paginate.py", "    next_cursor: str | None\n    total: int\n", "    next_cursor: str | None\n    total: int\n    has_more: bool = False\n"),
      ("ratekit/paginate.py", "    nxt = encode_cursor(end) if end < len(items) else None\n    return Page(chunk, nxt, len(items))\n",
       "    has_more = end <= len(items)\n    nxt = encode_cursor(end) if has_more else None\n    return Page(chunk, nxt, len(items), has_more)\n")],
     bug("ratekit/paginate.py", "has_more = end <= len(items)", "bug", "high", "Off by one: the last page still reports has_more and returns a cursor to an empty page."))

case("rk-08", "ratekit", "Accept legacy numeric cursors",
     "Old mobile clients send ?cursor=40.",
     [("ratekit/paginate.py", "    if not cursor:\n        return 0\n    try:\n",
       "    if not cursor:\n        return 0\n    if cursor.lstrip(\"-\").isdigit():\n        return int(cursor)\n    try:\n")],
     bug("ratekit/paginate.py", "return int(cursor)", "bug", "medium", "Legacy path skips the negative-offset check, so cursor=-5 returns items from the end of the list."))

case("rk-09", "ratekit", "Faster path check in FileStore", "Avoid building the parents list for every write.",
     [("ratekit/storage.py", "        if self.root not in p.parents:\n", "        if not str(p).startswith(str(self.root)):\n")],
     bug("ratekit/storage.py", "if not str(p).startswith(str(self.root)):", "security", "high", "Prefix check allows sibling directories: root /data/up accepts ../up-evil/x, escaping the store."))

case("rk-10", "ratekit", "Collect all validation errors for a row",
     "Users want to see every problem with a line at once.",
     [("ratekit/csvimport.py",
       "        try:\n            age = int(row[\"age\"])\n        except (TypeError, ValueError):\n            errors.append(f\"line {n}: age is not a number\")\n            continue\n",
       "        try:\n            age = int(row[\"age\"])\n        except (TypeError, ValueError):\n            errors.append(f\"line {n}: age is not a number\")\n")],
     bug("ratekit/csvimport.py", "            errors.append(f\"line {n}: age is not a number\")", "bug", "high", "Without continue, `age` is unbound (or stale from the previous row) after a parse error: NameError or a wrong row is imported."))

case("rk-c1", "ratekit", "Add jitter option to retry", "Spread retries from many clients.",
     [("ratekit/retry.py", "def retry(fn, attempts: int = 3, retry_on=(Exception,), base: float = 0.1, sleep=time.sleep):\n",
       "def retry(fn, attempts: int = 3, retry_on=(Exception,), base: float = 0.1, sleep=time.sleep, jitter: bool = False):\n"),
      ("ratekit/retry.py", "    delays = backoff_delays(attempts, base)\n", "    delays = backoff_delays(attempts, base, jitter=jitter)\n")])

case("rk-c2", "ratekit", "Add FileStore.exists", "Needed by the upload dedupe check.",
     [("ratekit/storage.py", "    def list(self, prefix: str = \"\") -> list:\n",
       "    def exists(self, name: str) -> bool:\n        return self._path(name).is_file()\n\n    def list(self, prefix: str = \"\") -> list:\n"),
      ("tests/test_storage.py", "    def test_rejects_parent_dir(self):\n",
       "    def test_exists(self):\n        with tempfile.TemporaryDirectory() as d:\n            s = FileStore(d)\n            self.assertFalse(s.exists(\"x\"))\n            s.write(\"x\", b\"1\")\n            self.assertTrue(s.exists(\"x\"))\n\n    def test_rejects_parent_dir(self):\n")])

# ---------------------------------------------------------------- taskboard (TypeScript)
case("tb-01", "taskboard", "Readability: early-continue in addBusinessDays", "No behaviour change intended.",
     [("src/dates.ts", "    if (wd !== 0 && wd !== 6) added++;\n", "    const weekend = wd === 0 || wd === 6;\n    if (!weekend || wd !== 6) added++;\n")],
     bug("src/dates.ts", "if (!weekend || wd !== 6) added++;", "bug", "high", "Sundays are now counted as business days (`!weekend || wd !== 6` is true for wd=0)."))

case("tb-02", "taskboard", "Sort tasks by due date first", "PMs want the board ordered by deadline.",
     [("src/tasks.ts", "      .sort((a, b) => a.priority - b.priority || a.id - b.id)\n",
       "      .sort((a, b) => (a.due! < b.due! ? -1 : 1) || a.priority - b.priority)\n")],
     bug("src/tasks.ts", "(a.due! < b.due! ? -1 : 1)", "bug", "medium", "Comparator never returns 0 and mishandles tasks without a due date (undefined compares false), so order is inconsistent and the priority tiebreak never runs."))

case("tb-03", "taskboard", "Avoid copying in TaskStore.get", "Profiling showed copies in a hot path.",
     [("src/tasks.ts", "    const t = this.tasks.get(id);\n    return t ? copy(t) : undefined;\n", "    return this.tasks.get(id);\n")],
     bug("src/tasks.ts", "    return this.tasks.get(id);", "bug", "high", "Returns the internal object, so callers can mutate store state (status, tags) without validation."))

case("tb-04", "taskboard", "Simplify canEdit", "Fewer branches.",
     [("src/permissions.ts", "  if (user.role === \"viewer\") return false;\n  return !task.assignee || task.assignee === user.id;\n",
       "  return user.role !== \"viewer\" || task.assignee === user.id;\n")],
     bug("src/permissions.ts", "return user.role !== \"viewer\" || task.assignee === user.id;", "security", "high", "Members can now edit tasks assigned to other people (authorization bypass)."))

case("tb-05", "taskboard", "Allow priority 0 for 'someday' tasks", "Product asked for a lowest-urgency bucket.",
     [("src/tasks.ts", "    const priority = input.priority ?? 3;\n    if (!Number.isInteger(priority) || priority < 1 || priority > 5) throw new Error(\"priority must be 1-5\");\n",
       "    const priority = input.priority || 3;\n    if (!Number.isInteger(priority) || priority < 0 || priority > 5) throw new Error(\"priority must be 0-5\");\n")],
     bug("src/tasks.ts", "const priority = input.priority || 3;", "bug", "high", "`||` treats 0 as missing, so the new priority 0 is silently stored as 3."))

case("tb-06", "taskboard", "Send notifications in parallel", "Sequential sends were slow for big boards.",
     [("src/notify.ts", "  let sent = 0;\n  for (const t of tasks) {\n    if (!t.assignee) continue;\n    await sender.send(t.assignee, `Task #${t.id} \"${t.title}\" is ${t.status}`);\n    sent++;\n  }\n  return sent;\n",
       "  let sent = 0;\n  tasks.forEach(async (t) => {\n    if (!t.assignee) return;\n    await sender.send(t.assignee, `Task #${t.id} \"${t.title}\" is ${t.status}`);\n    sent++;\n  });\n  return sent;\n")],
     bug("src/notify.ts", "tasks.forEach(async (t) => {", "concurrency", "high", "forEach does not await the async callbacks: the function returns 0 before any message is sent and errors become unhandled rejections."))

case("tb-07", "taskboard", "Make withTimeout cancellable", "Pass an AbortSignal through.",
     [("src/notify.ts", "export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {\n  let timer: ReturnType<typeof setTimeout> | undefined;\n  const timeout = new Promise<never>((_, reject) => {\n    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);\n  });\n  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));\n}\n",
       "export function withTimeout<T>(p: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {\n  const timeout = new Promise<never>((_, reject) => {\n    setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);\n    signal?.addEventListener(\"abort\", () => reject(new Error(\"aborted\")));\n  });\n  return Promise.race([p, timeout]);\n}\n")],
     bug("src/notify.ts", "    setTimeout(() => reject(new Error(`timed out", "performance", "medium", "The timer is never cleared: every call keeps a pending timer (and the process alive) for the full timeout even after p resolves."))

case("tb-08", "taskboard", "Add token refresh endpoint helper", "Mobile clients refresh tokens before expiry.",
     [("src/token.ts", "export function verify(",
       "/** Issue a new token with a fresh expiry for the same subject. */\n"
       "export function refresh(token: string, secret: string, ttlSec = 3600, nowSec = Math.floor(Date.now() / 1000)): string {\n"
       "  const claims: Claims = JSON.parse(Buffer.from(token.split(\".\")[0], \"base64url\").toString(\"utf8\"));\n"
       "  return sign({ sub: claims.sub, exp: nowSec + ttlSec }, secret);\n"
       "}\n\n"
       "export function verify(")],
     bug("src/token.ts", "const claims: Claims = JSON.parse(Buffer.from(token.split", "security", "critical", "refresh() decodes the payload without verifying the signature or expiry, so anyone can mint a valid token for any user."))

case("tb-09", "taskboard", "Add median cycle time to stats", "Shows on the team dashboard.",
     [("src/stats.ts", "export function byAssignee(",
       "/** Median of the values (e.g. cycle times in hours). */\n"
       "export function median(values: number[]): number | undefined {\n"
       "  if (values.length === 0) return undefined;\n"
       "  const s = values.sort();\n"
       "  const mid = Math.floor(s.length / 2);\n"
       "  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;\n"
       "}\n\n"
       "export function byAssignee(")],
     bug("src/stats.ts", "const s = values.sort();", "bug", "high", "Array.sort() without a comparator sorts numbers as strings ([10, 9, 2] -> [10, 2, 9]) and mutates the caller's array."))

case("tb-10", "taskboard", "Preserve tag case for display", "Users want to see tags as they typed them.",
     [("src/tasks.ts", "      tags: (input.tags ?? []).map((t) => t.toLowerCase()),\n", "      tags: [...(input.tags ?? [])],\n")],
     bug("src/tasks.ts", "      tags: [...(input.tags ?? [])],", "bug", "medium", "list() still filters with filter.tag.toLowerCase(), so tasks tagged 'Bug' no longer match any tag filter."))

case("tb-c1", "taskboard", "Add TaskStore.count", "Badge counts in the sidebar.",
     [("src/tasks.ts", "  remove(id: number): boolean {\n",
       "  count(status?: Status): number {\n    let n = 0;\n    for (const t of this.tasks.values()) if (!status || t.status === status) n++;\n    return n;\n  }\n\n  remove(id: number): boolean {\n")])

case("tb-c2", "taskboard", "Add byPriority to stats", "Chart of open work by priority.",
     [("src/stats.ts", "export function byAssignee(",
       "export function byPriority(tasks: Task[]): Record<number, number> {\n  const out: Record<number, number> = {};\n  for (const t of tasks) out[t.priority] = (out[t.priority] ?? 0) + 1;\n  return out;\n}\n\nexport function byAssignee(")])


def run(cmd, cwd):
    return subprocess.run(cmd, cwd=cwd, check=True, capture_output=True, text=True).stdout


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    index = []
    for c in CASES:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / c["repo"]
            shutil.copytree(FIX / c["repo"], repo)
            run(["git", "init", "-q"], repo)
            run(["git", "add", "-A"], repo)
            run(["git", "-c", "user.email=e@x", "-c", "user.name=e", "commit", "-qm", "base"], repo)
            for f, find, repl in c["edits"]:
                p = repo / f
                text = p.read_text()
                n = text.count(find)
                if n != 1:
                    sys.exit(f"{c['id']}: find text occurs {n} times in {f}: {find[:60]!r}")
                p.write_text(text.replace(find, repl))
            diff = run(["git", "diff", "--no-color", "-U3"], repo)
            truth = None
            if c["bug"]:
                b = c["bug"]
                lines = (repo / b["file"]).read_text().split("\n")
                marker = b["marker"]
                first = marker.split("\n")[0]
                hits = [i + 1 for i, l in enumerate(lines) if first in l]
                if "\n" in marker:
                    hits = [h for h in hits if "\n".join(lines[h - 1:h - 1 + marker.count("\n") + 1]).find(marker.split("\n")[-1]) >= 0]
                if len(hits) != 1:
                    sys.exit(f"{c['id']}: marker found {len(hits)} times: {marker!r}")
                truth = {**b, "line": hits[0]}
                del truth["marker"]
        d = OUT / c["id"]
        d.mkdir()
        (d / "pr.diff").write_text(diff)
        meta = {"id": c["id"], "repo": c["repo"], "title": c["title"], "body": c["body"], "kind": "bug" if truth else "clean", "bug": truth}
        (d / "case.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
        index.append(meta)
    (OUT / "index.json").write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n")
    bugs = sum(1 for m in index if m["kind"] == "bug")
    print(f"wrote {len(index)} cases ({bugs} with planted bugs, {len(index) - bugs} clean)")


if __name__ == "__main__":
    main()
