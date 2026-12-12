import { test } from "node:test";
import assert from "node:assert/strict";
import { TaskStore } from "../src/tasks.ts";

test("create validates and defaults", () => {
  const s = new TaskStore();
  const t = s.create({ title: "  Write docs ", tags: ["Docs"] });
  assert.equal(t.title, "Write docs");
  assert.equal(t.priority, 3);
  assert.deepEqual(t.tags, ["docs"]);
  assert.throws(() => s.create({ title: " " }));
  assert.throws(() => s.create({ title: "x", priority: 9 }));
});

test("get returns a copy", () => {
  const s = new TaskStore();
  const t = s.create({ title: "a", tags: ["x"] });
  const got = s.get(t.id)!;
  got.tags.push("y");
  got.title = "changed";
  assert.deepEqual(s.get(t.id)!.tags, ["x"]);
  assert.equal(s.get(t.id)!.title, "a");
});

test("status transitions", () => {
  const s = new TaskStore();
  const t = s.create({ title: "a" });
  assert.throws(() => s.move(t.id, "done"));
  s.move(t.id, "doing");
  assert.equal(s.move(t.id, "done").status, "done");
  assert.throws(() => s.move(t.id, "todo"));
});

test("list filters and sorts by priority", () => {
  const s = new TaskStore();
  s.create({ title: "low", priority: 5, tags: ["Bug"] });
  s.create({ title: "high", priority: 1, assignee: "asha" });
  s.create({ title: "mid", priority: 3, tags: ["bug"] });
  assert.deepEqual(s.list().map((t) => t.title), ["high", "mid", "low"]);
  assert.deepEqual(s.list({ tag: "BUG" }).map((t) => t.title), ["mid", "low"]);
  assert.deepEqual(s.list({ assignee: "asha" }).map((t) => t.title), ["high"]);
});
