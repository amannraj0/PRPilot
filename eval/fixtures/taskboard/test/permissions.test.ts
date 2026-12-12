import { test } from "node:test";
import assert from "node:assert/strict";
import { canDelete, canEdit } from "../src/permissions.ts";
import { TaskStore } from "../src/tasks.ts";

test("roles", () => {
  const s = new TaskStore();
  const mine = s.create({ title: "a", assignee: "u1" });
  const open = s.create({ title: "b" });
  assert.equal(canEdit({ id: "u1", role: "member" }, mine), true);
  assert.equal(canEdit({ id: "u2", role: "member" }, open), true);
  assert.equal(canEdit({ id: "u2", role: "viewer" }, open), false);
  assert.equal(canEdit({ id: "boss", role: "admin" }, mine), true);
  assert.equal(canDelete({ id: "u1", role: "member" }), false);
});
