import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Review, TraceStep } from "../lib/types";
import { DiffView } from "./Review";
import { num, usd } from "../lib/format";

/** Replays a real recorded review: the agent's steps tick by, then its comments land on the diff. */
export function ReviewReplay({ review }: { review: Review }) {
  const reduce = useReducedMotion();
  const steps = useMemo(() => (review.trace ?? []).filter((s) => s.kind === "llm" || s.kind === "tool").slice(0, 14), [review]);
  const [shown, setShown] = useState(reduce ? steps.length : 0);
  const [done, setDone] = useState(!!reduce);
  const [run, setRun] = useState(0);
  const diffRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduce) return;
    setShown(0);
    setDone(false);
    const timers: ReturnType<typeof setTimeout>[] = [];
    let t = 700;
    steps.forEach((s, i) => {
      t += s.kind === "llm" ? 650 : 520;
      timers.push(setTimeout(() => setShown(i + 1), t));
    });
    timers.push(setTimeout(() => setDone(true), t + 600));
    return () => timers.forEach(clearTimeout);
  }, [run, steps, reduce]);

  useEffect(() => {
    if (!done || !diffRef.current) return;
    const t = setTimeout(() => {
      const el = diffRef.current?.querySelector("[data-comment]") as HTMLElement | null;
      const box = diffRef.current?.firstElementChild as HTMLElement | null;
      if (el && box) box.scrollTo({ top: Math.max(0, el.closest("tr")!.offsetTop - 110), behavior: reduce ? "auto" : "smooth" });
    }, 120);
    return () => clearTimeout(t);
  }, [done, reduce]);

  const acc = steps.slice(0, shown).reduce((a, s) => ({ tokens: a.tokens + (s.inputTokens ?? 0) + (s.outputTokens ?? 0), llm: a.llm + (s.kind === "llm" ? 1 : 0), tools: a.tools + (s.kind === "tool" ? 1 : 0) }), { tokens: 0, llm: 0, tools: 0 });
  const totalTokens = review.usage.inputTokens + review.usage.outputTokens;
  const cost = totalTokens ? review.usage.costUsd * (acc.tokens / totalTokens) : 0;
  const file = review.diff.paths?.[0] ?? "";

  return (
    <div className="overflow-hidden rounded-2xl border border-rule bg-deck/80 shadow-[0_40px_120px_-40px_rgba(0,0,0,0.8)] backdrop-blur">
      <div className="flex items-center gap-3 border-b border-rule px-4 py-3">
        <div className="flex gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-rule" /><span className="size-2.5 rounded-full bg-rule" /><span className="size-2.5 rounded-full bg-rule" />
        </div>
        <div className="min-w-0 truncate text-[13px] text-mist">
          <span className="text-paper">{review.title}</span> <span className="text-faint">#{review.pr_number}</span>
        </div>
        <span className="ml-auto shrink-0 rounded-full border border-add/40 bg-add/10 px-2 py-0.5 text-[11.5px] text-add">Open</span>
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_270px]">
        <div ref={diffRef} className="min-w-0 p-3">
          <DiffView diff={review.diffText ?? ""} findings={review.findings} visible={done} maxHeight={400} compact />
        </div>
        <aside className="border-t border-rule p-4 lg:border-l lg:border-t-0" aria-label="Agent trace">
          <div className="flex items-baseline justify-between">
            <p className="text-[13px] font-semibold">Agent trace</p>
            <button type="button" onClick={() => setRun((r) => r + 1)} className="text-[12px] text-sky hover:underline">Replay</button>
          </div>
          <ol className="mt-3 space-y-1.5" aria-live="polite">
            <li className="flex items-center gap-2 text-[12.5px] text-mist"><Dot c="var(--color-add)" /> webhook: pull_request.opened</li>
            <AnimatePresence initial={false}>
              {steps.slice(0, shown).map((s) => (
                <motion.li key={`${run}-${s.i}`} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25 }} className="flex items-start gap-2 text-[12.5px]">
                  <Dot c={s.kind === "llm" ? "var(--color-sky)" : "var(--color-signal)"} />
                  <StepText s={s} />
                </motion.li>
              ))}
            </AnimatePresence>
            {done && (
              <motion.li initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-2 text-[12.5px] text-add">
                <Dot c="var(--color-add)" /> posted {review.findings.length} comment{review.findings.length === 1 ? "" : "s"}
              </motion.li>
            )}
          </ol>
          <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-rule pt-4 text-center">
            <Readout label="steps" value={String(acc.llm)} />
            <Readout label="tokens" value={acc.tokens > 999 ? `${(acc.tokens / 1000).toFixed(1)}k` : num(acc.tokens)} />
            <Readout label="cost" value={usd(cost)} />
          </dl>
          <p className="mt-3 text-[11.5px] leading-snug text-faint">
            Recorded run on the benchmark ({review.model}). {file && <>Changed: <span className="font-mono">{file}</span></>}
          </p>
        </aside>
      </div>
    </div>
  );
}

function Dot({ c }: { c: string }) {
  return <span className="mt-[5px] size-2 shrink-0 rounded-full" style={{ background: c }} />;
}

function StepText({ s }: { s: TraceStep }) {
  if (s.kind === "llm") {
    const calls = (s.output as { toolCalls?: { name: string }[] } | undefined)?.toolCalls?.map((t) => t.name) ?? [];
    return <span className="text-mist">model {calls.length ? <>calls <span className="font-mono text-paper">{calls.join(", ")}</span></> : "thinks"}</span>;
  }
  const i = s.input as Record<string, unknown> | undefined;
  const arg = i ? String(i.path ?? i.query ?? i.target ?? i.ref ?? i.dir ?? "") : "";
  const failed = typeof s.output === "string" && /result=FAIL/.test(s.output);
  const passed = typeof s.output === "string" && /result=PASS/.test(s.output);
  return (
    <span className="min-w-0 break-words font-mono text-paper">
      {s.name}
      {arg && <span className="text-faint"> {arg.length > 26 ? `${arg.slice(0, 26)}…` : arg}</span>}
      {failed && <span className="ml-1 text-del">fail</span>}
      {passed && <span className="ml-1 text-add">pass</span>}
    </span>
  );
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dd className="text-[16px] font-semibold tabular">{value}</dd>
      <dt className="text-[11px] text-mist">{label}</dt>
    </div>
  );
}
