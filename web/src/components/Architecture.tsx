import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll } from "motion/react";
import { useRef, useState } from "react";

interface Node { id: string; x: number; y: number; title: string; sub: string }
const N: Record<string, Node> = {
  github: { id: "github", x: 95, y: 70, title: "GitHub", sub: "pull request opened" },
  webhook: { id: "webhook", x: 320, y: 70, title: "Webhook", sub: "Vercel function" },
  queue: { id: "queue", x: 545, y: 70, title: "Queue", sub: "PostgreSQL" },
  worker: { id: "worker", x: 545, y: 215, title: "Worker", sub: "GitHub Actions" },
  llm: { id: "llm", x: 320, y: 215, title: "Agent loop", sub: "model + 5 tools" },
  sandbox: { id: "sandbox", x: 545, y: 360, title: "Sandbox", sub: "Docker, no network" },
  rank: { id: "rank", x: 320, y: 360, title: "Rank", sub: "validate · dedupe" },
  comments: { id: "comments", x: 95, y: 360, title: "PR comments", sub: "inline + check run" },
};

const EDGES: Record<string, string> = {
  e1: "M153 70 L262 70",
  e2: "M378 70 L487 70",
  e3: "M545 98 L545 187",
  e3b: "M487 215 L378 215",
  e3c: "M378 222 L487 222",
  e4: "M545 243 L545 332",
  e5: "M487 360 L378 360",
  e6: "M262 360 L153 360",
};

export const STEPS = [
  { name: "A pull request opens", plain: "GitHub sends PR Pilot a signed message: someone wants to merge a change.", tech: "HMAC-SHA256 signature check (constant time), drafts and bot PRs ignored, delivery id recorded so GitHub retries are not reviewed twice. Replies in under a second.", nodes: ["github", "webhook"], edges: ["e1"] },
  { name: "The job is queued", plain: "The review is put in line so nothing is lost, even if a worker crashes.", tech: "PostgreSQL job table. Workers claim with SELECT … FOR UPDATE SKIP LOCKED, failures retry with exponential backoff, stale locks are reclaimed. A Redis (BLMOVE) queue is used for local setups.", nodes: ["webhook", "queue"], edges: ["e2"] },
  { name: "A worker starts the agent", plain: "A fresh machine downloads the code and an AI model starts investigating with tools.", tech: "GitHub Actions VM, short-lived installation token. Hand-written loop: get_diff, read_file, search_code, list_files, run_tests. Step, token, cost and tool-call budgets are checked before every model call.", nodes: ["queue", "worker", "llm"], edges: ["e3", "e3b", "e3c"] },
  { name: "Tests run in a sealed box", plain: "The project's own tests run with no internet, so a hostile pull request can't do harm.", tech: "docker run --network none --cpus 1 --memory 768m --pids-limit 256 --cap-drop ALL, non-root, on a throwaway copy, killed from outside at the time limit. ref=base re-runs on the old code to tell new failures from old ones.", nodes: ["worker", "sandbox"], edges: ["e4"] },
  { name: "Findings are checked and ranked", plain: "Weak guesses and duplicates are thrown away; the rest is sorted by how serious it is.", tech: "JSON-Schema validation (errors go back to the model to fix), snap to diff lines, confidence threshold, repo ignore list and past false positives, dedupe, severity × confidence ranking, comment caps.", nodes: ["sandbox", "rank"], edges: ["e5"] },
  { name: "Comments land on the PR", plain: "The review appears on the exact lines, with a suggested fix and a summary of what was checked.", tech: "One GitHub review with inline comments and ```suggestion blocks, a check run, and a stored trace with every step, token and cent for the dashboard.", nodes: ["rank", "comments"], edges: ["e6"] },
];

function Diagram({ step }: { step: number }) {
  const reduce = useReducedMotion();
  const s = STEPS[step];
  const visited = new Set(STEPS.slice(0, step + 1).flatMap((x) => x.nodes));
  return (
    <svg viewBox="0 0 640 430" className="h-auto w-full" role="img" aria-label={`Pipeline diagram, step ${step + 1}: ${s.name}`}>
      <defs>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <linearGradient id="edgeActive" x1="0" x2="1"><stop offset="0" stopColor="#f5b544" stopOpacity="0.2" /><stop offset="1" stopColor="#f5b544" /></linearGradient>
      </defs>
      {Object.entries(EDGES).map(([id, d]) => {
        const active = s.edges.includes(id);
        return (
          <g key={id}>
            <path d={d} fill="none" stroke={active ? "#f5b544" : "#24324d"} strokeWidth={active ? 2 : 1.5} strokeDasharray={active ? "6 6" : undefined} style={{ transition: "stroke 300ms" }}>
              {active && !reduce && <animate attributeName="stroke-dashoffset" from="24" to="0" dur="0.8s" repeatCount="indefinite" />}
            </path>
            {active && !reduce && (
              <circle r="5" fill="#ffd58a" filter="url(#glow)">
                <animateMotion dur="1.4s" repeatCount="indefinite" path={d} />
              </circle>
            )}
          </g>
        );
      })}
      {Object.values(N).map((n) => {
        const active = s.nodes.includes(n.id);
        const seen = visited.has(n.id);
        return (
          <g key={n.id} transform={`translate(${n.x - 58} ${n.y - 28})`}>
            {active && <rect x="-6" y="-6" width="128" height="68" rx="16" fill="#f5b544" opacity="0.14" filter="url(#glow)" />}
            <rect width="116" height="56" rx="12" fill={active ? "#1d2a44" : "#121d31"} stroke={active ? "#f5b544" : seen ? "#3a4b6d" : "#24324d"} strokeWidth={active ? 1.6 : 1} style={{ transition: "all 300ms" }} />
            <text x="58" y="24" textAnchor="middle" fill={active ? "#fff" : seen ? "#c9d4e5" : "#7f8ea8"} fontSize="13.5" fontWeight="600" fontFamily="Instrument Sans Variable, sans-serif">{n.title}</text>
            <text x="58" y="41" textAnchor="middle" fill={active ? "#f5c26b" : "#64748f"} fontSize="10.5" fontFamily="Instrument Sans Variable, sans-serif">{n.sub}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** Scroll-driven walkthrough: the page pins while the pipeline plays step by step. */
export function Architecture() {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  useMotionValueEvent(scrollYProgress, "change", (p) => setStep(Math.min(STEPS.length - 1, Math.max(0, Math.floor(p * STEPS.length)))));
  return (
    <div ref={ref} className="relative lg:h-[420vh]">
      <div className="lg:sticky lg:top-16 lg:flex lg:h-[calc(100vh-4rem)] lg:items-center">
        <div className="grid w-full gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
          <ol className="space-y-1.5">
            {STEPS.map((s, i) => (
              <li key={s.name}>
                <button type="button" onClick={() => { const el = ref.current; if (!el) return; const top = el.getBoundingClientRect().top + window.scrollY + (el.offsetHeight - window.innerHeight) * ((i + 0.5) / STEPS.length); window.scrollTo({ top, behavior: "smooth" }); setStep(i); }}
                  className={`w-full rounded-xl border px-4 py-3 text-left transition-all duration-300 ${i === step ? "border-signal/60 bg-signal/[0.07]" : "border-transparent hover:bg-deck/60"}`}>
                  <div className="flex items-center gap-3">
                    <span className={`grid size-7 shrink-0 place-items-center rounded-full text-[12.5px] font-semibold tabular transition-colors ${i === step ? "bg-signal text-ink" : i < step ? "bg-signal/25 text-signal" : "bg-deck-2 text-mist"}`}>{i + 1}</span>
                    <span className={`font-semibold transition-colors ${i === step ? "text-paper" : "text-mist"}`}>{s.name}</span>
                  </div>
                  <AnimatePresence initial={false}>
                    {i === step && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3 }} className="overflow-hidden pl-10">
                        <p className="pt-2 text-[15px] leading-relaxed text-paper/90">{s.plain}</p>
                        <p className="pt-2 text-[13px] leading-relaxed text-mist">{s.tech}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </button>
              </li>
            ))}
          </ol>
          <div className="relative order-first rounded-2xl border border-rule bg-[#0b1423]/80 p-4 dot-grid lg:order-none">
            <Diagram step={step} />
            <div className="mt-2 flex items-center justify-between px-2 text-[12px] text-faint">
              <span>step {step + 1} of {STEPS.length}</span>
              <span className="hidden lg:inline">scroll to follow a review through the system</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
