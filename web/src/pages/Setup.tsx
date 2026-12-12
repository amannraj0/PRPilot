import { useEffect, useRef, useState } from "react";
import { getJson, type AppInfo, type Health } from "../lib/api";
import { Button, Spinner } from "../components/ui";
import { REPO_URL } from "../components/Shell";

function Status({ ok, children }: { ok: boolean | null; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-[14px]">
      <span className={`size-2.5 rounded-full ${ok === null ? "bg-faint" : ok ? "bg-add" : "bg-del"}`} />
      {children}
    </span>
  );
}

export function Setup() {
  const [health, setHealth] = useState<Health | null>(null);
  const [app, setApp] = useState<AppInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [manifest, setManifest] = useState<{ manifest: unknown; postUrl: string } | null>(null);
  const params = new URLSearchParams(window.location.search);
  const created = params.get("created");
  const installed = params.get("installed");

  useEffect(() => {
    getJson<Health>("/api/health").then(setHealth).catch((e) => setErr(e.message));
    getJson<AppInfo>("/api/app").then(setApp).catch(() => {});
  }, []);

  useEffect(() => { if (manifest) form.current?.submit(); }, [manifest]);

  const create = async () => {
    setBusy(true);
    setErr(null);
    try { setManifest(await getJson("/api/setup/manifest")); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  const dbOk = health ? health.database === true : null;
  return (
    <div className="mx-auto max-w-4xl px-5 py-14 sm:px-8">
      <h1 className="display text-[40px] sm:text-[52px]">Install PR Pilot</h1>
      <p className="mt-4 max-w-2xl text-[16.5px] leading-relaxed text-mist">If this deployment already has its GitHub App, just install it on your repositories. If you are running your own copy, the checklist below walks you through creating the App in one click.</p>

      {app?.installUrl && (
        <div className="mt-8 rounded-xl border border-signal/50 bg-signal/5 p-6">
          <p className="text-[18px] font-semibold">Add PR Pilot to your repositories</p>
          <p className="mt-1 text-[14.5px] text-mist">GitHub will ask which repositories to give it. It needs to read code and write pull request comments and checks.</p>
          <div className="mt-4"><Button href={app.installUrl}>Install the GitHub App</Button></div>
          {installed && <p className="mt-4 text-add">Installed. Open a pull request in one of those repositories and the review will arrive in about a minute.</p>}
        </div>
      )}

      <h2 className="mt-14 text-[20px] font-semibold">Deployment status</h2>
      {!health && !err && <div className="mt-4"><Spinner /></div>}
      {health && (
        <ul className="mt-4 space-y-3">
          <li><Status ok={dbOk}>Database {dbOk ? "connected" : typeof health.database === "string" ? health.database : "not configured (set DATABASE_URL)"}</Status></li>
          <li><Status ok={health.appConfigured}>GitHub App {health.appConfigured ? "configured" : "not created yet"}</Status></li>
          <li><Status ok={!!health.worker}>Worker {health.worker ? `runs in GitHub Actions of ${health.worker}` : "not set (WORKER_REPO)"}</Status></li>
          <li><Status ok={null}>The model key lives with the worker (a GitHub Actions secret), not on this website.</Status></li>
        </ul>
      )}
      {err && <p className="mt-4 text-del">{err}</p>}

      {health && !health.appConfigured && (
        <div className="mt-10 rounded-xl border border-rule bg-deck/50 p-6">
          <p className="text-[18px] font-semibold">Create the GitHub App</p>
          <p className="mt-1 max-w-2xl text-[14.5px] text-mist">This sends a ready-made app definition to GitHub (name, permissions, webhook URL). You confirm on GitHub, and the credentials come back here, encrypted with your PRPILOT_SECRET.</p>
          <div className="mt-4 flex items-center gap-3">
            <Button onClick={create}>{busy ? "Opening GitHub…" : "Create the GitHub App"}</Button>
            {created && <span className="text-add">Created “{created}”. Now install it.</span>}
          </div>
          {manifest && (
            <form ref={form} method="post" action={manifest.postUrl} className="hidden">
              <input type="hidden" name="manifest" value={JSON.stringify(manifest.manifest)} />
            </form>
          )}
        </div>
      )}

      <h2 className="mt-14 text-[20px] font-semibold">Running your own copy</h2>
      <ol className="mt-4 list-decimal space-y-3 pl-5 text-[15px] leading-relaxed text-paper/90">
        <li>Fork <a className="text-sky hover:underline" href={REPO_URL} target="_blank" rel="noreferrer">the repository</a> and import it into Vercel. Set <code className="font-mono text-[13px]">DATABASE_URL</code> (any Postgres, e.g. Neon), <code className="font-mono text-[13px]">PRPILOT_SECRET</code> (a long random string) and <code className="font-mono text-[13px]">WORKER_REPO</code> (your fork, e.g. you/PRPilot).</li>
        <li>In the fork's GitHub settings, add the same <code className="font-mono text-[13px]">DATABASE_URL</code> and <code className="font-mono text-[13px]">PRPILOT_SECRET</code> as Actions secrets, plus one model key such as <code className="font-mono text-[13px]">GEMINI_API_KEY</code>.</li>
        <li>Open this page on your deployment and click <span className="font-medium">Create the GitHub App</span>.</li>
        <li>Install the app on your fork (so it can start the worker) and on the repositories you want reviewed.</li>
      </ol>
      <p className="mt-4 text-[14px] text-mist">Prefer one machine? <code className="font-mono text-[13px]">docker compose up</code> runs the API, Postgres, Redis and the worker together. Details are in the README.</p>
    </div>
  );
}
