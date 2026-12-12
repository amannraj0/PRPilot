import { test } from "node:test";
import assert from "node:assert/strict";
import { sign, verify } from "../src/token.ts";

test("sign and verify", () => {
  const t = sign({ sub: "u1", exp: 2_000 }, "s3cret");
  assert.deepEqual(verify(t, "s3cret", 1_000), { sub: "u1", exp: 2_000 });
  assert.equal(verify(t, "other", 1_000), null);
  assert.equal(verify(t, "s3cret", 2_000), null);
  assert.equal(verify(t.replace(/.$/, "x"), "s3cret", 1_000), null);
});
