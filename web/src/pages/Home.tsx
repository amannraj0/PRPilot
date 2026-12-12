import { motion } from "motion/react";
import { useState } from "react";
import { useApi, useEval } from "../lib/api";
import type { Review } from "../lib/types";
import { Link } from "../lib/router";
import { MODE_LABEL, pct, usd } from "../lib/format";
import { ReviewReplay } from "../components/ReviewReplay";
import { CatchChart } from "../components/Charts";
import { Button, Section, Spinner } from "../components/ui";
import { REPO_URL } from "../components/Shell";

function pickHero(list: Review[]): Review | undefined {
  const good = list.filter((r) => r.caught && (r.trace?.filter((s) => s.kind === "tool").length ?? 0) >= 2);
  return good.find((r) => r.id === "demo-tb-05") ?? good[0] ?? list[0];
}

export function Home() {
  const ev = useEval();
  const demo = useApi<Review[]>("/api/demo-full");
  const runs = ev.data?.runs ?? [];
  const best = [...runs].filter((r) => r.mode !== "baseline").sort((a, b) => b.catchRate - a.catchRate)[0];
  const base = runs.find((r) => r.mode === "baseline");
  const hero = demo.data ? pickHero(demo.data) : undefined;

  return (
    <>
      {/* ------------------------------------------------------------ hero */}
      <div className="relative overflow-hidden">
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-14 sm:px-8 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:items-center lg:pt-20">
          <div>
            <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="display text-[38px] sm:text-[56px]">
              Code review that reads the code, runs the tests and shows its work.
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }} className="mt-6 max-w-xl text-[17.5px] leading-relaxed text-mist">
              PR Pilot is a GitHub App. When someone opens a pull request, an AI agent reads the change, looks around the repository, runs the test suite in a locked-down sandbox and leaves comments on the exact lines that are wrong.
            </motion.p>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.25 }} className="mt-8 flex flex-wrap gap-3">
              <Link to="/setup" className="inline-flex items-center gap-2 rounded-lg bg-signal px-4 py-2.5 text-[14.5px] font-semibold text-ink transition-colors hover:bg-[#ffc766]">Install on GitHub</Link>
              <Link to="/reviews" className="inline-flex items-center gap-2 rounded-lg border border-rule px-4 py-2.5 text-[14.5px] transition-colors hover:border-mist/60 hover:bg-deck">See real reviews</Link>
            </motion.div>
            {best && base && (
              <p className="mt-8 max-w-md text-[14px] leading-relaxed text-mist">
                On a benchmark of 36 pull requests, the agent caught <span className="font-semibold text-paper">{best.caught} of {best.bugCases}</span> planted bugs, against {base.caught} for tests and lint rules alone, at about <span className="text-paper">{usd(best.meanCostUsd)}</span> per review. <Link to="/benchmark" className="text-sky hover:underline">How we measured</Link>
              </p>
            )}
          </div>
          <motion.div className="min-w-0" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.15, ease: [0.2, 0.7, 0.2, 1] }}>
            {hero ? <ReviewReplay review={hero} /> : <div className="flex h-[440px] items-center justify-center rounded-2xl border border-rule bg-deck/60"><Spinner /></div>}
          </motion.div>
        </div>
      </div>

      <Pipeline />
      <Tools />
      <Safety />

      <Section id="results" title="Does it actually find bugs? We measured it." lead="We wrote 36 realistic pull requests against three small projects (two in Python, one in TypeScript). Thirty of them hide one bug each, the kind a tired reviewer misses: a > that should be >=, a missing lock, a shared default value, a signature that is never checked. Six are correct and should get no complaints.">
        {runs.length ? (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
            <CatchChart runs={runs} />
            <div className="space-y-4">
              {runs.map((r) => (
                <div key={r.mode} className="border-b border-rule pb-4">
                  <p className="font-medium">{MODE_LABEL[r.mode]}</p>
                  <p className="mt-1 text-[14px] text-mist">
                    {pct(r.catchRate)} caught · {pct(r.precision)} of comments were real bugs · {pct(r.cleanAlarmRate)} of clean PRs flagged · {usd(r.meanCostUsd)} per PR
                  </p>
                </div>
              ))}
              <Link to="/benchmark" className="inline-block text-[14.5px] text-sky hover:underline">Every case, every reviewer</Link>
            </div>
          </div>
        ) : <Spinner />}
      </Section>

      <Memory />

      <section className="mx-auto max-w-6xl px-5 pt-8 sm:px-8">
        <div className="rounded-2xl border border-rule bg-deck/60 px-6 py-12 sm:px-12">
          <h2 className="display max-w-2xl text-[34px] sm:text-[42px]">Try it on your own repository.</h2>
          <p className="mt-4 max-w-xl text-[16.5px] text-mist">Install the app on a repo, open a pull request, and the review arrives as ordinary GitHub comments a minute later. You can also run it locally from the command line or plug its tools into any MCP client.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/setup" className="inline-flex items-center gap-2 rounded-lg bg-signal px-4 py-2.5 text-[14.5px] font-semibold text-ink hover:bg-[#ffc766]">Install on GitHub</Link>
            <Button href={`${REPO_URL}#run-it-yourself`} kind="ghost" external>Run it yourself</Button>
          </div>
        </div>
      </section>
    </>
  );
}

/* ---------------------------------------------------------------- pipeline */

const STAGES = [
  { name: "Webhook", plain: "GitHub tells PR Pilot a pull request was opened.", tech: "A Vercel function checks the HMAC signature (X-Hub-Signature-256), ignores drafts and its own comments, records the delivery id so GitHub retries are not reviewed twice, and answers within GitHub's 10-second limit." },
  { name: "Queue", plain: "The job waits in line so nothing is lost.", tech: "Jobs go into PostgreSQL (or Redis locally). Workers claim them with SELECT … FOR UPDATE SKIP LOCKED, retry failures with exponential backoff and give up after three attempts." },
  { name: "Agent loop", plain: "An AI model investigates the change with tools.", tech: "A hand-written loop: the model calls get_diff, read_file, search_code, list_files and run_tests until it calls submit_review. Every step is charged against step, token, cost and tool-call budgets." },
  { name: "Sandbox", plain: "Tests run in a sealed box with no internet.", tech: "docker run --network none --cpus 1 --memory 768m --pids-limit 256 --cap-drop ALL, on a throwaway copy of the checkout, killed from outside at the time limit." },
  { name: "Rank", plain: "Duplicates are merged and weak guesses dropped.", tech: "Findings must match a JSON schema. They are snapped onto diff lines, deduplicated, filtered by confidence and the repo's ignore list and past false positives, and ranked by severity × confidence." },
  { name: "Comment", plain: "The review appears on the lines that matter.", tech: "One GitHub review with inline comments and suggested fixes, a summary with test results and cost, and a check run. A trace of every step is stored for the dashboard." },
];

function Pipeline() {
  const [i, setI] = useState(2);
  return (
    <Section id="how" title="What happens when a pull request opens" lead="Six steps, about a minute end to end. Pick a step to see what it does in plain words and how it is built.">
      <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6" role="tablist" aria-label="Review pipeline">
        {STAGES.map((s, k) => (
          <li key={s.name} className="relative">
            <button type="button" role="tab" aria-selected={i === k} onClick={() => setI(k)} className={`w-full rounded-lg border px-3 py-3 text-left transition-colors ${i === k ? "border-signal/70 bg-signal/10" : "border-rule hover:border-mist/50"}`}>
              <span className="text-[12px] text-mist tabular">{k + 1}</span>
              <span className="mt-0.5 block font-semibold">{s.name}</span>
            </button>
            {k < STAGES.length - 1 && <span className="absolute -right-2 top-1/2 hidden h-px w-2 bg-rule lg:block" aria-hidden="true" />}
          </li>
        ))}
      </ol>
      <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="mt-5 grid gap-6 rounded-xl border border-rule bg-deck/50 p-6 md:grid-cols-2" role="tabpanel">
        <div>
          <p className="text-[13px] text-mist">In plain words</p>
          <p className="mt-1 text-[19px] leading-snug">{STAGES[i].plain}</p>
        </div>
        <div>
          <p className="text-[13px] text-mist">How it works</p>
          <p className="mt-1 text-[14.5px] leading-relaxed text-paper/85">{STAGES[i].tech}</p>
        </div>
      </motion.div>
    </Section>
  );
}

/* ---------------------------------------------------------------- tools */

const TOOLS = [
  ["get_diff", "See what changed, with the line numbers comments must use.", "one file or all, 30k chars max"],
  ["read_file", "Read the code around a change, its callers and definitions.", "300 lines per call, no paths outside the repo"],
  ["search_code", "Find every place a changed function or constant is used.", "40 hits, literal or regex"],
  ["list_files", "Find the tests and modules related to the change.", "400 files"],
  ["run_tests", "Run the suite, or one test file, on the new code or the old code.", "3 runs per review, sandboxed"],
];

function Tools() {
  return (
    <Section id="tools" title="Five small tools and one way out" lead="The agent can only act through these tools. Each one is narrow, has a strict input schema and caps how much it returns, so a single call cannot flood the model or the bill. The review ends only when the model calls submit_review with JSON that passes validation.">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <table className="w-full text-left text-[14px]">
          <thead className="text-[12.5px] text-mist">
            <tr className="border-b border-rule"><th className="py-2 pr-4 font-medium">Tool</th><th className="py-2 pr-4 font-medium">Used to</th><th className="hidden py-2 font-medium sm:table-cell">Limit</th></tr>
          </thead>
          <tbody>
            {TOOLS.map(([n, d, l]) => (
              <tr key={n} className="border-b border-rule/60 align-top">
                <td className="py-3 pr-4 font-mono text-[13px] text-signal">{n}</td>
                <td className="py-3 pr-4 text-paper/90">{d}</td>
                <td className="hidden py-3 text-[13px] text-mist sm:table-cell">{l}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div>
          <p className="mb-2 text-[13px] text-mist">What the model must return (abridged JSON Schema)</p>
          <pre className="code scroll-thin overflow-x-auto rounded-xl border border-rule bg-[#0a1220] p-4 text-paper/85">{`submit_review({
  "summary": "Adds priority 0 for someday tasks …",
  "findings": [{
    "path": "src/tasks.ts",
    "line": 41,                  // must be a line in the diff
    "severity": "high",          // critical | high | medium | low | nit
    "category": "bug",
    "title": "|| turns priority 0 into 3",
    "body": "input.priority || 3 treats 0 as missing …",
    "suggestion": "const priority = input.priority ?? 3;",
    "confidence": 0.9,
    "evidence": "run_tests head=FAIL base=PASS"
  }]
})`}</pre>
        </div>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------- safety */

function Safety() {
  const flags = [
    ["--network none", "no internet: the code under test cannot download anything or leak secrets"],
    ["--cpus 1 --memory 768m", "a runaway loop cannot take the machine down"],
    ["--pids-limit 256", "no fork bombs"],
    ["--cap-drop ALL --security-opt no-new-privileges", "no root powers inside the box"],
    ["throwaway copy + outside timer", "tests cannot change the code the agent reads, and hung tests are killed"],
  ];
  const budgets = [["model steps", "10"], ["tool calls", "24"], ["input tokens", "250k"], ["cost", "$0.10"], ["test runs", "3"]];
  return (
    <Section id="safety" title="A pull request is a stranger's code" lead="Running someone's tests means running their program. PR Pilot treats every run as hostile, and treats the model's spending the same way: hard limits, checked before every step.">
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <p className="text-[13px] text-mist">Every test run</p>
          <ul className="mt-3 divide-y divide-rule/70 border-y border-rule/70">
            {flags.map(([f, d]) => (
              <li key={f} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] sm:gap-4">
                <code className="font-mono text-[12.5px] text-signal">{f}</code>
                <span className="text-[14px] text-paper/85">{d}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-[13px] text-mist">Every review (defaults; configurable)</p>
          <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-rule bg-rule sm:grid-cols-3">
            {budgets.map(([k, v]) => (
              <div key={k} className="bg-deck px-4 py-4">
                <dd className="display text-[30px] tabular">{v}</dd>
                <dt className="mt-1 text-[13px] text-mist">{k}</dt>
              </div>
            ))}
            <div className="bg-deck px-4 py-4 text-[13px] leading-snug text-mist">Near a limit, the agent is told to submit what it has. At the limit, it stops.</div>
          </dl>
        </div>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------- memory */

function Memory() {
  return (
    <Section id="memory" title="It learns how your team works" lead="Teams can write their conventions in a small config file, or teach PR Pilot from the pull request itself. A finding marked as a false positive is never raised again in that repository.">
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <p className="mb-2 text-[13px] text-mist">.prpilot.yml in your repo</p>
          <pre className="code rounded-xl border border-rule bg-[#0a1220] p-4 text-paper/85">{`test_command: python -m pytest -q
ignore: ["docs/**", "migrations/**"]
conventions:
  - Money is integer paise, never float
  - Every public endpoint checks permissions
min_confidence: 0.6
mode: planner        # or single, baseline`}</pre>
        </div>
        <div>
          <p className="mb-2 text-[13px] text-mist">Replies on the pull request</p>
          <div className="space-y-2 rounded-xl border border-rule bg-deck/60 p-4 text-[14px]">
            <p><span className="font-semibold">asha</span> <span className="text-mist">replied</span> <code className="font-mono text-[12.5px] text-signal">@prpilot false positive: validated upstream</code></p>
            <p className="pl-4 text-mist">PR Pilot: Thanks @asha. I marked this as a false positive and will not raise it again in this repository.</p>
            <p className="pt-2"><span className="font-semibold">ravi</span> <span className="text-mist">replied</span> <code className="font-mono text-[12.5px] text-signal">@prpilot remember: dates are stored in UTC</code></p>
            <p className="pl-4 text-mist">PR Pilot: Noted. I will apply this convention to future reviews.</p>
            <p className="pt-2"><span className="font-semibold">dev</span> <span className="text-mist">commented</span> <code className="font-mono text-[12.5px] text-signal">@prpilot review planner</code></p>
            <p className="pl-4 text-mist">Re-runs the review with the planner + reviewers setup.</p>
          </div>
        </div>
      </div>
    </Section>
  );
}
