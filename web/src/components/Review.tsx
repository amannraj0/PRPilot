import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { parseDiff } from "../lib/diff";
import type { Finding, TraceStep, Usage } from "../lib/types";
import { num, secs, usd } from "../lib/format";
import { Logo, Severity } from "./ui";

/* ---------------- review comment, styled like a GitHub PR comment ---------------- */

/** Render `inline code` the way GitHub would. */
export function Md({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return <>{parts.map((p, i) => (p.startsWith("`") && p.endsWith("`") && p.length > 2 ? <code key={i} className="rounded bg-ink/70 px-1 py-px font-mono text-[0.88em] text-paper">{p.slice(1, -1)}</code> : p))}</>;
}

export function CommentCard({ f, compact = false }: { f: Finding; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-rule bg-deck font-sans shadow-[0_8px_30px_-12px_rgba(0,0,0,0.6)]">
      <div className="flex items-center gap-2 border-b border-rule px-3 py-2 text-[12.5px] text-mist">
        <Logo size={18} />
        <span className="font-semibold text-paper">prpilot</span>
        <span className="rounded border border-rule px-1 text-[10.5px]">bot</span>
        <span className="hidden truncate xl:inline">line {f.anchor?.line ?? f.line}</span>
        <span className="ml-auto"><Severity s={f.severity} /></span>
      </div>
      <div className="px-3.5 py-3">
        <p className="text-[14.5px] font-semibold leading-snug"><Md text={f.title} /></p>
        <p className={`mt-1.5 text-[13.5px] leading-relaxed text-mist ${compact ? "line-clamp-3" : ""}`}><Md text={f.body} /></p>
        {f.suggestion && !compact && (
          <div className="mt-3 overflow-hidden rounded-md border border-rule">
            <div className="border-b border-rule bg-deck-2 px-2.5 py-1 text-[11.5px] text-mist">Suggested change</div>
            <pre className="code scroll-thin overflow-x-auto bg-add/10 px-3 py-2 text-[#bdf3d4]">{f.suggestion}</pre>
          </div>
        )}
        {f.evidence && !compact && (
          <button type="button" onClick={() => setOpen(!open)} className="mt-3 text-[12.5px] text-sky hover:underline" aria-expanded={open}>
            {open ? "Hide" : "Show"} evidence
          </button>
        )}
        {open && f.evidence && <pre className="code mt-2 whitespace-pre-wrap rounded-md bg-ink/60 p-2.5 text-mist">{f.evidence}</pre>}
        <p className="mt-3 text-[11.5px] text-faint">
          {f.category} · confidence {Math.round(f.confidence * 100)}%{f.source ? ` · from ${f.source}` : ""}
        </p>
      </div>
    </div>
  );
}

/* ---------------- diff with inline comments ---------------- */

export function DiffView({ diff, findings, truth, visible = true, maxHeight, compact = false }: { diff: string; findings: Finding[]; truth?: { file: string; line: number } | null; visible?: boolean; maxHeight?: number; compact?: boolean }) {
  const rows = useMemo(() => parseDiff(diff), [diff]);
  const byLine = useMemo(() => {
    const m = new Map<string, Finding[]>();
    for (const f of findings) {
      const a = f.anchor ?? { path: f.path, line: f.line };
      const k = `${a.path}:${a.line}`;
      m.set(k, [...(m.get(k) ?? []), f]);
    }
    return m;
  }, [findings]);
  return (
    <div className="scroll-thin overflow-auto rounded-xl border border-rule bg-[#0a1220] [container-type:inline-size]" style={maxHeight ? { maxHeight } : undefined}>
      <table className="code w-full border-collapse">
        <tbody>
          {rows.map((r, i) => {
            if (r.kind === "file")
              return (
                <tr key={i} className="sticky top-0 z-10">
                  <td colSpan={3} className="border-b border-rule bg-deck px-3 py-2 font-sans text-[13px] font-medium text-paper"><span className="sticky left-3">{r.text}</span></td>
                </tr>
              );
            if (r.kind === "hunk")
              return (
                <tr key={i}>
                  <td colSpan={3} className="bg-sky/5 px-3 py-1 text-sky/70">{r.text}</td>
                </tr>
              );
            const comments = r.newNo !== undefined ? byLine.get(`${r.file}:${r.newNo}`) : undefined;
            const isTruth = truth && r.file === truth.file && r.newNo === truth.line;
            const bg = r.kind === "add" ? "bg-add/[0.09]" : r.kind === "del" ? "bg-del/[0.09]" : "";
            const sign = r.kind === "add" ? "+" : r.kind === "del" ? "-" : " ";
            const color = r.kind === "add" ? "text-[#b9f0cf]" : r.kind === "del" ? "text-[#ffc2ca]" : "text-paper/80";
            return [
              <tr key={i} className={bg}>
                {!compact && <td className="w-10 select-none px-2 text-right text-faint/80">{r.oldNo ?? ""}</td>}
                <td className="w-10 select-none border-r border-rule/60 px-2 text-right text-faint/80">{r.newNo ?? ""}</td>
                <td className={`whitespace-pre px-3 ${color} ${isTruth ? "shadow-[inset_3px_0_0_var(--color-signal)]" : ""}`}>
                  <span className="mr-2 select-none opacity-60">{sign}</span>
                  {r.text}
                </td>
              </tr>,
              comments && (
                <tr key={`c${i}`}>
                  <td colSpan={3} className="p-0">
                    <AnimatePresence>
                      {visible && (
                        <motion.div data-comment initial={{ opacity: 0, y: -8, height: 0 }} animate={{ opacity: 1, y: 0, height: "auto" }} transition={{ duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }} className="sticky left-0 w-[100cqw] space-y-2 whitespace-normal px-3 py-2.5 sm:pl-14">
                          {comments.map((f, j) => <CommentCard key={j} f={f} />)}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </td>
                </tr>
              ),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------- budget instruments ---------------- */

function Gauge({ label, value, max, fmt }: { label: string; value: number; max?: number; fmt: (n: number) => string }) {
  const frac = max ? Math.min(1, value / max) : 0;
  const r = 26;
  const c = Math.PI * r; // half circle
  return (
    <div className="flex flex-col items-center">
      <svg width="76" height="46" viewBox="0 0 76 46" aria-hidden="true">
        <path d="M12 40 A26 26 0 0 1 64 40" fill="none" stroke="var(--color-rule)" strokeWidth="5" strokeLinecap="round" />
        {max ? <path d="M12 40 A26 26 0 0 1 64 40" fill="none" stroke={frac > 0.85 ? "var(--color-high)" : "var(--color-signal)"} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} style={{ transition: "stroke-dasharray 400ms ease" }} /> : null}
      </svg>
      <div className="-mt-3 text-[15px] font-semibold tabular">{fmt(value)}</div>
      <div className="text-[11.5px] text-mist">{label}{max ? <span className="text-faint"> / {fmt(max)}</span> : null}</div>
    </div>
  );
}

export function Instruments({ usage, durationMs }: { usage: Usage; durationMs?: number }) {
  const l = usage.limits;
  return (
    <div className="grid grid-cols-3 gap-y-5 rounded-xl border border-rule bg-deck/60 px-2 py-4">
      <Gauge label="model steps" value={usage.steps} max={l?.maxSteps} fmt={(n) => String(n)} />
      <Gauge label="tool calls" value={usage.toolCalls} max={l?.maxToolCalls} fmt={(n) => String(n)} />
      <Gauge label="input tokens" value={usage.inputTokens} max={l?.maxInputTokens} fmt={(n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n))} />
      <Gauge label="cost" value={usage.costUsd} max={l?.maxCostUsd} fmt={(n) => usd(n)} />
      <Gauge label="test runs" value={usage.testRuns} max={l?.maxTestRuns} fmt={(n) => String(n)} />
      {durationMs !== undefined && <div className="col-span-3 text-center text-[12px] text-faint">wall time {secs(durationMs)}</div>}
    </div>
  );
}

/* ---------------- trace timeline ---------------- */

const KIND_COLOR: Record<string, string> = { llm: "var(--color-sky)", tool: "var(--color-signal)", info: "var(--color-faint)", error: "var(--color-del)", post: "var(--color-add)" };

function argSummary(s: TraceStep): string {
  const i = s.input as Record<string, unknown> | undefined;
  if (s.kind === "tool" && i && typeof i === "object") return Object.entries(i).map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`).join(" ").slice(0, 90);
  if (s.kind === "llm") {
    const o = s.output as { toolCalls?: { name: string }[] } | undefined;
    const calls = o?.toolCalls?.map((t) => t.name).join(", ");
    return calls ? `→ ${calls}` : "";
  }
  return "";
}

export function TraceTimeline({ steps }: { steps: TraceStep[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const max = Math.max(1, ...steps.map((s) => s.durationMs));
  return (
    <ol className="space-y-1" aria-label="Trace steps">
      {steps.map((s) => (
        <li key={s.i}>
          <button type="button" onClick={() => setOpen(open === s.i ? null : s.i)} aria-expanded={open === s.i} className="group grid w-full grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-deck">
            <span className="size-2.5 justify-self-center rounded-full" style={{ background: KIND_COLOR[s.kind] }} />
            <span className="min-w-0 truncate text-[13.5px]">
              <span className="font-mono text-[12.5px] text-paper">{s.name}</span>
              {s.agent && s.agent !== "reviewer" && <span className="ml-2 text-[11.5px] text-sky">{s.agent}</span>}
              <span className="ml-2 font-mono text-[12px] text-faint">{argSummary(s)}</span>
            </span>
            <span className="flex items-center gap-3 text-[12px] text-mist tabular">
              {s.inputTokens !== undefined && <span className="hidden sm:inline">{num(s.inputTokens)} in · {num(s.outputTokens ?? 0)} out</span>}
              <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-rule sm:block"><span className="block h-full rounded-full" style={{ width: `${Math.max(3, (s.durationMs / max) * 100)}%`, background: KIND_COLOR[s.kind] }} /></span>
              <span className="w-14 text-right">{secs(s.durationMs)}</span>
            </span>
          </button>
          {open === s.i && (
            <div className="mb-2 ml-9 grid gap-2 lg:grid-cols-2">
              {s.input !== undefined && <pre className="code scroll-thin max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-rule bg-ink p-2.5 text-mist">{typeof s.input === "string" ? s.input : JSON.stringify(s.input, null, 2)}</pre>}
              {(s.output !== undefined || s.error) && <pre className="code scroll-thin max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-rule bg-ink p-2.5 text-paper/80">{s.error ?? (typeof s.output === "string" ? s.output : JSON.stringify(s.output, null, 2))}</pre>}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
