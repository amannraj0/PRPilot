#!/usr/bin/env node
/**
 * Review a branch of a local repository without GitHub:
 *
 *   npx tsx src/cli.ts review --repo ../my-project --base main [--head HEAD] [--mode single|planner|baseline] [--json out.json]
 */
import path from "node:path";
import { promises as fs } from "node:fs";
import { Workspace, git } from "./core/workspace.ts";
import { reviewPullRequest, ReviewMode } from "./core/review.ts";
import { createSandbox } from "./core/sandbox.ts";
import { createLLM } from "./core/llm/index.ts";
import { FileMemoryStore } from "./core/memory.ts";

const ICON: Record<string, string> = { critical: "🛑", high: "🔴", medium: "🟠", low: "🟡", nit: "⚪" };

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const arg = (n: string, d?: string) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : d; };
  if (cmd !== "review") {
    console.log("usage: prpilot review --repo <path> --base <ref> [--head <ref>] [--mode single|planner|baseline] [--json <file>] [--sandbox docker|process]");
    process.exit(cmd ? 1 : 0);
  }
  const repo = path.resolve(arg("repo", ".")!);
  const base = arg("base", "main")!;
  const head = arg("head", "HEAD")!;
  const baseSha = (await git(repo, ["merge-base", base, head])).stdout.trim();
  const headSha = (await git(repo, ["rev-parse", head])).stdout.trim();
  const llm = arg("mode") === "baseline" ? null : createLLM();
  const sandbox = await createSandbox(arg("sandbox"));
  const title = (await git(repo, ["log", "-1", "--format=%s", headSha])).stdout.trim();
  const memory = await new FileMemoryStore(path.join(repo, ".prpilot", "memory.json")).load(path.basename(repo));
  const r = await reviewPullRequest({ ws: new Workspace(repo, baseSha, headSha), pr: { repo: path.basename(repo), title }, llm, sandbox, mode: arg("mode") as ReviewMode | undefined, memory });
  console.log(`\n${r.summary}\n`);
  for (const f of r.findings) {
    console.log(`${ICON[f.severity]} ${f.path}:${f.line}  [${f.severity}/${f.category}] ${f.title}`);
    console.log(`   ${f.body.replace(/\n/g, "\n   ")}`);
    if (f.suggestion) console.log(`   suggestion:\n     ${f.suggestion.replace(/\n/g, "\n     ")}`);
  }
  console.log(`\n${r.findings.length} finding(s) · ${r.usage.steps} steps · ${r.usage.toolCalls} tool calls · $${r.usage.costUsd.toFixed(4)} · ${(r.durationMs / 1000).toFixed(1)}s · ${r.model} · sandbox=${r.sandbox}`);
  const out = arg("json");
  if (out) await fs.writeFile(out, JSON.stringify(r, null, 2));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
