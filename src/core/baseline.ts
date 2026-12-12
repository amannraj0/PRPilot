/**
 * The no-LLM baseline reviewer.
 *
 * It exists for two reasons:
 *  1. PR Pilot still does something useful without an API key: it runs the
 *     tests on base and head and flags regressions, and applies a handful of
 *     lint-style rules to added lines.
 *  2. It is the control group in the eval. The agent has to beat it to
 *     justify its cost.
 */
import { DiffFile, addedLines } from "./diff.ts";
import { Finding } from "./findings.ts";
import { ToolRunner } from "./tools.ts";
import { Tracer } from "./trace.ts";
import { TestSummary } from "./sandbox.ts";

interface Rule {
  id: string;
  lang: RegExp;
  re: RegExp;
  severity: Finding["severity"];
  category: Finding["category"];
  confidence: number;
  title: string;
  body: string;
}

const PY = /\.py$/;
const JS = /\.(m|c)?[jt]sx?$/;

export const RULES: Rule[] = [
  { id: "py-bare-except", lang: PY, re: /^\s*except\s*:\s*(#.*)?$/, severity: "medium", category: "error-handling", confidence: 0.6, title: "Bare `except:` swallows every error", body: "A bare except also catches KeyboardInterrupt and SystemExit and hides real bugs. Catch the specific exception you expect." },
  { id: "py-except-pass", lang: PY, re: /^\s*except\b[^:]*:\s*pass\s*$/, severity: "medium", category: "error-handling", confidence: 0.6, title: "Exception silently ignored", body: "`except …: pass` drops the error, so the caller continues with bad state. Log it, re-raise, or handle it explicitly." },
  { id: "py-mutable-default", lang: PY, re: /def \w+\([^)]*=\s*(\[\]|\{\}|set\(\))/, severity: "medium", category: "bug", confidence: 0.7, title: "Mutable default argument is shared between calls", body: "Default values are evaluated once, so every call that relies on the default mutates the same list/dict. Use `None` and create the object inside the function." },
  { id: "py-sql-format", lang: PY, re: /(execute|executemany)\(\s*(f".*\b(SELECT|INSERT|UPDATE|DELETE)\b.*\{|f'.*\b(SELECT|INSERT|UPDATE|DELETE)\b.*\{|["'].*\b(SELECT|INSERT|UPDATE|DELETE)\b.*["']\s*(%|\+|\.format\())/i, severity: "high", category: "security", confidence: 0.7, title: "SQL built from string formatting (injection risk)", body: "Values are interpolated into the SQL text. Pass them as query parameters instead." },
  { id: "py-eval", lang: PY, re: /\beval\(|\bexec\(/, severity: "high", category: "security", confidence: 0.6, title: "eval/exec on dynamic input", body: "eval/exec runs arbitrary code. Parse the input explicitly (e.g. ast.literal_eval or a lookup table)." },
  { id: "py-none-eq", lang: PY, re: /[=!]=\s*None\b/, severity: "nit", category: "style", confidence: 0.55, title: "Compare to None with `is`", body: "`== None` can be overridden by __eq__; use `is None` / `is not None`." },
  { id: "js-loose-eq", lang: JS, re: /[^=!<>]==[^=]|!=[^=]/, severity: "low", category: "bug", confidence: 0.5, title: "Loose equality (`==`) coerces types", body: "`==` converts types before comparing (e.g. `0 == ''` is true). Use `===` / `!==`." },
  { id: "js-empty-catch", lang: JS, re: /catch\s*(\(\s*\w*\s*\))?\s*\{\s*\}/, severity: "medium", category: "error-handling", confidence: 0.6, title: "Empty catch block hides errors", body: "The error is swallowed and execution continues with possibly invalid state. Handle or rethrow it." },
  { id: "js-foreach-async", lang: JS, re: /\.forEach\(\s*async\b/, severity: "medium", category: "concurrency", confidence: 0.65, title: "`forEach(async …)` does not wait for the callbacks", body: "forEach ignores returned promises, so the function returns before the work finishes and errors become unhandled rejections. Use `for…of` with await or `Promise.all(arr.map(…))`." },
  { id: "js-parseint-radix", lang: JS, re: /parseInt\(\s*[^,()]+\)/, severity: "low", category: "bug", confidence: 0.5, title: "parseInt without a radix", body: "Pass the radix explicitly (`parseInt(x, 10)`) to avoid surprises with leading zeros or prefixes." },
  { id: "js-innerhtml", lang: JS, re: /\.innerHTML\s*=/, severity: "high", category: "security", confidence: 0.6, title: "Assigning to innerHTML (XSS risk)", body: "If any part of the value comes from users it can inject script. Use textContent or a sanitiser." },
];

export function lintAddedLines(files: DiffFile[], text: (path: string, line: number) => string | undefined): (Finding & { source: string })[] {
  const out: (Finding & { source: string })[] = [];
  for (const f of files) {
    if (f.status === "deleted" || /(^|\/)(tests?|__tests__)\//.test(f.path) || /\.test\.[jt]s$/.test(f.path)) continue;
    for (const ln of addedLines(f)) {
      const src = text(f.path, ln);
      if (src === undefined || /^\s*(#|\/\/)/.test(src)) continue;
      for (const r of RULES) {
        if (!r.lang.test(f.path) || !r.re.test(src)) continue;
        out.push({ path: f.path, line: ln, severity: r.severity, category: r.category, confidence: r.confidence, title: r.title, body: r.body, source: `rule:${r.id}` });
      }
    }
  }
  return out;
}

/** Map a failing test back to the most likely changed line. */
export function blameFailure(files: DiffFile[], fail: TestSummary["failures"][number]): { path: string; line: number } | undefined {
  const code = files.filter((f) => f.status !== "deleted" && !/(^|\/)(tests?|__tests__)\//.test(f.path) && !/\.test\.[jt]s$/.test(f.path));
  if (!code.length) return undefined;
  // 1. Traceback frame inside a changed file → nearest added line.
  if (fail.location) {
    const file = code.find((f) => fail.location!.path.endsWith(f.path));
    if (file) {
      const added = [...addedLines(file)];
      if (added.length) {
        const best = added.reduce((a, b) => (Math.abs(b - fail.location!.line) < Math.abs(a - fail.location!.line) ? b : a));
        return { path: file.path, line: best };
      }
    }
  }
  // 2. Test name mentions a module (test_cart → cart.py).
  const name = fail.name.toLowerCase();
  const byName = code.find((f) => {
    const stem = f.path.split("/").pop()!.replace(/\.[^.]+$/, "").toLowerCase();
    return stem.length > 2 && name.includes(stem);
  });
  const target = byName ?? (code.length === 1 ? code[0] : undefined);
  if (!target) return undefined;
  const first = [...addedLines(target)][0];
  return first ? { path: target.path, line: first } : undefined;
}

export async function baselineReview(files: DiffFile[], runner: ToolRunner, tracer: Tracer, readLine: (path: string, line: number) => string | undefined, opts: { runTests: boolean }): Promise<{ summary: string; findings: (Finding & { source: string })[] }> {
  const findings: (Finding & { source: string })[] = [];
  let testNote = "Tests were not run.";
  if (opts.runTests) {
    const head = await tracer.span("tool", "run_tests", { ref: "head" }, () => runner.execute("run_tests", "{}"), (x) => ({ output: x.text.slice(0, 1500) }), "baseline");
    const headRes = runner.testResults[runner.testResults.length - 1]?.summary;
    if (headRes && !headRes.passed) {
      await tracer.span("tool", "run_tests", { ref: "base" }, () => runner.execute("run_tests", JSON.stringify({ ref: "base" })), (x) => ({ output: x.text.slice(0, 1500) }), "baseline");
      const baseRes = runner.testResults[runner.testResults.length - 1]?.summary;
      const baseFailed = new Set((baseRes?.failures ?? []).map((f) => f.name));
      const regressions = headRes.failures.filter((f) => !baseFailed.has(f.name));
      testNote = regressions.length ? `${regressions.length} test(s) fail after this change but pass before it.` : "Tests fail, but they fail on the base branch too (pre-existing).";
      for (const fail of regressions.slice(0, 4)) {
        const at = blameFailure(files, fail);
        if (!at) continue;
        findings.push({
          path: at.path, line: at.line, severity: "high", category: "bug", confidence: 0.75,
          title: `Change breaks test ${fail.name.split(".").pop()}`,
          body: `\`${fail.name}\` passes on the base branch and fails with this change. Failure: ${fail.message || "see test output"}.`,
          evidence: `run_tests head=FAIL base=PASS for ${fail.name}`,
          source: "tests",
        });
      }
      if (head && !regressions.length && headRes.timedOut) testNote = "Tests timed out.";
    } else if (headRes) {
      testNote = `All tests pass (${headRes.counts.ran ?? headRes.counts.passed ?? "?"} run).`;
    }
  }
  findings.push(...lintAddedLines(files, readLine));
  return { summary: `Baseline review (no language model). ${testNote} ${findings.length} rule/test finding(s).`, findings };
}
