import { test } from "node:test";
import assert from "node:assert/strict";
import { byAssignee, completionRate } from "../src/stats.ts";
import { TaskStore } from "../src/tasks.ts";

test("stats", () => {
  const s = new TaskStore();
  const a = s.create({ title: "a", assignee: "u1" });
  s.create({ title: "b" });
  s.move(a.id, "doing");
  s.move(a.id, "done");
  assert.equal(completionRate(s.list()), 0.5);
  assert.deepEqual(byAssignee(s.list()), { u1: 1, unassigned: 1 });
  assert.equal(completionRate([]), 0);
});
