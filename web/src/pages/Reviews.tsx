import { useReviews } from "../lib/api";
import type { Review } from "../lib/types";
import { Link } from "../lib/router";
import { ago, MODE_LABEL, usd } from "../lib/format";
import { Empty, Severity, Spinner } from "../components/ui";

function Row({ r }: { r: Review }) {
  const worst = ["critical", "high", "medium", "low", "nit"].find((s) => r.findings.some((f) => f.severity === s));
  return (
    <li>
      <Link to={`/reviews/${r.id}`} className="grid gap-2 border-b border-rule/70 px-2 py-4 transition-colors hover:bg-deck/60 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <p className="truncate font-medium">{r.title}</p>
          <p className="mt-0.5 truncate text-[13px] text-mist">
            {r.repo} #{r.pr_number} · {MODE_LABEL[r.mode]?.split(" (")[0] ?? r.mode} · {r.demo ? "benchmark run" : ago(r.created_at)}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[13px] text-mist tabular">
          {r.status === "failed" ? <span className="text-del">failed</span> : r.findings.length ? <><Severity s={worst!} /> {r.findings.length} finding{r.findings.length === 1 ? "" : "s"}</> : <span className="text-add">no issues</span>}
          {r.caught === true && <span className="text-add">caught the planted bug</span>}
          {r.caught === false && <span className="text-del">missed the planted bug</span>}
          <span className="w-16 text-right">{usd(r.usage?.costUsd ?? 0)}</span>
        </div>
      </Link>
    </li>
  );
}

export function Reviews() {
  const { data, loading, error } = useReviews();
  return (
    <div className="mx-auto max-w-5xl px-5 py-14 sm:px-8">
      <h1 className="display text-[40px] sm:text-[52px]">Reviews</h1>
      <p className="mt-4 max-w-2xl text-[16.5px] text-mist">Every review PR Pilot posts is recorded with its findings, test runs, cost and a step-by-step trace. Open one to see exactly what the agent looked at and why it said what it said.</p>
      {loading && <div className="mt-10"><Spinner /></div>}
      {error && <p className="mt-10 text-del">{error}</p>}
      {data && (
        <>
          <h2 className="mt-12 text-[18px] font-semibold">Live, from installed repositories</h2>
          {data.live.length ? <ul className="mt-3 border-t border-rule/70">{data.live.map((r) => <Row key={r.id} r={r} />)}</ul> : (
            <div className="mt-4"><Empty title="No live reviews yet">Install the app on a repository and open a pull request. The review will show up here.</Empty></div>
          )}
          <h2 className="mt-14 text-[18px] font-semibold">From the benchmark</h2>
          <p className="mt-1 text-[14px] text-mist">Recorded runs on benchmark pull requests, with the planted bug marked in the diff.</p>
          <ul className="mt-3 border-t border-rule/70">{data.demo.map((r) => <Row key={r.id} r={r} />)}</ul>
        </>
      )}
    </div>
  );
}
