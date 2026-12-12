import { motion, useInView } from "motion/react";
import { useRef } from "react";
import { EASE, Spotlight, useTypedLines } from "./fx";

function Title({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="relative">
      <h3 className="text-[19px] font-semibold tracking-tight">{k}</h3>
      <p className="mt-1.5 text-[14.5px] leading-relaxed text-mist">{children}</p>
    </div>
  );
}

const SANDBOX = [
  "$ docker run --network none --cpus 1 --memory 768m \\",
  "    --pids-limit 256 --cap-drop ALL --user 1001 python:3.12-slim",
  "test_add ... ok",
  "test_by_status ... FAIL   (shopcart/orders.py:31)",
  "curl https://evil.example  →  Network is unreachable",
  "killed after 90 s  ·  copy discarded",
];

function SandboxCard() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });
  const lines = useTypedLines(SANDBOX, inView, 14);
  return (
    <Spotlight className="p-6 md:col-span-2">
      <Title k="Tests run in a sealed box">A pull request can change its own tests, so running them means running a stranger's code. No internet, hard CPU, memory and time limits, no root, nothing kept afterwards.</Title>
      <div ref={ref} className="code mt-5 min-h-[168px] rounded-xl border border-rule bg-[#070d18] p-4">
        {SANDBOX.map((_, i) => {
          const t = lines[i];
          if (t === undefined) return null;
          const color = i < 2 ? "text-paper" : /FAIL/.test(t) ? "text-del" : /unreachable|killed/.test(t) ? "text-signal" : "text-add";
          const typing = i === lines.length - 1 && t.length < SANDBOX[i].length;
          return <div key={i} className={`whitespace-pre-wrap ${color} ${typing ? "caret" : ""}`}>{t}</div>;
        })}
      </div>
    </Spotlight>
  );
}

function Gauge({ label, frac, value }: { label: string; frac: number; value: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref, { once: true });
  const c = 2 * Math.PI * 34;
  return (
    <div className="flex flex-col items-center">
      <svg ref={ref} width="92" height="92" viewBox="0 0 92 92" aria-hidden="true">
        <circle cx="46" cy="46" r="34" fill="none" stroke="var(--color-rule)" strokeWidth="7" />
        <motion.circle cx="46" cy="46" r="34" fill="none" stroke={frac > 0.8 ? "var(--color-high)" : "var(--color-signal)"} strokeWidth="7" strokeLinecap="round" transform="rotate(-90 46 46)"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={inView ? { strokeDashoffset: c * (1 - frac) } : {}} transition={{ duration: 1.6, ease: EASE }} />
        <text x="46" y="51" textAnchor="middle" fill="var(--color-paper)" fontSize="15" fontWeight="600">{value}</text>
      </svg>
      <span className="mt-1 text-[12px] text-mist">{label}</span>
    </div>
  );
}

function BudgetCard() {
  return (
    <Spotlight className="p-6">
      <Title k="Hard budgets">Steps, tokens, dollars, tool calls and test runs are checked before every model call. Near the limit the agent must submit what it has.</Title>
      <div className="mt-5 flex justify-around">
        <Gauge label="steps 6/10" frac={0.6} value="6" />
        <Gauge label="cost / $0.10" frac={0.06} value="$.006" />
      </div>
    </Spotlight>
  );
}

function SchemaCard() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });
  const rows = [
    { t: '"severity": "catastrophic"', bad: true },
    { t: "✗ not one of critical | high | medium | low | nit", err: true },
    { t: '"severity": "high"', ok: true },
    { t: "✓ valid: 1 finding, anchored to line 31", good: true },
  ];
  return (
    <Spotlight className="p-6" color="var(--color-add)">
      <Title k="Structured output, or nothing">The only way out of the loop is a JSON review that passes the schema. Mistakes are sent back to the model to fix.</Title>
      <div ref={ref} className="code mt-5 space-y-1 rounded-xl border border-rule bg-[#070d18] p-4">
        {rows.map((r, i) => (
          <motion.div key={i} initial={{ opacity: 0, x: -8 }} animate={inView ? { opacity: 1, x: 0 } : {}} transition={{ delay: 0.3 + i * 0.45, duration: 0.4 }}
            className={r.err ? "text-del" : r.good ? "text-add" : r.bad ? "text-paper/60 line-through decoration-del/70" : "text-paper"}>{r.t}</motion.div>
        ))}
      </div>
    </Spotlight>
  );
}

function MemoryCard() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });
  const msgs = [
    { who: "asha", text: "@prpilot false positive: validated upstream", me: false },
    { who: "PR Pilot", text: "Got it. I won't raise this again in this repo.", me: true },
    { who: "ravi", text: "@prpilot remember: money is integer paise", me: false },
    { who: "PR Pilot", text: "Noted for future reviews.", me: true },
  ];
  return (
    <Spotlight className="p-6" color="#9cc8ff">
      <Title k="Learns your repo">Teach it from the pull request: conventions to enforce, findings to stop raising.</Title>
      <div ref={ref} className="mt-5 space-y-2">
        {msgs.map((m, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 8, scale: 0.97 }} animate={inView ? { opacity: 1, y: 0, scale: 1 } : {}} transition={{ delay: 0.2 + i * 0.5, duration: 0.35 }}
            className={`max-w-[88%] rounded-2xl px-3 py-2 text-[13px] ${m.me ? "ml-auto rounded-br-sm bg-signal/15 text-paper" : "rounded-bl-sm bg-deck-2 text-paper/90"}`}>
            <span className="block text-[11px] text-mist">{m.who}</span>{m.text}
          </motion.div>
        ))}
      </div>
    </Spotlight>
  );
}

function ModelsCard() {
  const names = ["Gemini", "OpenAI", "Anthropic", "Groq", "Vercel AI Gateway", "OpenRouter", "GitHub Models", "No key: baseline"];
  return (
    <Spotlight className="p-6" color="#b79cff">
      <Title k="Bring any model">One OpenAI-compatible client plus a native Anthropic client. Without a key it falls back to a tests-and-rules reviewer.</Title>
      <div className="mt-5 flex flex-wrap gap-2">
        {names.map((n, i) => (
          <motion.span key={n} initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.06 }}
            className={`rounded-full border px-3 py-1 text-[12.5px] ${i === 0 ? "border-signal/50 bg-signal/10 text-signal" : "border-rule text-paper/85"}`}>{n}</motion.span>
        ))}
      </div>
    </Spotlight>
  );
}

function McpCard() {
  return (
    <Spotlight className="p-6 md:col-span-3" color="#9cc8ff">
      <div className="grid gap-5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] md:items-center">
        <Title k="Its tools, in any agent">The same sandboxed tools ship as an MCP server, so Claude Desktop, Claude Code or Cursor can review a local branch with them.</Title>
        <pre className="code overflow-x-auto rounded-xl border border-rule bg-[#070d18] p-4 text-paper/85">{`{ "mcpServers": { "prpilot": {
    "command": "npx",
    "args": ["tsx", "PRPilot/src/mcp/server.ts"],
    "env": { "PRPILOT_REPO": "~/code/shop" } } } }`}</pre>
      </div>
    </Spotlight>
  );
}

export function Bento() {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <SandboxCard />
      <BudgetCard />
      <SchemaCard />
      <MemoryCard />
      <ModelsCard />
      <McpCard />
    </div>
  );
}
