import { useState } from "react";
import { useEval } from "../lib/api";
import { MODE_LABEL, pct, secs, usd } from "../lib/format";
import { CaseMatrix, CatchChart } from "../components/Charts";
import { Spinner } from "../components/ui";
import { REPO_URL } from "../components/Shell";

export function Benchmark() {
  const { data, loading, error } = useEval();
  const [pick, setPick] = useState<string | null>(null);
  if (loading) return <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8"><Spinner /></div>;
  if (error || !data) return <div className="mx-auto max-w-6xl px-5 py-16 text-del sm:px-8">{error}</div>;
  const { runs, cases } = data;
  const c = pick ? cases.find((x) => x.id === pick) : null;
  return (
    <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
      <h1 className="display max-w-3xl text-[40px] sm:text-[52px]">The benchmark</h1>
      <p className="mt-4 max-w-2xl text-[16.5px] leading-relaxed text-mist">
        36 pull requests against three small but real projects: a checkout library and a rate-limiting toolkit in Python, and a task tracker in TypeScript. Each project has its own test suite. 30 PRs hide exactly one bug; 6 are correct. Every reviewer runs on the same PRs with the same sandbox, and is scored automatically.
      </p>

      <div className="mt-10 overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-[14px]">
          <thead className="text-[12.5px] text-mist">
            <tr className="border-b border-rule">
              <th className="py-2 pr-4 font-medium">Reviewer</th>
              <th className="py-2 pr-4 font-medium">Bugs caught</th>
              <th className="py-2 pr-4 font-medium">Precision</th>
              <th className="py-2 pr-4 font-medium">False positives / PR</th>
              <th className="py-2 pr-4 font-medium">Clean PRs flagged</th>
              <th className="py-2 pr-4 font-medium">Cost / PR</th>
              <th className="py-2 pr-4 font-medium">Steps / PR</th>
              <th className="py-2 font-medium">Time / PR</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {runs.map((r) => (
              <tr key={r.mode} className="border-b border-rule/60">
                <td className="py-3 pr-4"><span className="font-medium">{MODE_LABEL[r.mode]}</span><br /><span className="text-[12.5px] text-mist">{r.model}</span></td>
                <td className="py-3 pr-4"><span className="text-[18px] font-semibold">{pct(r.catchRate)}</span> <span className="text-mist">{r.caught}/{r.bugCases}</span></td>
                <td className="py-3 pr-4">{pct(r.precision)}</td>
                <td className="py-3 pr-4">{r.fpPerPR.toFixed(2)}</td>
                <td className="py-3 pr-4">{pct(r.cleanAlarmRate)}</td>
                <td className="py-3 pr-4">{usd(r.meanCostUsd)}</td>
                <td className="py-3 pr-4">{r.meanSteps}</td>
                <td className="py-3">{secs(r.meanDurationMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        <CatchChart runs={runs} />
        <div className="text-[15px] leading-relaxed text-mist">
          <h2 className="text-[18px] font-semibold text-paper">How to read this</h2>
          <p className="mt-3">About half of the planted bugs break an existing test. A reviewer that just runs the tests and maps failures back to changed lines (the baseline) catches most of those. The other half pass every test: the code is wrong, but nothing checks it. Those are the bugs that need someone to read and reason about the change.</p>
          <p className="mt-3">The baseline also applies eleven lint-style rules (bare except, SQL built with f-strings, <code className="font-mono text-[13px]">forEach(async …)</code> and so on). It needs no API key and costs nothing, so it is the bar the agent has to clear.</p>
          <p className="mt-3"><span className="text-paper">Caught</span> means a comment on the bug's file within three lines of it. <span className="text-paper">False positive</span> means any other comment above nit level. Nits are not counted either way.</p>
        </div>
      </div>

      <h2 className="mt-16 text-[22px] font-semibold">Every case</h2>
      <p className="mt-1 text-[14px] text-mist">Hover a cell to see the planted bug; select a column to read the PR.</p>
      <div className="mt-5"><CaseMatrix runs={runs} cases={cases} onPick={setPick} /></div>
      {c && (
        <div className="mt-6 rounded-xl border border-rule bg-deck/50 p-5">
          <p className="font-mono text-[13px] text-mist">{c.id} · {c.repo}</p>
          <p className="mt-1 text-[17px] font-semibold">{c.title}</p>
          <p className="mt-1 text-[14px] text-mist">{c.body}</p>
          {c.bug ? <p className="mt-3 text-[14px]"><span className="text-signal">Planted bug</span> at <span className="font-mono text-[13px]">{c.bug.file}:{c.bug.line}</span> ({c.bug.severity} {c.bug.category}): {c.bug.explain}</p> : <p className="mt-3 text-[14px] text-add">Clean PR: the right answer is no comments.</p>}
          <a className="mt-3 inline-block text-[14px] text-sky hover:underline" href={`${REPO_URL}/blob/main/eval/cases/${c.id}/pr.diff`} target="_blank" rel="noreferrer">View the diff on GitHub</a>
        </div>
      )}

      <div className="mt-16 rounded-xl border border-rule p-6 text-[14.5px] text-mist">
        <h2 className="text-[18px] font-semibold text-paper">Reproduce it</h2>
        <pre className="code mt-3 overflow-x-auto rounded-lg bg-[#0a1220] p-4 text-paper/85">{`git clone ${REPO_URL} && cd PRPilot && npm ci
npm run eval -- --mode baseline                 # no API key needed
GEMINI_API_KEY=… npm run eval -- --mode single  # the agent
GEMINI_API_KEY=… npm run eval -- --mode planner # planner + reviewers`}</pre>
        <p className="mt-3">The Eval workflow in GitHub Actions runs all three with the Docker sandbox and commits the results that this page shows.</p>
      </div>
    </div>
  );
}
