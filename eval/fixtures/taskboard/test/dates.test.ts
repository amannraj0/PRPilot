import { test } from "node:test";
import assert from "node:assert/strict";
import { addBusinessDays, daysBetween, isOverdue } from "../src/dates.ts";

test("addBusinessDays skips weekends", () => {
  // Friday 2026-12-11 + 1 business day = Monday 2026-12-14
  const d = addBusinessDays(new Date("2026-12-11T09:00:00Z"), 1);
  assert.equal(d.toISOString().slice(0, 10), "2026-12-14");
});

test("addBusinessDays across a week", () => {
  const d = addBusinessDays(new Date("2026-12-07T09:00:00Z"), 5);
  assert.equal(d.toISOString().slice(0, 10), "2026-12-14");
});

test("isOverdue and daysBetween", () => {
  assert.equal(isOverdue(new Date("2026-12-01"), new Date("2026-12-02")), true);
  assert.equal(daysBetween(new Date("2026-12-01"), new Date("2026-12-11")), 10);
});
