/**
 * Build eval/results/showcase.json: a handful of real benchmark reviews (with
 * full traces) that the website shows as demo reviews when no live database
 * is configured. Prefers the strongest reviewer that has been run.
 */
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = path.join(HERE, "results");
const PICK = ["sc-09", "rk-04", "tb-05", "sc-07", "tb-08", "rk-09", "sc-c1", "tb-06"];

async function main() {
  const mode = ["planner", "single", "baseline"].find((m) => existsSync(path.join(R, `${m}.traces.json.txt`)));
  if (!mode) throw new Error("run the eval first");
  const traces = JSON.parse(await fs.readFile(path.join(R, `${mode}.traces.json.txt`), "utf8"));
  const summary = JSON.parse(await fs.readFile(path.join(R, `${mode}.json`), "utf8"));
  const index = JSON.parse(await fs.readFile(path.join(HERE, "cases", "index.json"), "utf8"));
  const out = [];
  for (const id of PICK) {
    const t = traces[id];
    const c = index.find((x: { id: string }) => x.id === id);
    if (!t || !c) continue;
    const score = summary.scores.find((s: { id: string }) => s.id === id);
    out.push({
      id: `demo-${id}`,
      demo: true,
      repo: `prpilot-benchmark/${c.repo}`,
      pr_number: PICK.indexOf(id) + 1,
      head_sha: "benchmark",
      title: c.title,
      author: "benchmark",
      trigger: "eval",
      mode: t.mode,
      model: t.model,
      status: "done",
      summary: t.summary,
      findings: t.findings,
      dropped: t.dropped,
      tests: t.tests,
      usage: t.usage,
      diff: t.diff,
      duration_ms: t.durationMs,
      review_url: null,
      error: null,
      created_at: summary.startedAt,
      groundTruth: c.bug,
      caught: score?.caught ?? null,
      diffText: await fs.readFile(path.join(HERE, "cases", id, "pr.diff"), "utf8"),
      trace: t.trace,
    });
  }
  await fs.writeFile(path.join(R, "showcase.json"), JSON.stringify(out) + "\n");
  console.log(`showcase: ${out.length} reviews from the ${mode} run`);
}

main().catch((e) => { console.error(e); process.exit(1); });
