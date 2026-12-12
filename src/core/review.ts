/**
 * Review orchestration: one entry point used by the GitHub worker, the CLI,
 * the MCP server and the eval harness.
 *
 *   diff ─▶ (baseline | single agent | planner + reviewers) ─▶ raw findings
 *        ─▶ dedupe + rank (+ repo memory suppressions) ─▶ ReviewResult
 */
import { z } from "zod";
import { parseUnifiedDiff, renderDiffForModel, diffStats, DiffFile, reviewableFiles } from "./diff.ts";
import { Workspace } from "./workspace.ts";
import { Sandbox, detectTestPlan, TestPlan, TestSummary } from "./sandbox.ts";
import { ToolRunner, ALL_TOOLS, READ_ONLY_TOOLS } from "./tools.ts";
import { Budget, BudgetLimits, DEFAULT_BUDGET } from "./budget.ts";
import { Tracer, TraceStep } from "./trace.ts";
import { runAgentLoop } from "./agent.ts";
import { dedupeAndRank, Finding, RankedFinding, ReviewOutput, DEFAULT_RANK, simplifySchema, normaliseTitle } from "./findings.ts";
import { PRInfo, plannerSystem, reviewerSystem, reviewerUser } from "./prompts.ts";
import { baselineReview } from "./baseline.ts";
import { LearnedMemory, RepoConfig, EMPTY_MEMORY, loadRepoConfig } from "./memory.ts";
import type { LLM } from "./llm/types.ts";

export type ReviewMode = "baseline" | "single" | "planner";

export interface ReviewRequest {
  ws: Workspace;
  pr: PRInfo;
  llm: LLM | null;
  sandbox: Sandbox;
  mode?: ReviewMode;
  budget?: Partial<BudgetLimits>;
  memory?: LearnedMemory;
  /** Override .prpilot.yml (eval and tests). */
  config?: RepoConfig;
  tracer?: Tracer;
  /** Skip running tests entirely (e.g. a repo with no suite). */
  runTests?: boolean;
  /** Findings already posted on this PR by earlier reviews: not posted again. */
  alreadyPosted?: { path: string; title: string }[];
}

export interface ReviewResult {
  mode: ReviewMode;
  model: string;
  summary: string;
  findings: RankedFinding[];
  dropped: { finding: Finding; reason: string }[];
  rawFindings: number;
  stopReason: string;
  tests: { ref: string; target?: string; passed: boolean; counts: TestSummary["counts"]; failures: number }[];
  usage: ReturnType<Budget["snapshot"]>;
  durationMs: number;
  diff: { files: number; additions: number; deletions: number; paths: string[] };
  trace: TraceStep[];
  configError?: string;
  sandbox: string;
  /** False when the model failed before submitting: the result must not be read as "no issues". */
  complete: boolean;
  /** Findings that were already posted on this PR by an earlier review. */
  repeated?: number;
}

const PlanSchema = z.object({
  checks: z.array(z.object({
    focus: z.string().min(5).max(400).describe("The specific risk to verify"),
    files: z.array(z.string()).max(6).describe("Files to look at"),
    run_tests: z.boolean().describe("Whether running tests would help"),
  })).min(1).max(3),
});
type Plan = z.infer<typeof PlanSchema>;

const PLAN_SPEC = {
  name: "submit_plan",
  description: "Submit the review plan: 1-3 focused checks.",
  parameters: simplifySchema(z.toJSONSchema(PlanSchema, { target: "draft-7" })) as Record<string, unknown>,
};

function lineReader(ws: Workspace) {
  const cache = new Map<string, string[] | null>();
  return async (paths: string[]) => {
    for (const p of paths) {
      if (cache.has(p)) continue;
      try { cache.set(p, (await ws.readText(p)).split("\n")); } catch { cache.set(p, null); }
    }
    return (path: string, line: number) => cache.get(path)?.[line - 1];
  };
}

export async function reviewPullRequest(req: ReviewRequest): Promise<ReviewResult> {
  const started = Date.now();
  const tracer = req.tracer ?? new Tracer();
  const loaded = req.config ? { config: req.config } : await loadRepoConfig(req.ws.root);
  const config = loaded.config;
  const memory = req.memory ?? EMPTY_MEMORY;
  let mode: ReviewMode = req.mode ?? config.mode ?? (req.llm ? "single" : "baseline");
  if (!req.llm && mode !== "baseline") {
    tracer.info("no-llm", "No model API key configured: falling back to the baseline reviewer.");
    mode = "baseline";
  }

  const rawDiff = await req.ws.diff();
  const all: DiffFile[] = parseUnifiedDiff(rawDiff);
  const { files, skipped } = reviewableFiles(all);
  const stats = diffStats(files);
  tracer.info("diff", { ...stats, paths: files.map((f) => f.path), skipped });

  const plan: TestPlan = await detectTestPlan(req.ws.root, { command: config.test_command, image: config.image });
  const runTests = req.runTests ?? plan.language !== "unknown";
  const budget = new Budget({ ...DEFAULT_BUDGET, ...(mode === "planner" ? { maxSteps: 16, maxToolCalls: 36 } : {}), ...req.budget });
  const runner = new ToolRunner({ ws: req.ws, files, sandbox: req.sandbox, testPlan: plan, budget, limits: config.timeout_sec ? { timeoutSec: config.timeout_sec } : undefined });

  if (config.setup_command && runTests) {
    // Dependency install is the one step allowed network access, and it runs
    // before any PR code executes in the test step. Limits still apply.
    const r = await tracer.span("tool", "setup", { command: config.setup_command }, () => req.sandbox.run(req.ws.root, config.setup_command!, { image: plan.image, network: true }), (x) => ({ output: x.output.slice(-800) }));
    if (r.exitCode !== 0) tracer.info("setup-failed", { exit: r.exitCode });
  }

  const conventions = [...config.conventions, ...memory.conventions.map((c) => c.text)];
  const diffText = renderDiffForModel(files, { maxChars: 24_000 });
  let raw: (Finding & { source?: string })[] = [];
  let summary = "";
  let stopReason = "submitted";

  if (mode === "baseline") {
    const read = await lineReader(req.ws)(files.map((f) => f.path));
    const r = await baselineReview(files, runner, tracer, read, { runTests });
    raw = r.findings;
    summary = r.summary;
  } else if (mode === "single") {
    const tools = runTests ? ALL_TOOLS : READ_ONLY_TOOLS;
    const r = await runAgentLoop<ReviewOutput>({
      llm: req.llm!, runner, budget, tracer, tools,
      system: reviewerSystem({ conventions, testsAvailable: runTests, language: plan.language }),
      user: reviewerUser(req.pr, diffText, stats),
    });
    stopReason = r.stopReason;
    raw = (r.output?.findings ?? []).map((f) => ({ ...f, source: "agent" }));
    summary = r.output?.summary ?? `Review stopped early (${r.stopReason}${r.detail ? `: ${r.detail}` : ""}).`;
  } else {
    // Planner + reviewers: one call plans focused checks; each check gets a
    // fresh reviewer context with a slice of the remaining budget.
    const p = await runAgentLoop<Plan>({
      llm: req.llm!, runner, budget, tracer, tools: READ_ONLY_TOOLS, agent: "planner", maxSteps: 3,
      system: plannerSystem(),
      user: reviewerUser(req.pr, diffText, stats),
      finish: { name: "submit_plan", schema: PlanSchema, spec: PLAN_SPEC },
    });
    const checks = p.output?.checks ?? [{ focus: "Review the whole change for correctness.", files: files.map((f) => f.path), run_tests: runTests }];
    tracer.info("plan", checks, "planner");
    const summaries: string[] = [];
    for (let i = 0; i < checks.length; i++) {
      const c = checks[i];
      const remaining = budget.limits.maxSteps - budget.steps;
      const share = Math.max(2, Math.floor(remaining / (checks.length - i)));
      const tools = runTests && c.run_tests ? ALL_TOOLS : READ_ONLY_TOOLS;
      const r = await runAgentLoop<ReviewOutput>({
        llm: req.llm!, runner, budget, tracer, tools, agent: `reviewer-${i + 1}`, maxSteps: share,
        system: reviewerSystem({ conventions, testsAvailable: runTests && c.run_tests, language: plan.language }),
        user: reviewerUser(req.pr, diffText, stats, `${c.focus} (files: ${c.files.join(", ") || "any"})`),
      });
      if (r.stopReason !== "submitted") { stopReason = r.stopReason; if (r.detail) summaries.push(`Reviewer ${i + 1} stopped early (${r.stopReason}: ${r.detail}).`); }
      raw.push(...(r.output?.findings ?? []).map((f) => ({ ...f, source: `reviewer-${i + 1}` })));
      if (r.output?.summary) summaries.push(r.output.summary);
      if (budget.exhausted()) break;
    }
    summary = summaries.join(" ") || `Review stopped early (${stopReason}).`;
  }

  const suppressed = memory.suppressed.map((s) => s.key);
  // A push to an open PR re-runs the review; don't repeat what is already on the PR.
  const posted = new Set((req.alreadyPosted ?? []).map((p) => `${p.path}|${normaliseTitle(p.title)}`));
  let repeated = 0;
  if (posted.size) {
    const before = raw.length;
    raw = raw.filter((f) => {
      const dup = posted.has(`${f.path}|${normaliseTitle(f.title)}`);
      if (dup) tracer.info("already-posted", { path: f.path, title: f.title });
      return !dup;
    });
    repeated = before - raw.length;
  }
  const { kept, dropped } = dedupeAndRank(raw, files, {
    ...DEFAULT_RANK,
    minConfidence: config.min_confidence ?? DEFAULT_RANK.minConfidence,
    maxComments: config.max_comments ?? DEFAULT_RANK.maxComments,
    ignorePaths: config.ignore,
    suppressed,
  });
  tracer.info("ranked", { kept: kept.length, dropped: dropped.map((d) => d.reason) });

  return {
    mode,
    model: mode === "baseline" ? "baseline" : `${req.llm!.provider}:${req.llm!.model}`,
    summary,
    findings: kept,
    dropped,
    rawFindings: raw.length,
    stopReason,
    tests: runner.testResults.map((t) => ({ ref: t.ref, target: t.target, passed: t.summary.passed, counts: t.summary.counts, failures: t.summary.failures.length })),
    usage: budget.snapshot(),
    durationMs: Date.now() - started,
    diff: { ...stats, paths: files.map((f) => f.path) },
    trace: tracer.steps,
    configError: "error" in loaded ? loaded.error : undefined,
    sandbox: req.sandbox.kind,
    repeated,
    complete: mode === "baseline" || stopReason === "submitted" || stopReason === "budget" || raw.length > 0,
  };
}
