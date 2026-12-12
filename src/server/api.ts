/**
 * HTTP API, framework-free so the same handler runs as a Vercel function,
 * a local Node server and inside tests.
 */
import crypto from "node:crypto";
import { verifySignature, routeEvent } from "../github/webhook.ts";
import { appManifest } from "../github/format.ts";
import { GitHubApp, convertManifestCode } from "../github/app.ts";
import { hasDatabase } from "../store/db.ts";
import * as store from "../store/store.ts";
import { getQueue } from "../queue/index.ts";
import { detectProvider } from "../core/llm/index.ts";
import summary from "../../eval/results/summary.json" with { type: "json" };
import showcase from "../../eval/results/showcase.json" with { type: "json" };

const EVAL_RUNS = (summary as { runs: any[] }).runs;

export interface Req {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string | undefined>;
  body: string;
}

export interface Res {
  status: number;
  headers?: Record<string, string>;
  body: string;
}

const json = (status: number, data: unknown, headers: Record<string, string> = {}): Res => ({
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
  body: JSON.stringify(data),
});

function baseUrl(req: Req): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, "");
  const raw = req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:8787";
  const host = /^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(raw) ? raw : "localhost:8787";
  const proto = req.headers["x-forwarded-proto"] ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

function cookie(req: Req, name: string): string | undefined {
  const c = req.headers.cookie ?? "";
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(c);
  return m?.[1];
}

/** Start the GitHub Actions worker in this project's repo (fire and forget). */
async function dispatchWorker(): Promise<string> {
  const repo = process.env.WORKER_REPO; // e.g. amannraj0/PRPilot
  if (!repo) return "no WORKER_REPO set (worker must poll)";
  const [owner, name] = repo.split("/");
  const creds = await store.loadAppCredentials();
  if (!creds) return "app not configured";
  const app = new GitHubApp(creds);
  const inst = await app.installationFor(owner, name);
  const client = await app.forInstallation(inst);
  await client.dispatchWorkflow(owner, name, process.env.WORKER_WORKFLOW ?? "review-worker.yml", process.env.WORKER_REF ?? "main");
  return "dispatched";
}

async function webhook(req: Req): Promise<Res> {
  const creds = await store.loadAppCredentials().catch(() => null);
  if (!creds) return json(503, { error: "GitHub App not configured yet. Open /setup." });
  if (!verifySignature(creds.webhookSecret, req.body, req.headers["x-hub-signature-256"])) return json(401, { error: "bad signature" });
  const event = req.headers["x-github-event"] ?? "";
  const delivery = req.headers["x-github-delivery"] ?? crypto.randomUUID();
  if (hasDatabase() && !(await store.recordDelivery(delivery, event))) return json(200, { ok: true, duplicate: true });
  let payload: any;
  try { payload = JSON.parse(req.body); } catch { return json(400, { error: "invalid JSON" }); }
  const routed = routeEvent(event, payload, creds.slug ? `${creds.slug}[bot]` : undefined);
  // Responses never echo request-controlled values; the reason goes to the logs instead.
  if (routed.action === "ignore") { console.log(`[webhook] ignored: ${routed.reason}`); return json(200, { ok: true, ignored: true }); }
  if (routed.action === "installation") {
    if (hasDatabase()) await store.upsertInstallation(routed.installationId, routed.account, routed.accountType, routed.repos, !/deleted|suspend/.test(routed.event));
    console.log(`[webhook] ${routed.event} for installation ${routed.installationId}`);
    return json(200, { ok: true, installation: true });
  }
  const q = await getQueue();
  const job = routed.job;
  const key = job.kind === "review" ? `review:${job.owner}/${job.repo}#${job.number}@${job.headSha || "latest"}` : `memory:${job.commentId}`;
  const id = await q.enqueue(job.kind, job, key);
  let worker = "skipped";
  if (id) worker = await dispatchWorker().catch((e) => `dispatch failed: ${(e as Error).message}`);
  return json(202, { ok: true, queued: id, duplicate: id === null, worker });
}

export async function handle(req: Req): Promise<Res> {
  const p = req.path.replace(/\/+$/, "") || "/";
  try {
    if (p === "/api/health") {
      const llm = detectProvider();
      let app = false;
      let dbOk: boolean | string = hasDatabase();
      if (hasDatabase()) {
        try { app = !!(await store.appInfo()); } catch (e) { dbOk = `error: ${(e as Error).message.slice(0, 80)}`; }
      } else app = !!process.env.GITHUB_APP_ID;
      return json(200, { ok: true, database: dbOk, appConfigured: app, llm: llm ? `${llm.provider}:${llm.model}` : null, worker: process.env.WORKER_REPO ?? null, time: new Date().toISOString() });
    }

    if (p === "/api/webhook" && req.method === "POST") return await webhook(req);

    if (p === "/api/reviews" && req.method === "GET") {
      const live = hasDatabase() ? await store.listReviews(Number(req.query.get("limit") ?? 50)).catch(() => []) : [];
      return json(200, { live, demo: (showcase as any[]).map(({ trace, diffText, ...rest }) => rest) });
    }
    if (p === "/api/demo-full") return json(200, showcase, { "cache-control": "public, max-age=300" });

    const rm = /^\/api\/reviews\/(demo-[\w-]+|\d+)$/.exec(p);
    if (rm && req.method === "GET") {
      if (rm[1].startsWith("demo-")) {
        const d = (showcase as any[]).find((x) => x.id === rm[1]);
        return d ? json(200, d) : json(404, { error: "not found" });
      }
      if (!hasDatabase()) return json(404, { error: "no database configured" });
      const r = await store.getReview(Number(rm[1]));
      return r ? json(200, r) : json(404, { error: "not found" });
    }

    if (p === "/api/stats") {
      const s = hasDatabase() ? await store.stats().catch(() => null) : null;
      return json(200, { live: s, eval: EVAL_RUNS.map(({ scores, ...rest }) => rest) });
    }

    if (p === "/api/eval") {
      return json(200, summary, { "cache-control": "public, max-age=300" });
    }

    if (p === "/api/metrics") {
      if (!hasDatabase()) return { status: 200, headers: { "content-type": "text/plain; version=0.0.4" }, body: "# no database configured\n" };
      return { status: 200, headers: { "content-type": "text/plain; version=0.0.4", "cache-control": "no-store" }, body: await store.metricsText() };
    }

    if (p === "/api/memory") {
      if (!hasDatabase()) return json(200, { items: [] });
      return json(200, { items: await store.listMemory(req.query.get("repo") ?? undefined) });
    }

    if (p === "/api/app") {
      const info = hasDatabase() ? await store.appInfo().catch(() => null) : null;
      const slug = info?.slug ?? process.env.GITHUB_APP_SLUG;
      return json(200, { configured: !!slug, slug: slug ?? null, installUrl: slug ? `https://github.com/apps/${slug}/installations/new` : null, owner: info?.owner ?? null });
    }

    if (p === "/api/setup/manifest") {
      if (!hasDatabase()) return json(409, { error: "Set DATABASE_URL and PRPILOT_SECRET first, then reload." });
      if (!process.env.PRPILOT_SECRET) return json(409, { error: "Set PRPILOT_SECRET (any random string of 32+ characters) first." });
      if (await store.appInfo()) return json(409, { error: "A GitHub App is already configured for this deployment." });
      const state = crypto.randomBytes(16).toString("hex");
      const base = baseUrl(req);
      // Allow-list every request-supplied value that is echoed into the manifest.
      const name = (req.query.get("name") ?? "").replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 34).trim() || "PR Pilot";
      const org = (req.query.get("org") ?? "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 39);
      const owner = org || null;
      const postUrl = owner ? `https://github.com/organizations/${encodeURIComponent(owner)}/settings/apps/new?state=${state}` : `https://github.com/settings/apps/new?state=${state}`;
      return json(200, { manifest: appManifest(base, name), postUrl, state }, { "set-cookie": `prpilot_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=900` });
    }

    if (p === "/api/setup/callback") {
      const code = req.query.get("code");
      const state = req.query.get("state");
      if (!code || !state || state !== cookie(req, "prpilot_state")) return json(400, { error: "invalid or expired setup state; start again from /setup" });
      if (await store.appInfo()) return json(409, { error: "already configured" });
      const creds = await convertManifestCode(code);
      await store.saveAppConfig(creds);
      return { status: 302, headers: { location: `/setup?created=${encodeURIComponent(creds.slug ?? "")}`, "set-cookie": "prpilot_state=; Path=/; Max-Age=0" }, body: "" };
    }

    return json(404, { error: "not found" });
  } catch (e) {
    console.error(e);
    return json(500, { error: "internal error" });
  }
}
