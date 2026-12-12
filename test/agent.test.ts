import { describe, it, expect } from "vitest";
import { runAgentLoop } from "../src/core/agent.ts";
import { ScriptedLLM, call } from "../src/core/llm/scripted.ts";
import { Budget, DEFAULT_BUDGET } from "../src/core/budget.ts";
import { Tracer } from "../src/core/trace.ts";
import { ToolRunner } from "../src/core/tools.ts";
import { Workspace } from "../src/core/workspace.ts";
import { parseUnifiedDiff } from "../src/core/diff.ts";
import { ProcessSandbox, detectTestPlan } from "../src/core/sandbox.ts";
import { tempRepo } from "./helpers.ts";

async function setup(limits = {}) {
  const r = await tempRepo({ "a.py": "x = 1\n" }, { "a.py": "x = 2\n" });
  const ws = new Workspace(r.dir, r.base, r.head);
  const budget = new Budget({ ...DEFAULT_BUDGET, ...limits });
  const runner = new ToolRunner({ ws, files: parseUnifiedDiff(await ws.diff()), sandbox: new ProcessSandbox(), testPlan: await detectTestPlan(r.dir), budget });
  return { budget, runner, tracer: new Tracer() };
}

const finding = { path: "a.py", line: 1, severity: "high", category: "bug", title: "x is wrong", body: "x must stay 1 because callers rely on it", confidence: 0.9 };

describe("agent loop", () => {
  it("calls tools, then submits schema-valid output", async () => {
    const { budget, runner, tracer } = await setup();
    const llm = new ScriptedLLM([
      { toolCalls: [call("read_file", { path: "a.py" }), call("search_code", { query: "x" })] },
      { toolCalls: [call("submit_review", { summary: "One problem.", findings: [finding] })] },
    ]);
    const r = await runAgentLoop({ llm, runner, budget, tracer, system: "s", user: "u", tools: ["read_file", "search_code"] });
    expect(r.stopReason).toBe("submitted");
    expect(r.output!.findings[0].title).toBe("x is wrong");
    // the second model call saw both tool results
    const second = llm.calls[1];
    expect(second.filter((m) => m.role === "tool")).toHaveLength(2);
    expect(tracer.steps.map((s) => s.kind)).toEqual(["llm", "tool", "tool", "llm", "info"]);
    expect(budget.steps).toBe(2);
    expect(budget.toolCalls).toBe(2);
  });

  it("returns schema errors to the model so it can fix them", async () => {
    const { budget, runner, tracer } = await setup();
    const llm = new ScriptedLLM([
      { toolCalls: [call("submit_review", { summary: "bad", findings: [{ ...finding, severity: "catastrophic" }] })] },
      { toolCalls: [call("submit_review", { summary: "fixed", findings: [finding] })] },
    ]);
    const r = await runAgentLoop({ llm, runner, budget, tracer, system: "s", user: "u", tools: [] });
    expect(r.output!.summary).toBe("fixed");
    const toolMsg = llm.calls[1].find((m) => m.role === "tool")!;
    expect(toolMsg.content).toMatch(/does not match the schema: findings\.0\.severity/);
  });

  it("forces submit_review when the step budget runs out", async () => {
    const { budget, runner, tracer } = await setup({ maxSteps: 3 });
    const forced: unknown[] = [];
    const llm = new ScriptedLLM((msgs, _tools, turn) => {
      const last = msgs[msgs.length - 1];
      if (last.role === "user" && /Budget almost used/.test(last.content)) {
        forced.push(turn);
        return { toolCalls: [call("submit_review", { summary: "out of budget", findings: [] })] };
      }
      return { toolCalls: [call("list_files", { dir: String(turn) })] };
    });
    const r = await runAgentLoop({ llm, runner, budget, tracer, system: "s", user: "u", tools: ["list_files"] });
    expect(r.stopReason).toBe("submitted");
    expect(r.output!.summary).toBe("out of budget");
    expect(budget.steps).toBeLessThanOrEqual(3);
    expect(forced).toHaveLength(1);
  });

  it("enforces the cost budget", async () => {
    const { budget, runner, tracer } = await setup({ maxCostUsd: 0.000001, maxSteps: 50 });
    const llm = new ScriptedLLM(() => ({ toolCalls: [call("list_files", {})], usage: { inputTokens: 10_000, outputTokens: 1000 } }));
    // scripted model is priced at $0; give it a real price for this test
    process.env.PRPILOT_PRICE = "1,4";
    const r = await runAgentLoop({ llm, runner, budget, tracer, system: "s", user: "u", tools: ["list_files"] });
    delete process.env.PRPILOT_PRICE;
    expect(["budget", "submitted", "no-progress"]).toContain(r.stopReason);
    expect(budget.steps).toBeLessThanOrEqual(2);
  });

  it("nudges a model that answers in prose, then gives up", async () => {
    const { budget, runner, tracer } = await setup();
    const llm = new ScriptedLLM([{ content: "Looks fine to me!" }]);
    const r = await runAgentLoop({ llm, runner, budget, tracer, system: "s", user: "u", tools: [] });
    expect(r.stopReason).toBe("no-progress");
    expect(llm.turn).toBe(3);
  });
});
