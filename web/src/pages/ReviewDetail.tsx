import { useReview } from "../lib/api";
import { Link } from "../lib/router";
import { ago, MODE_LABEL, secs, usd } from "../lib/format";
import { CommentCard, DiffView, Instruments, Md, TraceTimeline } from "../components/Review";
import { Chip, Spinner } from "../components/ui";

export function ReviewDetail({ id }: { id: string }) {
  const { data: r, loading, error } = useReview(id);
  if (loading) return <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8"><Spinner /></div>;
  if (error || !r) return <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8"><p className="text-del">{error ?? "Review not found"}</p><Link to="/reviews" className="mt-4 inline-block text-sky">All reviews</Link></div>;
  const steps = r.trace ?? [];
  return (
    <div className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <Link to="/reviews" className="text-[13.5px] text-mist hover:text-paper">All reviews</Link>
      <h1 className="display mt-3 text-[34px] sm:text-[44px]">{r.title}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[13.5px] text-mist">
        <span>{r.repo} #{r.pr_number}</span>
        <Chip tone="sky">{MODE_LABEL[r.mode] ?? r.mode}</Chip>
        <Chip>{r.model}</Chip>
        {r.demo ? <Chip tone="signal">benchmark run</Chip> : <span>{ago(r.created_at)}</span>}
        {r.caught === true && <Chip tone="add">caught the planted bug</Chip>}
        {r.caught === false && <Chip tone="del">missed the planted bug</Chip>}
        {r.review_url && <a href={r.review_url} target="_blank" rel="noreferrer" className="text-sky hover:underline">Open on GitHub</a>}
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-8">
          <section>
            <h2 className="text-[13px] font-medium text-mist">Summary</h2>
            <p className="mt-2 text-[16px] leading-relaxed"><Md text={r.summary || "—"} /></p>
            {r.error && <pre className="code mt-3 whitespace-pre-wrap rounded-md border border-del/40 bg-del/10 p-3 text-del">{r.error}</pre>}
          </section>
          {r.groundTruth && (
            <section className="rounded-xl border border-signal/40 bg-signal/5 p-4">
              <h2 className="text-[13px] font-medium text-signal">The planted bug (ground truth)</h2>
              <p className="mt-1 text-[14.5px]"><span className="font-mono text-[13px]">{r.groundTruth.file}:{r.groundTruth.line}</span> — {r.groundTruth.explain}</p>
              <p className="mt-1 text-[12.5px] text-mist">Marked with an amber bar in the diff.</p>
            </section>
          )}
          {r.diffText ? (
            <section>
              <h2 className="mb-2 text-[13px] font-medium text-mist">Diff with review comments</h2>
              <DiffView diff={r.diffText} findings={r.findings} truth={r.groundTruth ?? undefined} />
            </section>
          ) : (
            <section className="space-y-3">
              <h2 className="text-[13px] font-medium text-mist">Findings</h2>
              {r.findings.length ? r.findings.map((f, i) => <div key={i}><p className="mb-1 font-mono text-[12.5px] text-mist">{f.path}:{f.line}</p><CommentCard f={f} /></div>) : <p className="text-add">No issues found.</p>}
            </section>
          )}
          <section>
            <h2 className="text-[13px] font-medium text-mist">Trace · {steps.length} steps</h2>
            <p className="mt-1 text-[13px] text-faint">Blue dots are model calls, amber dots are tool calls. Select a step to see its input and output.</p>
            <div className="mt-3 rounded-xl border border-rule bg-deck/40 p-2">{steps.length ? <TraceTimeline steps={steps} /> : <p className="p-3 text-[14px] text-mist">No trace recorded.</p>}</div>
          </section>
        </div>
        <aside className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          <section>
            <h2 className="mb-2 text-[13px] font-medium text-mist">Budget used</h2>
            {r.usage?.steps !== undefined ? <Instruments usage={r.usage} durationMs={r.duration_ms} /> : <p className="text-mist">—</p>}
          </section>
          <section>
            <h2 className="mb-2 text-[13px] font-medium text-mist">Test runs</h2>
            {r.tests?.length ? (
              <ul className="space-y-1.5 text-[14px]">
                {r.tests.map((t, i) => (
                  <li key={i} className="flex justify-between gap-3 border-b border-rule/60 pb-1.5">
                    <span className="font-mono text-[12.5px]">{t.ref}{t.target ? ` ${t.target}` : ""}</span>
                    <span className={t.passed ? "text-add" : "text-del"}>{t.passed ? "pass" : `fail${t.failures ? ` (${t.failures})` : ""}`}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[14px] text-mist">Not run.</p>}
          </section>
          <section className="text-[13.5px] text-mist">
            <h2 className="mb-2 text-[13px] font-medium">Numbers</h2>
            <p>{r.diff?.files ?? "?"} file{r.diff?.files === 1 ? "" : "s"} changed (+{r.diff?.additions ?? 0} −{r.diff?.deletions ?? 0})</p>
            <p>{r.findings.length} comment{r.findings.length === 1 ? "" : "s"} posted, {r.dropped} dropped by ranking</p>
            <p>{usd(r.usage?.costUsd ?? 0)} · {secs(r.duration_ms)}</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
