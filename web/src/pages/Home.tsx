import { motion } from "motion/react";
import { useApi, useEval } from "../lib/api";
import type { EvalRun, Review } from "../lib/types";
import { Link } from "../lib/router";
import { pct, usd } from "../lib/format";
import { ReviewReplay } from "../components/ReviewReplay";
import { CatchChart } from "../components/Charts";
import { Architecture } from "../components/Architecture";
import { Bento } from "../components/Bento";
import { CountUp, EASE, Magnetic, Reveal, WordReveal } from "../components/fx";
import { GitHubIcon, Spinner } from "../components/ui";
import { REPO_URL } from "../components/Shell";

function pickHero(list: Review[]): Review | undefined {
  const good = list.filter((r) => r.caught && (r.trace?.filter((s) => s.kind === "tool").length ?? 0) >= 2);
  return good.find((r) => r.id === "demo-tb-05") ?? good[0] ?? list[0];
}

function Heading({ kicker, title, lead }: { kicker?: string; title: string; lead?: string }) {
  return (
    <Reveal className="max-w-3xl">
      {kicker && <p className="mb-3 text-[14px] font-medium text-signal">{kicker}</p>}
      <h2 className="display text-[36px] sm:text-[50px]">{title}</h2>
      {lead && <p className="mt-5 text-[17px] leading-relaxed text-mist">{lead}</p>}
    </Reveal>
  );
}

export function Home() {
  const ev = useEval();
  const demo = useApi<Review[]>("/api/demo-full");
  const runs = ev.data?.runs ?? [];
  // feature the reviewer the GitHub App runs by default; fall back to the best AI run
  const agent = runs.find((r) => r.mode === "single") ?? [...runs].filter((r) => r.mode !== "baseline").sort((a, b) => b.catchRate - a.catchRate)[0];
  const base = runs.find((r) => r.mode === "baseline");
  const hero = demo.data ? pickHero(demo.data) : undefined;

  return (
    <>
      <section className="relative overflow-hidden">
        <div className="aurora" aria-hidden="true"><span /><span /><span /></div>
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto max-w-6xl px-5 pb-10 pt-16 text-center sm:px-8 lg:pt-24">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }}>
            <Link to="/reviews" className="inline-flex items-center gap-2.5 rounded-full border border-rule bg-deck/70 py-1.5 pl-2.5 pr-4 text-[13.5px] text-mist backdrop-blur transition-colors hover:border-mist/50 hover:text-paper">
              <span className="pulse-dot size-2 rounded-full bg-add" />
              <span>Live GitHub App{agent ? `, caught ${agent.caught} of ${agent.bugCases} planted bugs` : ""}</span>
              <span className="text-paper">See reviews</span>
            </Link>
          </motion.div>
          <h1 className="display mx-auto mt-8 max-w-5xl text-[44px] sm:text-[72px] lg:text-[84px]">
            <WordReveal text="Code review that reads the code," />{" "}
            <span className="sheen"><WordReveal text="runs the tests" delay={0.35} /></span>{" "}
            <WordReveal text="and shows its work." delay={0.5} />
          </h1>
          <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.7, ease: EASE }} className="mx-auto mt-7 max-w-2xl text-[18px] leading-relaxed text-mist">
            PR Pilot is a GitHub App. When a pull request opens, an AI agent reads the change, explores the repository with tools, runs the test suite in a locked-down sandbox and comments on the exact lines that are wrong.
          </motion.p>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }} className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Magnetic>
              <Link to="/setup" className="inline-flex items-center gap-2 rounded-xl bg-signal px-5 py-3 text-[15px] font-semibold text-ink shadow-[0_10px_40px_-10px_rgba(245,181,68,0.7)] transition-colors hover:bg-[#ffc766]">Install on GitHub</Link>
            </Magnetic>
            <Link to="/benchmark" className="inline-flex items-center gap-2 rounded-xl border border-rule bg-deck/60 px-5 py-3 text-[15px] backdrop-blur transition-colors hover:border-mist/60">See the benchmark</Link>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-[15px] text-mist transition-colors hover:text-paper"><GitHubIcon /> Source</a>
          </motion.div>
        </div>
        <motion.div initial={{ opacity: 0, y: 40, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 1, delay: 0.5, ease: EASE }} className="relative mx-auto max-w-6xl px-5 pb-6 sm:px-8">
          <div className="glow-halo" aria-hidden="true" />
          <div className="glow-border rounded-2xl">
            {hero ? <ReviewReplay review={hero} /> : <div className="flex h-[460px] items-center justify-center rounded-2xl border border-rule bg-deck/60"><Spinner /></div>}
          </div>
          <p className="mt-4 text-center text-[13px] text-faint">A recorded benchmark run, replayed: every step the agent took, then the comment it posted.</p>
        </motion.div>
      </section>

      {agent && base && <Numbers agent={agent} base={base} />}
      <Stack />

      <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-5 pt-28 sm:px-8">
        <Heading kicker="How it works" title="Follow one review through the system." lead="Six stages, about a minute end to end. Scroll and the diagram follows along as the data moves from GitHub to the sandbox and back. Each stage is described in plain words first, then how it is built." />
        <div className="mt-6"><Architecture /></div>
        <Tools />
      </section>

      {agent && base && <Versus agent={agent} base={base} />}

      <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 pt-32 sm:px-8">
        <Heading kicker="Engineering" title="Built like production software, not a demo." lead="The interesting part of an agent is everything around the model: what it may touch, what it may spend, and how you know it worked." />
        <div className="mt-12"><Bento /></div>
      </section>

      <section id="results" className="mx-auto max-w-6xl scroll-mt-20 px-5 pt-32 sm:px-8">
        <Heading kicker="Evaluation" title="Measured on 36 pull requests with known answers." lead="Three small projects with their own tests: a checkout library and a rate-limit toolkit in Python, a task tracker in TypeScript. Thirty PRs hide one bug each. Six are correct and should get no comments." />
        <Reveal className="mt-12">{runs.length ? <CatchChart runs={runs} /> : <Spinner />}</Reveal>
        <Reveal className="mt-6"><Link to="/benchmark" className="text-[15px] text-sky hover:underline">Every case, every reviewer, and how to reproduce it</Link></Reveal>
      </section>

      <section className="mx-auto max-w-6xl px-5 pt-32 sm:px-8">
        <Reveal>
          <div className="glow-border rounded-3xl">
            <div className="relative overflow-hidden rounded-3xl border border-rule bg-deck/80 px-6 py-16 text-center sm:px-12">
              <div className="aurora opacity-60" aria-hidden="true"><span /><span /><span /></div>
              <h2 className="display relative mx-auto max-w-3xl text-[38px] sm:text-[54px]">Put a reviewer on every pull request.</h2>
              <p className="relative mx-auto mt-5 max-w-xl text-[17px] text-mist">Install the app on a repository, open a pull request, and the review arrives as ordinary GitHub comments about a minute later.</p>
              <div className="relative mt-9 flex flex-wrap justify-center gap-3">
                <Magnetic><Link to="/setup" className="inline-flex rounded-xl bg-signal px-5 py-3 text-[15px] font-semibold text-ink hover:bg-[#ffc766]">Install on GitHub</Link></Magnetic>
                <a href="https://github.com/amannraj0/prpilot-demo/pulls?q=is%3Apr" target="_blank" rel="noreferrer" className="inline-flex rounded-xl border border-rule bg-deck/60 px-5 py-3 text-[15px] hover:border-mist/60">See it on real PRs</a>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </>
  );
}

function Numbers({ agent, base }: { agent: EvalRun; base: EvalRun }) {
  const items = [
    { v: agent.catchRate * 100, f: (n: number) => `${Math.round(n)}%`, label: "of planted bugs caught", note: `${base.caught}/${base.bugCases} for tests + lint alone` },
    { v: agent.precision * 100, f: (n: number) => `${Math.round(n)}%`, label: "of comments were real bugs", note: "precision" },
    { v: agent.cleanAlarmRate * 100, f: (n: number) => `${Math.round(n)}%`, label: "of correct PRs flagged", note: agent.cleanAlarmRate === 0 ? "no false alarms on clean PRs" : `${Math.round(agent.cleanAlarmRate * agent.cleanCases)} of ${agent.cleanCases} clean PRs` },
    { v: agent.meanCostUsd * 1000, f: (n: number) => `$${(n / 1000).toFixed(3)}`, label: "average cost per review", note: `${agent.meanSteps} model steps on average` },
  ];
  return (
    <section className="mx-auto max-w-6xl px-5 pt-16 sm:px-8">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-rule bg-rule lg:grid-cols-4">
        {items.map((it, i) => (
          <Reveal key={it.label} delay={i * 0.08} className="bg-deck/90 px-6 py-7">
            <div className="display text-[44px] sm:text-[52px]"><CountUp to={it.v} format={it.f} /></div>
            <p className="mt-2 text-[14.5px] text-paper/90">{it.label}</p>
            <p className="mt-0.5 text-[12.5px] text-faint">{it.note}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Stack() {
  const items = ["TypeScript", "Node 22", "Docker sandbox", "PostgreSQL SKIP LOCKED queue", "Redis", "GitHub App + webhooks", "GitHub Actions workers", "Gemini, OpenAI, Anthropic", "JSON Schema (zod)", "Model Context Protocol", "React 19", "Tailwind 4", "Motion", "Vercel", "Vitest"];
  const row = [...items, ...items];
  return (
    <div className="marquee mt-14 overflow-hidden py-2" aria-label="Technology used">
      <div className="marquee-track">
        {row.map((t, i) => <span key={i} className="whitespace-nowrap text-[15px] text-faint" aria-hidden={i >= items.length}>{t}</span>)}
      </div>
    </div>
  );
}

function Tools() {
  const tools = [
    ["get_diff", "the change, with line numbers", "30k chars"],
    ["read_file", "code around it", "300 lines"],
    ["search_code", "every caller", "40 hits"],
    ["list_files", "related tests", "400 files"],
    ["run_tests", "on new or old code", "3 runs, sandboxed"],
    ["submit_review", "the only way out", "schema-checked"],
  ];
  return (
    <Reveal className="mt-16">
      <p className="text-[14px] text-mist">The agent can act only through these tools, each narrow and capped:</p>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {tools.map(([n, d, l], i) => (
          <motion.div key={n} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.07, duration: 0.5, ease: EASE }}
            className={`rounded-xl border px-3.5 py-3 ${n === "submit_review" ? "border-add/40 bg-add/[0.06]" : "border-rule bg-deck/60"}`}>
            <p className={`font-mono text-[13px] ${n === "submit_review" ? "text-add" : "text-signal"}`}>{n}</p>
            <p className="mt-1 text-[13px] text-paper/85">{d}</p>
            <p className="mt-0.5 text-[11.5px] text-faint">{l}</p>
          </motion.div>
        ))}
      </div>
    </Reveal>
  );
}

function Bar({ value, color, label, delay = 0 }: { value: number; color: string; label: string; delay?: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[14px]"><span className="text-mist">{label}</span><span className="font-semibold tabular">{pct(value)}</span></div>
      <div className="mt-2 h-3 overflow-hidden rounded-full bg-rule/50">
        <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} whileInView={{ width: `${Math.max(1, value * 100)}%` }} viewport={{ once: true }} transition={{ duration: 1.3, delay, ease: EASE }} />
      </div>
    </div>
  );
}

function Versus({ agent, base }: { agent: EvalRun; base: EvalRun }) {
  const name = agent.mode === "planner" ? "Planner + reviewers" : "PR Pilot agent";
  return (
    <section className="mx-auto max-w-6xl px-5 pt-32 sm:px-8">
      <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
        <Heading kicker="Why an agent" title="Tests catch the bugs someone thought of. The agent catches the rest." lead="About half the planted bugs break an existing test; running the tests and mapping failures back to the diff finds those. The other half pass every test: an authorization bypass, an unchecked token signature, a race on shared stock. Only reading and reasoning finds them." />
        <Reveal delay={0.1}>
          <div className="space-y-8 rounded-2xl border border-rule bg-deck/70 p-7">
            <div>
              <p className="mb-4 font-semibold">Bugs the existing tests already catch</p>
              <div className="space-y-4">
                <Bar label="Tests + lint rules (no AI)" value={base.catchRateTestDetectable ?? 0} color="var(--color-chart-b)" />
                <Bar label={name} value={agent.catchRateTestDetectable ?? 0} color="var(--color-signal)" delay={0.15} />
              </div>
            </div>
            <div className="border-t border-rule pt-7">
              <p className="mb-4 font-semibold">Bugs no test catches</p>
              <div className="space-y-4">
                <Bar label="Tests + lint rules (no AI)" value={base.catchRateReasoningOnly ?? 0} color="var(--color-chart-b)" delay={0.3} />
                <Bar label={name} value={agent.catchRateReasoningOnly ?? 0} color="var(--color-signal)" delay={0.45} />
              </div>
            </div>
            <p className="text-[13px] text-faint">{agent.model.split(":").pop()}, {usd(agent.meanCostUsd)} per review, same sandbox, same 36 PRs</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
