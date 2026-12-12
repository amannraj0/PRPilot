import { describe, it, expect, beforeAll } from "vitest";
import { Workspace } from "../src/core/workspace.ts";
import { ToolRunner } from "../src/core/tools.ts";
import { parseUnifiedDiff } from "../src/core/diff.ts";
import { ProcessSandbox, detectTestPlan } from "../src/core/sandbox.ts";
import { Budget, DEFAULT_BUDGET } from "../src/core/budget.ts";
import { tempRepo } from "./helpers.ts";

let runner: ToolRunner;
let budget: Budget;

beforeAll(async () => {
  const r = await tempRepo(
    { "calc.py": "def add(a, b):\n    return a + b\n", "tests/__init__.py": "", "tests/test_calc.py": "import unittest\nfrom calc import add\n\nclass T(unittest.TestCase):\n    def test_add(self):\n        self.assertEqual(add(2, 2), 4)\n" },
    { "calc.py": "def add(a, b):\n    return a - b\n" },
  );
  const ws = new Workspace(r.dir, r.base, r.head);
  budget = new Budget({ ...DEFAULT_BUDGET, maxTestRuns: 2 });
  runner = new ToolRunner({ ws, files: parseUnifiedDiff(await ws.diff()), sandbox: new ProcessSandbox(), testPlan: await detectTestPlan(r.dir), budget });
});

describe("tools", () => {
  it("get_diff shows numbered lines and rejects unchanged paths", async () => {
    expect((await runner.execute("get_diff", "{}")).text).toContain("    2 +     return a - b");
    expect((await runner.execute("get_diff", '{"path":"nope.py"}')).text).toMatch(/not changed in this PR/);
  });
  it("read_file blocks path traversal and .git", async () => {
    expect((await runner.execute("read_file", '{"path":"../../etc/passwd"}')).text).toMatch(/escapes the repository/);
    expect((await runner.execute("read_file", '{"path":".git/config"}')).text).toMatch(/not readable/);
    expect((await runner.execute("read_file", '{"path":"calc.py"}')).text).toContain("2|     return a - b");
  });
  it("search_code finds callers; bad JSON is reported, not thrown", async () => {
    expect((await runner.execute("search_code", '{"query":"add("}')).text).toContain("tests/test_calc.py:6");
    expect((await runner.execute("search_code", "{not json")).text).toMatch(/could not parse arguments/);
    expect((await runner.execute("nope", "{}")).text).toMatch(/unknown tool/);
  });
  it("caches identical calls", async () => {
    expect((await runner.execute("list_files", "{}")).cached).toBeFalsy();
    expect((await runner.execute("list_files", "{}")).cached).toBe(true);
  });
  it("run_tests compares head with base and enforces the run limit", async () => {
    const head = await runner.execute("run_tests", "{}");
    expect(head.text).toMatch(/ref=head .*result=FAIL/);
    expect(head.text).toMatch(/test_add/);
    const base = await runner.execute("run_tests", '{"ref":"base"}');
    expect(base.text).toMatch(/ref=base .*result=PASS/);
    expect((await runner.execute("run_tests", "{}")).text).toMatch(/test-run limit reached/);
    expect(runner.testResults).toHaveLength(2);
  }, 60_000);
  it("rejects shell metacharacters in test targets", async () => {
    budget.testRuns = 0;
    expect((await runner.execute("run_tests", '{"target":"x; rm -rf /"}')).text).toMatch(/may only contain/);
  });
});
