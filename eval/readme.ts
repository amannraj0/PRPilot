/** Rewrite the results table between <!-- results:start --> and <!-- results:end --> in README.md. */
import { promises as fs } from "node:fs";

const LABEL: Record<string, string> = { baseline: "Baseline (tests + 11 lint rules, no AI)", single: "Single agent", planner: "Planner + reviewers" };
const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

const s = JSON.parse(await fs.readFile("eval/results/summary.json", "utf8"));
const rows = s.runs.map((r: any) => `| ${LABEL[r.mode] ?? r.mode} | ${r.mode === "baseline" ? "none" : r.model.split(":").pop()} | **${pct(r.catchRate)}** (${r.caught}/${r.bugCases}) | ${pct(r.catchRateTestDetectable)} | ${pct(r.catchRateReasoningOnly)} | ${pct(r.precision)} | ${r.fpPerPR.toFixed(2)} | ${pct(r.cleanAlarmRate)} | $${r.meanCostUsd.toFixed(4)} |`);
const table = [
  "| Reviewer | Model | Bugs caught | …that tests catch | …that tests miss | Precision | False positives per PR | Clean PRs flagged | Cost / PR |",
  "|---|---|---|---|---|---|---|---|---|",
  ...rows,
  "",
  `<sub>Generated from [eval/results](eval/results) on ${s.generatedAt.slice(0, 10)}. Re-run with the Eval workflow or \`npm run eval\`.</sub>`,
].join("\n");
const md = await fs.readFile("README.md", "utf8");
await fs.writeFile("README.md", md.replace(/<!-- results:start -->[\s\S]*<!-- results:end -->/, `<!-- results:start -->\n${table}\n<!-- results:end -->`));
console.log(table);
