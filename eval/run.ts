/**
 * Eval harness.
 *
 *   npm run eval -- --mode baseline            # no API key needed
 *   npm run eval -- --mode single              # needs a model key (see README)
 *   npm run eval -- --mode planner --cases sc-01,rk-04
 *   npm run eval -- --report                   # rebuild eval/results/REPORT.md
 *
 * For each case it builds a real git repo (base commit = fixture, head commit
 * = fixture + pr.diff), runs the reviewer exactly as the GitHub worker would,
 * and scores the findings against the planted bug:
 *
 *   caught          a non-nit finding on the bug's file within ±3 lines
 *   false positive  any non-nit finding that does not match a planted bug
 *   clean-PR alarm  a clean PR that received at least one non-nit finding
 */
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Workspace, git } from "../src/core/workspace.ts";
import { reviewPullRequest, ReviewMode, ReviewResult } from "../src/core/review.ts";
import { createSandbox, Sandbox, detectTestPlan, summariseTestOutput } from "../src/core/sandbox.ts";
import { createLLM } from "../src/core/llm/index.ts";
import { RankedFinding } from "../src/core/findings.ts";

const exec = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CASES = path.join(HERE, "cases");
const FIXTURES = path.join(HERE, "fixtures");
const RESULTS = path.join(HERE, "results");

export interface CaseMeta {
  id: string;
  repo: string;
  title: string;
  body: string;
  kind: "bug" | "clean";
  bug: null | { file: string; line: number; category: string; severity: string; explain: string };
}

export interface CaseScore {
  id: string;
  repo: string;
  kind: "bug" | "clean";
  caught: boolean | null;
  matched?: { title: string; line: number; severity: string; confidence: number };
  falsePositives: { path: string; line: number; title: string; severity: string }[];
  nits: number;
  findings: number;
  testsDetect: boolean | null;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  steps: number;
  toolCalls: number;
  durationMs: number;
  stopReason: string;
  error?: string;
}

export interface RunSummary {
  mode: ReviewMode;
  model: string;
  sandbox: string;
  startedAt: string;
  cases: number;
  bugCases: number;
  cleanCases: number;
  caught: number;
  catchRate: number;
  falsePositives: number;
  precision: number;
  fpPerPR: number;
  cleanAlarmRate: number;
  catchRateTestDetectable: number | null;
  catchRateReasoningOnly: number | null;
  totalCostUsd: number;
  meanCostUsd: number;
  meanSteps: number;
  meanDurationMs: number;
  byRepo: Record<string, { caught: number; bugs: number }>;
  byCategory: Record<string, { caught: number; bugs: number }>;
  scores: CaseScore[];
}

export async function loadCases(filter?: string[]): Promise<CaseMeta[]> {
  const index: CaseMeta[] = JSON.parse(await fs.readFile(path.join(CASES, "index.json"), "utf8"));
  return filter?.length ? index.filter((c) => filter.includes(c.id)) : index;
}

/** Build base + head commits for a case in a temp dir. */
export async function materialise(c: CaseMeta): Promise<{ dir: string; base: string; head: string; cleanup: () => Promise<void> }> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), `prpilot-eval-${c.id}-`));
  const dir = path.join(tmp, c.repo);
  await fs.cp(path.join(FIXTURES, c.repo), dir, { recursive: true });
  const id = ["-c", "user.email=eval@prpilot.dev", "-c", "user.name=PR Pilot Eval"];
  await git(dir, ["init", "-q", "-b", "main"]);
  await git(dir, ["add", "-A"]);
  await git(dir, [...id, "commit", "-qm", "base"]);
  const base = (await git(dir, ["rev-parse", "HEAD"])).stdout.trim();
  await exec("git", ["apply", "--whitespace=nowarn", path.join(CASES, c.id, "pr.diff")], { cwd: dir });
  await git(dir, ["add", "-A"]);
  await git(dir, [...id, "commit", "-qm", c.title]);
  const head = (await git(dir, ["rev-parse", "HEAD"])).stdout.trim();
  return { dir, base, head, cleanup: () => fs.rm(tmp, { recursive: true, force: true }) };
}

function matches(f: RankedFinding, bug: NonNullable<CaseMeta["bug"]>): boolean {
  if (f.path !== bug.file) return false;
  const lines = [f.line, f.anchor?.line, f.anchor?.startLine, f.end_line].filter((x): x is number => typeof x === "number");
  if (lines.some((l) => Math.abs(l - bug.line) <= 3)) return true;
  const lo = Math.min(f.line, f.end_line ?? f.line);
  const hi = Math.max(f.line, f.end_line ?? f.line);
  return bug.line >= lo && bug.line <= hi;
}

export function scoreCase(c: CaseMeta, r: ReviewResult, testsDetect: boolean | null): CaseScore {
  const real = r.findings.filter((f) => f.severity !== "nit");
  let matched: RankedFinding | undefined;
  const fps: CaseScore["falsePositives"] = [];
  for (const f of real) {
    if (c.bug && !matched && matches(f, c.bug)) matched = f;
    else if (!(c.bug && matches(f, c.bug))) fps.push({ path: f.path, line: f.line, title: f.title, severity: f.severity });
  }
  return {
    id: c.id,
    repo: c.repo,
    kind: c.kind,
    caught: c.bug ? !!matched : null,
    matched: matched ? { title: matched.title, line: matched.line, severity: matched.severity, confidence: matched.confidence } : undefined,
    falsePositives: fps,
    nits: r.findings.length - real.length,
    findings: r.findings.length,
    testsDetect,
    costUsd: r.usage.costUsd,
    inputTokens: r.usage.inputTokens,
    outputTokens: r.usage.outputTokens,
    steps: r.usage.steps,
    toolCalls: r.usage.toolCalls,
    durationMs: r.durationMs,
    stopReason: r.stopReason,
  };
}

/** Do the existing tests fail on head but pass on base? (Computed once per case.) */
async function testsDetectBug(sandbox: Sandbox, c: CaseMeta, dir: string, base: string): Promise<boolean> {
  const cacheFile = path.join(CASES, c.id, "tests.json");
  if (existsSync(cacheFile)) return JSON.parse(await fs.readFile(cacheFile, "utf8")).detect;
  const plan = await detectTestPlan(dir);
  const head = summariseTestOutput(await sandbox.run(dir, plan.command, { image: plan.image }));
  const ws = new Workspace(dir, base);
  const baseRes = summariseTestOutput(await sandbox.run(await ws.baseCheckout(), plan.command, { image: plan.image }));
  const detect = !head.passed && baseRes.passed;
  await fs.writeFile(cacheFile, JSON.stringify({ detect, head: { passed: head.passed, counts: head.counts }, base: { passed: baseRes.passed, counts: baseRes.counts } }, null, 2) + "\n");
  return detect;
}

function rate(n: number, d: number): number {
  return d === 0 ? 0 : Number((n / d).toFixed(4));
}

export function summarise(mode: ReviewMode, model: string, sandbox: string, scores: CaseScore[], startedAt: string): RunSummary {
  const bugs = scores.filter((s) => s.kind === "bug");
  const clean = scores.filter((s) => s.kind === "clean");
  const caught = bugs.filter((s) => s.caught).length;
  const fps = scores.reduce((a, s) => a + s.falsePositives.length, 0);
  const tp = caught;
  const td = bugs.filter((s) => s.testsDetect === true);
  const ro = bugs.filter((s) => s.testsDetect === false);
  const group = (key: (s: CaseScore) => string) => {
    const out: Record<string, { caught: number; bugs: number }> = {};
    for (const s of bugs) {
      const k = key(s);
      out[k] ??= { caught: 0, bugs: 0 };
      out[k].bugs++;
      if (s.caught) out[k].caught++;
    }
    return out;
  };
  const catIndex = new Map<string, string>();
  return {
    mode, model, sandbox, startedAt,
    cases: scores.length,
    bugCases: bugs.length,
    cleanCases: clean.length,
    caught,
    catchRate: rate(caught, bugs.length),
    falsePositives: fps,
    precision: rate(tp, tp + fps),
    fpPerPR: rate(fps, scores.length),
    cleanAlarmRate: rate(clean.filter((s) => s.findings - s.nits > 0).length, clean.length),
    catchRateTestDetectable: td.length ? rate(td.filter((s) => s.caught).length, td.length) : null,
    catchRateReasoningOnly: ro.length ? rate(ro.filter((s) => s.caught).length, ro.length) : null,
    totalCostUsd: Number(scores.reduce((a, s) => a + s.costUsd, 0).toFixed(5)),
    meanCostUsd: Number((scores.reduce((a, s) => a + s.costUsd, 0) / Math.max(1, scores.length)).toFixed(5)),
    meanSteps: Number((scores.reduce((a, s) => a + s.steps, 0) / Math.max(1, scores.length)).toFixed(2)),
    meanDurationMs: Math.round(scores.reduce((a, s) => a + s.durationMs, 0) / Math.max(1, scores.length)),
    byRepo: group((s) => s.repo),
    byCategory: group((s) => catIndex.get(s.id) ?? "bug"),
    scores,
  };
}

async function writeReport(): Promise<string> {
  const files = (await fs.readdir(RESULTS).catch(() => [] as string[])).filter((f) => ["baseline.json", "single.json", "planner.json"].includes(f));
  const runs: RunSummary[] = [];
  for (const f of files) runs.push(JSON.parse(await fs.readFile(path.join(RESULTS, f), "utf8")));
  const order: Record<string, number> = { baseline: 0, single: 1, planner: 2 };
  runs.sort((a, b) => (order[a.mode] ?? 9) - (order[b.mode] ?? 9));
  const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
  const lines = [
    "# PR Pilot eval report",
    "",
    "Generated by `npm run eval -- --report`. Each run reviews the same 36 pull requests: 30 with one planted bug and 6 clean ones.",
    "",
    "| Reviewer | Model | Catch rate | Precision | False positives per PR | Clean PRs flagged | Caught (tests would catch) | Caught (tests miss) | Mean cost / PR | Mean steps |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...runs.map((r) => `| ${r.mode} | ${r.model} | **${pct(r.catchRate)}** (${r.caught}/${r.bugCases}) | ${pct(r.precision)} | ${r.fpPerPR.toFixed(2)} | ${pct(r.cleanAlarmRate)} | ${pct(r.catchRateTestDetectable)} | ${pct(r.catchRateReasoningOnly)} | $${r.meanCostUsd.toFixed(4)} | ${r.meanSteps} |`),
    "",
    "## Per case",
    "",
    `| Case | ${runs.map((r) => r.mode).join(" | ")} |`,
    `|---|${runs.map(() => "---").join("|")}|`,
  ];
  const ids = runs[0]?.scores.map((s) => s.id) ?? [];
  for (const id of ids) {
    const cells = runs.map((r) => {
      const s = r.scores.find((x) => x.id === id);
      if (!s) return "—";
      const fp = s.falsePositives.length ? ` +${s.falsePositives.length} FP` : "";
      return s.kind === "clean" ? (s.findings - s.nits === 0 ? "clean ✓" : `flagged${fp}`) : `${s.caught ? "caught ✓" : "missed ✗"}${fp}`;
    });
    lines.push(`| ${id} | ${cells.join(" | ")} |`);
  }
  lines.push("", "Definitions: *caught* = a non-nit finding on the planted bug's file within ±3 lines. *False positive* = any other non-nit finding. *Tests would catch* = the repo's existing tests fail after the change and pass before it.");
  const md = lines.join("\n") + "\n";
  await fs.mkdir(RESULTS, { recursive: true });
  await fs.writeFile(path.join(RESULTS, "REPORT.md"), md);
  const cases = await loadCases();
  await fs.writeFile(path.join(RESULTS, "summary.json"), JSON.stringify({ generatedAt: new Date().toISOString(), cases, runs }, null, 1) + "\n");
  return md;
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv.includes("--report")) { console.log(await writeReport()); return; }
  const mode = (arg("mode") ?? "baseline") as ReviewMode;
  const filter = arg("cases")?.split(",");
  const concurrency = Number(arg("concurrency") ?? (mode === "baseline" ? 4 : 2));
  const cases = await loadCases(filter);
  const sandbox = await createSandbox(arg("sandbox"));
  const llm = mode === "baseline" ? null : createLLM();
  if (mode !== "baseline" && !llm) throw new Error("No model API key found. Set GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, GROQ_API_KEY, AI_GATEWAY_API_KEY or OPENROUTER_API_KEY.");
  const startedAt = new Date().toISOString();
  console.log(`eval: ${cases.length} cases, mode=${mode}, model=${llm ? `${llm.provider}:${llm.model}` : "baseline"}, sandbox=${sandbox.kind}`);

  const scores: CaseScore[] = new Array(cases.length);
  let next = 0;
  const traces: Record<string, unknown> = {};
  async function worker() {
    while (next < cases.length) {
      const idx = next++;
      const c = cases[idx];
      const m = await materialise(c);
      try {
        const detect = c.kind === "bug" ? await testsDetectBug(sandbox, c, m.dir, m.base) : null;
        const r = await reviewPullRequest({ ws: new Workspace(m.dir, m.base, m.head), pr: { repo: `fixtures/${c.repo}`, title: c.title, body: c.body }, llm, sandbox, mode });
        scores[idx] = scoreCase(c, r, detect);
        traces[c.id] = { mode: r.mode, model: r.model, summary: r.summary, findings: r.findings, dropped: r.dropped.length, tests: r.tests, usage: r.usage, durationMs: r.durationMs, diff: r.diff, stopReason: r.stopReason, trace: r.trace };
        const s = scores[idx];
        console.log(`  ${c.id.padEnd(6)} ${c.kind === "bug" ? (s.caught ? "CAUGHT" : "missed") : s.findings - s.nits ? "FLAGGED" : "clean "}  fp=${s.falsePositives.length} findings=${s.findings} steps=${s.steps} $${s.costUsd.toFixed(4)} ${s.stopReason}`);
        if (s.stopReason !== "submitted") console.log(`         ${r.summary.replace(/\s+/g, " ").slice(0, 900)}`);
      } catch (e) {
        console.error(`  ${c.id} ERROR ${(e as Error).message}`);
        scores[idx] = { id: c.id, repo: c.repo, kind: c.kind, caught: c.kind === "bug" ? false : null, falsePositives: [], nits: 0, findings: 0, testsDetect: null, costUsd: 0, inputTokens: 0, outputTokens: 0, steps: 0, toolCalls: 0, durationMs: 0, stopReason: "error", error: (e as Error).message };
      } finally {
        await m.cleanup();
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));

  const summary = summarise(mode, llm ? `${llm.provider}:${llm.model}` : "baseline (no LLM)", sandbox.kind, scores, startedAt);
  // byCategory from case metadata
  summary.byCategory = {};
  for (const c of cases) {
    if (!c.bug) continue;
    const s = scores.find((x) => x.id === c.id)!;
    const k = c.bug.category;
    summary.byCategory[k] ??= { caught: 0, bugs: 0 };
    summary.byCategory[k].bugs++;
    if (s.caught) summary.byCategory[k].caught++;
  }
  await fs.mkdir(RESULTS, { recursive: true });
  if (!filter) {
    await fs.writeFile(path.join(RESULTS, `${mode}.json`), JSON.stringify(summary, null, 2) + "\n");
    await fs.writeFile(path.join(RESULTS, `${mode}.traces.json.txt`), JSON.stringify(traces, null, 1) + "\n");
    await writeReport();
  }
  console.log(`\n${mode}: caught ${summary.caught}/${summary.bugCases} (${Math.round(summary.catchRate * 100)}%), precision ${Math.round(summary.precision * 100)}%, FP/PR ${summary.fpPerPR}, clean flagged ${Math.round(summary.cleanAlarmRate * 100)}%, cost $${summary.totalCostUsd}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
