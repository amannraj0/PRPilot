import { test } from "node:test";
import assert from "node:assert/strict";
import { notifyAssignees, withTimeout } from "../src/notify.ts";
import { TaskStore } from "../src/tasks.ts";

test("notifies assignees only", async () => {
  const s = new TaskStore();
  s.create({ title: "a", assignee: "u1" });
  s.create({ title: "b" });
  s.create({ title: "c", assignee: "u2" });
  const sent: string[] = [];
  const n = await notifyAssignees(s.list(), { send: async (to) => { await new Promise((r) => setTimeout(r, 5)); sent.push(to); } });
  assert.equal(n, 2);
  assert.deepEqual(sent.sort(), ["u1", "u2"]);
});

test("withTimeout", async () => {
  assert.equal(await withTimeout(Promise.resolve(1), 50), 1);
  await assert.rejects(withTimeout(new Promise(() => {}), 10), /timed out/);
});
