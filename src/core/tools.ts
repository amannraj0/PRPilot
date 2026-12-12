/**
 * The agent's tools.
 *
 * Design rules:
 *  - Small, orthogonal tools with obvious names and tight JSON schemas.
 *  - Every result is bounded (lines, hits, characters) so one call cannot
 *    blow the context window or the token budget.
 *  - Errors are returned to the model as text it can act on, never thrown.
 *  - Identical calls are served from a cache (models often repeat themselves).
 */
import { DiffFile, renderDiffForModel } from "./diff.ts";
import { Workspace } from "./workspace.ts";
import { Sandbox, TestPlan, summariseTestOutput, TestSummary, SandboxLimits } from "./sandbox.ts";
import { reviewJsonSchema } from "./findings.ts";
import type { ToolSpec } from "./llm/types.ts";
import { Budget } from "./budget.ts";

export interface ToolContext {
  ws: Workspace;
  files: DiffFile[];
  sandbox: Sandbox;
  testPlan: TestPlan;
  budget: Budget;
  limits?: Partial<SandboxLimits>;
}

export const TOOL_SPECS: Record<string, ToolSpec> = {
  get_diff: {
    name: "get_diff",
    description: "Show the pull request diff with NEW-file line numbers in the left column. Pass `path` to see one file. Lines marked + were added, - were removed. Comment line numbers must come from this view.",
    parameters: { type: "object", properties: { path: { type: "string", description: "Optional file path to limit the diff to" } }, additionalProperties: false },
  },
  read_file: {
    name: "read_file",
    description: "Read a file from the PR head with line numbers. Reads at most 300 lines per call; use start_line/end_line to page. Use it to see the code around a change, callers, or definitions.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path relative to the repo root" },
        start_line: { type: "integer", minimum: 1, description: "First line to read (default 1)" },
        end_line: { type: "integer", minimum: 1, description: "Last line to read (inclusive)" },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  search_code: {
    name: "search_code",
    description: "Search the repository (like grep). Literal match by default; set regex=true for a regular expression. Use it to find callers of a changed function, other uses of a constant, or how a pattern is done elsewhere. Returns up to 40 hits as path:line: text.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text or regex to find" },
        regex: { type: "boolean" },
        path_glob: { type: "string", description: "Optional glob to restrict files, e.g. 'src/**/*.py'" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  list_files: {
    name: "list_files",
    description: "List files tracked in the repository, optionally under a directory. Use it to find tests and modules related to the change.",
    parameters: { type: "object", properties: { dir: { type: "string", description: "Directory relative to the repo root" } }, additionalProperties: false },
  },
  run_tests: {
    name: "run_tests",
    description: "Run the test suite in an isolated sandbox (no network, CPU/memory/time limits). Optional `target` narrows the run (a test file or module, e.g. 'tests/test_cart.py' or 'tests.test_cart'). Set ref='base' to run the same tests on the code BEFORE the PR, to check whether a failure is new. Returns pass/fail counts, failing tests with file:line, and the output tail. Limited to a few runs per review, so run the full suite first.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "Optional test file or module" },
        ref: { type: "string", enum: ["head", "base"], description: "Which version to test (default head)" },
      },
      additionalProperties: false,
    },
  },
  submit_review: {
    name: "submit_review",
    description: "Submit the final review. Call exactly once when done. Only include real problems introduced or exposed by this PR, each anchored to a line from get_diff. An empty findings list is a valid answer for a correct PR.",
    parameters: reviewJsonSchema(),
  },
};

export const READ_ONLY_TOOLS = ["get_diff", "read_file", "search_code", "list_files"];
export const ALL_TOOLS = [...READ_ONLY_TOOLS, "run_tests"];

function fmtTest(s: TestSummary, ref: string, target: string | undefined, isolation: string): string {
  const lines = [
    `ref=${ref}${target ? ` target=${target}` : ""} result=${s.timedOut ? "TIMEOUT" : s.passed ? "PASS" : "FAIL"} exit=${s.exitCode}`,
    `counts: ${JSON.stringify(s.counts)}`,
    `sandbox: ${isolation}`,
  ];
  if (s.failures.length) {
    lines.push("failures:");
    for (const f of s.failures) lines.push(`  - ${f.name}${f.location ? ` at ${f.location.path}:${f.location.line}` : ""}: ${f.message}`);
  }
  lines.push("--- output tail ---", s.tail.slice(-2000));
  return lines.join("\n");
}

const SAFE_TARGET = /^[A-Za-z0-9_./:\-[\] ]{1,200}$/;

export class ToolRunner {
  private cache = new Map<string, string>();
  readonly testResults: { ref: string; target?: string; summary: TestSummary }[] = [];

  constructor(private ctx: ToolContext) {}

  specs(names: string[]): ToolSpec[] {
    return names.map((n) => TOOL_SPECS[n]).filter(Boolean);
  }

  async execute(name: string, rawArgs: string): Promise<{ text: string; ok: boolean; cached?: boolean }> {
    let args: Record<string, any>;
    try {
      args = rawArgs?.trim() ? JSON.parse(rawArgs) : {};
      if (typeof args !== "object" || args === null || Array.isArray(args)) throw new Error("arguments must be a JSON object");
    } catch (e) {
      return { ok: false, text: `ERROR: could not parse arguments as JSON (${(e as Error).message}). Send a JSON object matching the tool schema.` };
    }
    const key = `${name}:${JSON.stringify(args)}`;
    const hit = this.cache.get(key);
    if (hit) return { ok: true, text: hit, cached: true };
    try {
      const text = await this.dispatch(name, args);
      if (name !== "run_tests") this.cache.set(key, text);
      return { ok: true, text };
    } catch (e) {
      return { ok: false, text: `ERROR: ${(e as Error).message}` };
    }
  }

  private async dispatch(name: string, a: Record<string, any>): Promise<string> {
    const { ws, files } = this.ctx;
    switch (name) {
      case "get_diff": {
        if (a.path && !files.some((f) => f.path === a.path)) {
          return `ERROR: ${a.path} is not changed in this PR. Changed files: ${files.map((f) => f.path).join(", ")}`;
        }
        return renderDiffForModel(files, { only: a.path, maxChars: 30_000 }) || "(empty diff)";
      }
      case "read_file": {
        if (typeof a.path !== "string") throw new Error("path is required");
        const r = await ws.readFile(a.path, a.start_line ?? 1, a.end_line);
        const more = r.end < r.total ? `\n… (${r.total - r.end} more lines; call again with start_line=${r.end + 1})` : "";
        return `${r.path} lines ${r.start}-${r.end} of ${r.total}\n${r.text}${more}`;
      }
      case "search_code": {
        if (typeof a.query !== "string" || !a.query) throw new Error("query is required");
        if (a.regex) { try { new RegExp(a.query); } catch (e) { throw new Error(`invalid regex: ${(e as Error).message}`); } }
        const r = await ws.search(a.query, { regex: !!a.regex, pathGlob: a.path_glob, maxResults: 40 });
        if (!r.hits.length) return `no matches for ${JSON.stringify(a.query)}`;
        return r.hits.map((h) => `${h.path}:${h.line}: ${h.text}`).join("\n") + (r.truncated ? "\n… (more matches; narrow with path_glob)" : "");
      }
      case "list_files": {
        const list = await ws.listFiles(a.dir ?? "", 400);
        if (!list.length) return `no files under ${a.dir ?? "/"}`;
        return list.join("\n") + (list.length >= 400 ? "\n… (truncated)" : "");
      }
      case "run_tests": {
        const b = this.ctx.budget;
        if (b.testRuns >= b.limits.maxTestRuns) return `ERROR: test-run limit reached (${b.limits.maxTestRuns}). Use the results you already have.`;
        const ref = a.ref === "base" ? "base" : "head";
        const target: string | undefined = a.target;
        if (target !== undefined && !SAFE_TARGET.test(target)) throw new Error("target may only contain letters, digits and ./_-:[] characters");
        const plan = this.ctx.testPlan;
        const cmd = target && plan.targetCommand ? plan.targetCommand.replace("{target}", target.replace(/\.py$/, "").replace(plan.language === "python" ? /\//g : /$^/, ".")) : plan.command;
        const dir = ref === "base" ? await ws.baseCheckout() : ws.root;
        b.testRuns++;
        const r = await this.ctx.sandbox.run(dir, cmd, { image: plan.image, limits: this.ctx.limits });
        const summary = summariseTestOutput(r);
        this.testResults.push({ ref, target, summary });
        return fmtTest(summary, ref, target, r.isolation);
      }
      default:
        throw new Error(`unknown tool ${name}. Available: ${Object.keys(TOOL_SPECS).join(", ")}`);
    }
  }
}
