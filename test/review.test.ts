import { describe, it, expect } from "vitest";
import { loadCases, materialise, scoreCase } from "../eval/run.ts";
import { reviewPullRequest } from "../src/core/review.ts";
import { Workspace } from "../src/core/workspace.ts";
import { ProcessSandbox } from "../src/core/sandbox.ts";
import { ScriptedLLM, call } from "../src/core/llm/scripted.ts";

describe("end-to-end review on a benchmark PR", () => {
  it("single agent: finding is anchored, ranked and scored as caught", async () => {
    const [c] = await loadCases(["sc-09"]);
    const m = await materialise(c);
    try {
      const llm = new ScriptedLLM([
        { toolCalls: [call("read_file", { path: "shopcart/orders.py", start_line: 20, end_line: 40 })] },
        { toolCalls: [call("submit_review", { summary: "Adds by_status.", findings: [
          { path: "shopcart/orders.py", line: c.bug!.line, severity: "critical", category: "security", title: "SQL injection in by_status", body: "status is interpolated into SQL; pass it as a parameter.", suggestion: "        return self.db.execute(\"SELECT id, customer, total FROM orders WHERE status = ? ORDER BY id\", (status,)).fetchall()", confidence: 0.95 },
          { path: "shopcart/orders.py", line: c.bug!.line + 1, severity: "critical", category: "security", title: "Injection risk: status in SQL string", body: "Same issue reported twice by the model.", confidence: 0.9 },
        ] })] },
      ]);
      const r = await reviewPullRequest({ ws: new Workspace(m.dir, m.base, m.head), pr: { repo: "fixtures/shopcart", title: c.title }, llm, sandbox: new ProcessSandbox(), mode: "single" });
      expect(r.findings).toHaveLength(1);
      expect(r.findings[0].anchor).toEqual({ path: "shopcart/orders.py", line: c.bug!.line });
      expect(r.dropped.map((d) => d.reason)).toContain("duplicate");
      expect(scoreCase(c, r, false).caught).toBe(true);
      expect(r.trace.some((s) => s.kind === "tool" && s.name === "read_file")).toBe(true);
    } finally {
      await m.cleanup();
    }
  });

  it("baseline: flags a test regression on the changed line", async () => {
    const [c] = await loadCases(["sc-03"]);
    const m = await materialise(c);
    try {
      const r = await reviewPullRequest({ ws: new Workspace(m.dir, m.base, m.head), pr: { repo: "fixtures/shopcart", title: c.title }, llm: null, sandbox: new ProcessSandbox() });
      expect(r.mode).toBe("baseline");
      expect(r.tests.map((t) => [t.ref, t.passed])).toEqual([["head", false], ["base", true]]);
      expect(scoreCase(c, r, true).caught).toBe(true);
    } finally {
      await m.cleanup();
    }
  }, 60_000);
});

describe("re-review after a push", () => {
  it("does not repost a finding already on the PR", async () => {
    const [c] = await loadCases(["sc-09"]);
    const m = await materialise(c);
    try {
      const f = { path: "shopcart/orders.py", line: c.bug!.line, severity: "critical", category: "security", title: "SQL injection in by_status", body: "status is interpolated into SQL", confidence: 0.95 };
      const llm = new ScriptedLLM([{ toolCalls: [call("submit_review", { summary: "s", findings: [f] })] }]);
      const r = await reviewPullRequest({ ws: new Workspace(m.dir, m.base, m.head), pr: { repo: "x", title: c.title }, llm, sandbox: new ProcessSandbox(), mode: "single", alreadyPosted: [{ path: f.path, title: "SQL Injection in by_status" }] });
      expect(r.findings).toHaveLength(0);
      expect(r.trace.some((s) => s.name === "already-posted")).toBe(true);
    } finally {
      await m.cleanup();
    }
  });
});
