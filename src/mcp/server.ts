/**
 * MCP server: exposes PR Pilot's review tools to any MCP client (Claude
 * Desktop, Claude Code, Cursor, …), so another agent can review a local
 * branch with the same sandboxed tools.
 *
 *   PRPILOT_REPO=/path/to/repo PRPILOT_BASE=main npx tsx src/mcp/server.ts
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import path from "node:path";
import { Workspace, git } from "../core/workspace.ts";
import { parseUnifiedDiff } from "../core/diff.ts";
import { ToolRunner } from "../core/tools.ts";
import { createSandbox, detectTestPlan } from "../core/sandbox.ts";
import { Budget, DEFAULT_BUDGET } from "../core/budget.ts";
import { reviewPullRequest } from "../core/review.ts";
import { createLLM } from "../core/llm/index.ts";

async function setup(repoArg?: string, baseArg?: string) {
  const repo = path.resolve(repoArg ?? process.env.PRPILOT_REPO ?? process.cwd());
  const base = baseArg ?? process.env.PRPILOT_BASE ?? "main";
  const baseSha = (await git(repo, ["merge-base", base, "HEAD"])).stdout.trim();
  const ws = new Workspace(repo, baseSha, "HEAD");
  const files = parseUnifiedDiff(await ws.diff());
  const runner = new ToolRunner({ ws, files, sandbox: await createSandbox(undefined), testPlan: await detectTestPlan(repo), budget: new Budget({ ...DEFAULT_BUDGET, maxTestRuns: 20 }) });
  return { repo, ws, runner };
}

export async function startMcp() {
  let ctx = await setup();
  const server = new McpServer({ name: "prpilot", version: "1.0.0" });
  const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
  const run = async (name: string, args: unknown) => text((await ctx.runner.execute(name, JSON.stringify(args ?? {}))).text);

  server.registerTool("use_repo", { description: "Point PR Pilot at a local git repository and base branch.", inputSchema: { repo: z.string(), base: z.string().default("main") } }, async ({ repo, base }) => {
    ctx = await setup(repo, base);
    return text(`Reviewing ${ctx.repo} against ${base}.`);
  });
  server.registerTool("get_diff", { description: "The branch diff with new-file line numbers.", inputSchema: { path: z.string().optional() } }, (a) => run("get_diff", a));
  server.registerTool("read_file", { description: "Read a file with line numbers (max 300 lines per call).", inputSchema: { path: z.string(), start_line: z.number().int().optional(), end_line: z.number().int().optional() } }, (a) => run("read_file", a));
  server.registerTool("search_code", { description: "Search the repository (literal or regex).", inputSchema: { query: z.string(), regex: z.boolean().optional(), path_glob: z.string().optional() } }, (a) => run("search_code", a));
  server.registerTool("list_files", { description: "List tracked files.", inputSchema: { dir: z.string().optional() } }, (a) => run("list_files", a));
  server.registerTool("run_tests", { description: "Run tests in a sandbox with no network and CPU/memory/time limits. ref=base runs them on the base branch.", inputSchema: { target: z.string().optional(), ref: z.enum(["head", "base"]).optional() } }, (a) => run("run_tests", a));
  server.registerTool("review_branch", { description: "Run the full PR Pilot review (needs a model API key in the environment, otherwise the baseline reviewer runs).", inputSchema: { mode: z.enum(["single", "planner", "baseline"]).optional() } }, async ({ mode }) => {
    const r = await reviewPullRequest({ ws: ctx.ws, pr: { repo: path.basename(ctx.repo), title: "local branch" }, llm: createLLM(), sandbox: await createSandbox(undefined), mode });
    return text(JSON.stringify({ summary: r.summary, findings: r.findings.map(({ score, mergedFrom, ...f }) => f), usage: r.usage }, null, 2));
  });

  await server.connect(new StdioServerTransport());
}

startMcp().catch((e) => { console.error(e); process.exit(1); });
