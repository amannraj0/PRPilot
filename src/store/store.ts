/** Data access for app config, installations, reviews and repo memory. */
import { db } from "./db.ts";
import { encrypt, decrypt } from "./crypto.ts";
import type { AppCredentials } from "../github/app.ts";
import type { ReviewResult } from "../core/review.ts";
import { LearnedMemory, MemoryStore } from "../core/memory.ts";
import { normaliseTitle } from "../core/findings.ts";

/* ---------- GitHub App credentials (created by the manifest flow) ---------- */

export async function saveAppConfig(c: AppCredentials & { owner: string }): Promise<void> {
  const p = await db();
  const secrets = encrypt(JSON.stringify({ privateKey: c.privateKey, webhookSecret: c.webhookSecret, clientId: c.clientId, clientSecret: c.clientSecret }));
  await p.query(
    `INSERT INTO app_config (id, app_id, slug, owner, html_url, secrets) VALUES (1, $1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET app_id = $1, slug = $2, owner = $3, html_url = $4, secrets = $5, created_at = now()`,
    [c.appId, c.slug ?? "", c.owner, c.htmlUrl ?? "", secrets],
  );
}

export interface PublicAppInfo { appId: string; slug: string; owner: string; htmlUrl: string; createdAt: string }

export async function appInfo(): Promise<PublicAppInfo | null> {
  const p = await db();
  const r = await p.query(`SELECT app_id, slug, owner, html_url, created_at FROM app_config WHERE id = 1`);
  if (!r.rowCount) return null;
  const row = r.rows[0];
  return { appId: row.app_id, slug: row.slug, owner: row.owner, htmlUrl: row.html_url, createdAt: row.created_at };
}

/** Credentials from env vars win (manual setup); otherwise the manifest-flow row. */
export async function loadAppCredentials(): Promise<AppCredentials | null> {
  const env = process.env;
  if (env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_WEBHOOK_SECRET) {
    return { appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n"), webhookSecret: env.GITHUB_WEBHOOK_SECRET, slug: env.GITHUB_APP_SLUG };
  }
  if (!env.DATABASE_URL) return null;
  const p = await db();
  const r = await p.query(`SELECT app_id, slug, html_url, secrets FROM app_config WHERE id = 1`);
  if (!r.rowCount) return null;
  const s = JSON.parse(decrypt(r.rows[0].secrets));
  return { appId: r.rows[0].app_id, slug: r.rows[0].slug, htmlUrl: r.rows[0].html_url, privateKey: s.privateKey, webhookSecret: s.webhookSecret, clientId: s.clientId, clientSecret: s.clientSecret };
}

/* ---------- webhooks ---------- */

/** Returns false if this delivery was already processed (GitHub redelivery). */
export async function recordDelivery(id: string, event: string): Promise<boolean> {
  const p = await db();
  const r = await p.query(`INSERT INTO deliveries (id, event) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [id, event]);
  return (r.rowCount ?? 0) > 0;
}

export async function upsertInstallation(id: number, account: string, accountType: string, repos: string[], active: boolean): Promise<void> {
  const p = await db();
  await p.query(
    `INSERT INTO installations (id, account, account_type, repos, active) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET account = $2, account_type = $3,
       repos = CASE WHEN jsonb_array_length($4::jsonb) > 0 THEN $4::jsonb ELSE installations.repos END,
       active = $5, updated_at = now()`,
    [id, account, accountType, JSON.stringify(repos), active],
  );
}

/* ---------- reviews ---------- */

export interface ReviewRow {
  id: number;
  repo: string;
  pr_number: number;
  head_sha: string;
  title: string;
  author: string | null;
  trigger: string | null;
  mode: string;
  model: string;
  status: string;
  summary: string;
  findings: unknown[];
  dropped: number;
  tests: unknown[];
  usage: Record<string, unknown>;
  trace?: unknown[];
  diff: Record<string, unknown>;
  duration_ms: number;
  review_url: string | null;
  error: string | null;
  created_at: string;
}

export async function saveReview(meta: { repo: string; number: number; headSha: string; title: string; author?: string; trigger?: string }, r: ReviewResult | null, extra: { reviewUrl?: string; error?: string; mode?: string; model?: string } = {}): Promise<number> {
  const p = await db();
  const q = await p.query(
    `INSERT INTO reviews (repo, pr_number, head_sha, title, author, trigger, mode, model, status, summary, findings, dropped, tests, usage, trace, diff, duration_ms, review_url, error)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
    [
      meta.repo, meta.number, meta.headSha, meta.title, meta.author ?? null, meta.trigger ?? null,
      r?.mode ?? extra.mode ?? "single", r?.model ?? extra.model ?? "", r ? "done" : "failed", r?.summary ?? "",
      JSON.stringify(r?.findings ?? []), r?.dropped.length ?? 0, JSON.stringify(r?.tests ?? []), JSON.stringify(r?.usage ?? {}),
      JSON.stringify(r?.trace ?? []), JSON.stringify(r?.diff ?? {}), r?.durationMs ?? 0, extra.reviewUrl ?? null, extra.error ?? null,
    ],
  );
  return Number(q.rows[0].id);
}

export async function setReviewUrl(id: number, url: string): Promise<void> {
  const p = await db();
  await p.query(`UPDATE reviews SET review_url = $2 WHERE id = $1`, [id, url]);
}

export async function listReviews(limit = 50): Promise<ReviewRow[]> {
  const p = await db();
  const r = await p.query(`SELECT id, repo, pr_number, head_sha, title, author, trigger, mode, model, status, summary, findings, dropped, tests, usage, diff, duration_ms, review_url, error, created_at FROM reviews ORDER BY created_at DESC LIMIT $1`, [Math.min(200, limit)]);
  return r.rows.map((x) => ({ ...x, id: Number(x.id) }));
}

export async function getReview(id: number): Promise<ReviewRow | null> {
  const p = await db();
  const r = await p.query(`SELECT * FROM reviews WHERE id = $1`, [id]);
  return r.rowCount ? { ...r.rows[0], id: Number(r.rows[0].id) } : null;
}

export async function stats(): Promise<{ reviews: number; findings: number; repos: number; costUsd: number; installations: number; queue: Record<string, number> }> {
  const p = await db();
  const a = await p.query(`SELECT count(*)::int AS reviews, coalesce(sum(jsonb_array_length(findings)),0)::int AS findings, count(DISTINCT repo)::int AS repos, coalesce(sum((usage->>'costUsd')::float),0) AS cost FROM reviews`);
  const i = await p.query(`SELECT count(*)::int AS n FROM installations WHERE active`);
  const q = await p.query(`SELECT status, count(*)::int AS n FROM jobs GROUP BY status`);
  return { reviews: a.rows[0].reviews, findings: a.rows[0].findings, repos: a.rows[0].repos, costUsd: Number(a.rows[0].cost), installations: i.rows[0].n, queue: Object.fromEntries(q.rows.map((r) => [r.status, r.n])) };
}

/* ---------- repo memory ---------- */

export class PgMemoryStore implements MemoryStore {
  async load(repo: string): Promise<LearnedMemory> {
    const p = await db();
    const r = await p.query(`SELECT kind, text, key, path, reason, added_by, created_at FROM memory WHERE repo = $1 ORDER BY id`, [repo]);
    const m: LearnedMemory = { conventions: [], suppressed: [] };
    for (const row of r.rows) {
      if (row.kind === "convention") m.conventions.push({ text: row.text, addedBy: row.added_by, at: row.created_at });
      else m.suppressed.push({ title: row.text, key: row.key, path: row.path, reason: row.reason, addedBy: row.added_by, at: row.created_at });
    }
    return m;
  }
  async addConvention(repo: string, text: string, by?: string): Promise<void> {
    const p = await db();
    await p.query(`INSERT INTO memory (repo, kind, text, key, added_by) VALUES ($1, 'convention', $2, $3, $4) ON CONFLICT DO NOTHING`, [repo, text, text.toLowerCase().slice(0, 300), by ?? null]);
  }
  async suppress(repo: string, title: string, extra: { path?: string; reason?: string; by?: string } = {}): Promise<void> {
    const p = await db();
    await p.query(`INSERT INTO memory (repo, kind, text, key, path, reason, added_by) VALUES ($1, 'suppression', $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, [repo, title, normaliseTitle(title), extra.path ?? null, extra.reason ?? null, extra.by ?? null]);
  }
}

export async function listMemory(repo?: string): Promise<{ repo: string; kind: string; text: string; added_by: string | null; created_at: string }[]> {
  const p = await db();
  const r = repo
    ? await p.query(`SELECT repo, kind, text, added_by, created_at FROM memory WHERE repo = $1 ORDER BY id DESC LIMIT 100`, [repo])
    : await p.query(`SELECT repo, kind, text, added_by, created_at FROM memory ORDER BY id DESC LIMIT 100`);
  return r.rows;
}

export async function postedFindings(repo: string, pr: number): Promise<{ path: string; title: string }[]> {
  const p = await db();
  const r = await p.query(`SELECT f->>'path' AS path, f->>'title' AS title FROM reviews, jsonb_array_elements(findings) f WHERE repo = $1 AND pr_number = $2 AND status = 'done'`, [repo, pr]);
  return r.rows;
}

/** Prometheus text format for scraping. */
export async function metricsText(): Promise<string> {
  const s = await stats();
  const p = await db();
  const m = await p.query(`SELECT mode, count(*)::int AS n, coalesce(avg(duration_ms),0) AS ms FROM reviews GROUP BY mode`);
  const lines = [
    "# HELP prpilot_reviews_total Reviews completed.", "# TYPE prpilot_reviews_total counter", `prpilot_reviews_total ${s.reviews}`,
    "# HELP prpilot_findings_total Findings posted.", "# TYPE prpilot_findings_total counter", `prpilot_findings_total ${s.findings}`,
    "# HELP prpilot_model_cost_usd_total Model spend.", "# TYPE prpilot_model_cost_usd_total counter", `prpilot_model_cost_usd_total ${s.costUsd.toFixed(6)}`,
    "# HELP prpilot_installations Active installations.", "# TYPE prpilot_installations gauge", `prpilot_installations ${s.installations}`,
    "# HELP prpilot_jobs Jobs by status.", "# TYPE prpilot_jobs gauge",
    ...Object.entries(s.queue).map(([k, v]) => `prpilot_jobs{status="${k}"} ${v}`),
    "# HELP prpilot_review_duration_ms_avg Mean review time by mode.", "# TYPE prpilot_review_duration_ms_avg gauge",
    ...m.rows.map((r) => `prpilot_review_duration_ms_avg{mode="${r.mode}"} ${Math.round(Number(r.ms))}`),
  ];
  return lines.join("\n") + "\n";
}
