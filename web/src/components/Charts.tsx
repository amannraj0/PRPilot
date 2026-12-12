import { useState } from "react";
import type { CaseMeta, EvalRun } from "../lib/types";
import { MODE_LABEL, pct } from "../lib/format";

/** Catch rate per reviewer, split into bugs the existing tests catch vs. bugs they miss. */
export function CatchChart({ runs }: { runs: EvalRun[] }) {
  const [tip, setTip] = useState<string | null>(null);
  const series = [
    { key: "catchRateTestDetectable" as const, label: "Bugs the repo's tests catch", color: "var(--color-chart-a)" },
    { key: "catchRateReasoningOnly" as const, label: "Bugs the tests miss", color: "var(--color-chart-b)" },
  ];
  return (
    <figure className="rounded-xl border border-rule bg-deck/50 p-5">
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-mist">
        <span className="font-medium text-paper">Share of planted bugs caught</span>
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-2"><span className="h-2.5 w-4 rounded-sm" style={{ background: s.color }} />{s.label}</span>
        ))}
      </figcaption>
      <div className="mt-5 space-y-5">
        {runs.map((r) => (
          <div key={r.mode}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[14px] font-medium">{MODE_LABEL[r.mode] ?? r.mode}</p>
              <p className="text-[13px] text-mist tabular">overall <span className="font-semibold text-paper">{pct(r.catchRate)}</span> · {r.caught}/{r.bugCases}</p>
            </div>
            <div className="mt-2 space-y-[2px]">
              {series.map((s) => {
                const v = r[s.key] ?? 0;
                const id = `${r.mode}-${s.key}`;
                return (
                  <div key={s.key} className="group relative flex h-5 items-center" onMouseEnter={() => setTip(id)} onMouseLeave={() => setTip(null)} onFocus={() => setTip(id)} onBlur={() => setTip(null)} tabIndex={0} aria-label={`${MODE_LABEL[r.mode]}: ${s.label} ${pct(v)}`}>
                    <div className="h-3.5 w-full overflow-hidden rounded-r bg-rule/40">
                      <div className="h-full rounded-r-[4px] transition-[width] duration-700" style={{ width: `${Math.max(0.5, v * 100)}%`, background: s.color }} />
                    </div>
                    <span className="ml-3 w-11 shrink-0 text-right text-[12.5px] text-paper tabular">{pct(v)}</span>
                    {tip === id && (
                      <span className="pointer-events-none absolute -top-8 left-0 z-10 rounded-md border border-rule bg-ink px-2 py-1 text-[12px] whitespace-nowrap">
                        {s.label}: {pct(v)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </figure>
  );
}

/** One cell per benchmark PR per reviewer. */
export function CaseMatrix({ runs, cases, onPick }: { runs: EvalRun[]; cases: CaseMeta[]; onPick?: (id: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const meta = (id: string) => cases.find((c) => c.id === id);
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full border-separate border-spacing-[3px] text-[12px]">
        <thead>
          <tr>
            <th className="w-44 text-left font-medium text-mist">Reviewer</th>
            {cases.map((c) => <th key={c.id} className="w-7 font-mono text-[10px] font-normal text-faint [writing-mode:vertical-rl] rotate-180">{c.id}</th>)}
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.mode}>
              <td className="pr-2 text-[13px]">{MODE_LABEL[r.mode]?.split(" (")[0] ?? r.mode}</td>
              {cases.map((c) => {
                const s = r.scores.find((x) => x.id === c.id);
                const ok = c.kind === "clean" ? s && s.findings - s.nits === 0 : s?.caught;
                const fp = (s?.falsePositives.length ?? 0) > 0;
                const bg = !s ? "var(--color-rule)" : ok ? (c.kind === "clean" ? "color-mix(in oklab, var(--color-add) 45%, transparent)" : "var(--color-add)") : "color-mix(in oklab, var(--color-del) 70%, transparent)";
                const key = `${r.mode}:${c.id}`;
                return (
                  <td key={c.id} className="p-0">
                    <button type="button" onClick={() => onPick?.(c.id)} onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(null)} aria-label={`${c.id} ${r.mode}: ${c.kind === "clean" ? (ok ? "no false alarm" : "false alarm") : ok ? "caught" : "missed"}`} className="relative block h-7 w-7 rounded-[4px]" style={{ background: bg, outline: hover === key ? "2px solid var(--color-paper)" : undefined }}>
                      {fp && <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-ink" />}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-mist">
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-[3px] bg-add" /> bug caught</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-[3px]" style={{ background: "color-mix(in oklab, var(--color-del) 70%, transparent)" }} /> missed, or a clean PR wrongly flagged</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-[3px]" style={{ background: "color-mix(in oklab, var(--color-add) 45%, transparent)" }} /> clean PR left alone</span>
        <span className="inline-flex items-center gap-1.5"><span className="relative size-3 rounded-[3px] bg-mist/40"><span className="absolute right-0.5 top-0.5 size-1 rounded-full bg-ink" /></span> also raised a false positive</span>
      </div>
      {hover && (() => {
        const [mode, id] = hover.split(":");
        const c = meta(id);
        const s = runs.find((r) => r.mode === mode)?.scores.find((x) => x.id === id);
        return c ? (
          <p className="mt-3 text-[13px] text-mist"><span className="font-mono text-paper">{id}</span> · {c.title}{c.bug ? ` — planted: ${c.bug.explain}` : " — clean PR"}{s?.falsePositives.length ? ` · false positive: “${s.falsePositives[0].title}”` : ""}</p>
        ) : null;
      })()}
    </div>
  );
}
