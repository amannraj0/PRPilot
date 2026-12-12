import { db } from "../store/db.ts";
import { Job, Queue, MAX_ATTEMPTS, backoffSec } from "./queue.ts";

export class PostgresQueue implements Queue {
  readonly name = "postgres";

  async enqueue(kind: string, payload: unknown, dedupeKey?: string): Promise<string | null> {
    const p = await db();
    const r = await p.query(
      `INSERT INTO jobs (kind, payload, dedupe_key, max_attempts) VALUES ($1, $2, $3, $4)
       ON CONFLICT (dedupe_key) WHERE status IN ('queued','running') DO NOTHING RETURNING id`,
      [kind, JSON.stringify(payload), dedupeKey ?? null, MAX_ATTEMPTS],
    );
    return r.rowCount ? String(r.rows[0].id) : null;
  }

  async claim(workerId: string): Promise<Job | null> {
    const p = await db();
    // Reclaim jobs whose worker died (locked for > 15 minutes).
    await p.query(`UPDATE jobs SET status = 'queued', locked_by = NULL WHERE status = 'running' AND locked_at < now() - interval '15 minutes'`);
    const r = await p.query(
      `UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_by = $1, locked_at = now(), updated_at = now()
       WHERE id = (SELECT id FROM jobs WHERE status = 'queued' AND run_after <= now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
       RETURNING id, kind, payload, attempts`,
      [workerId],
    );
    if (!r.rowCount) return null;
    const row = r.rows[0];
    return { id: String(row.id), kind: row.kind, payload: row.payload, attempts: row.attempts };
  }

  async complete(job: Job): Promise<void> {
    const p = await db();
    await p.query(`UPDATE jobs SET status = 'done', updated_at = now() WHERE id = $1`, [job.id]);
  }

  async fail(job: Job, error: string): Promise<"retry" | "dead"> {
    const p = await db();
    const dead = job.attempts >= MAX_ATTEMPTS;
    await p.query(
      `UPDATE jobs SET status = $2, error = $3, run_after = now() + ($4 || ' seconds')::interval, locked_by = NULL, updated_at = now() WHERE id = $1`,
      [job.id, dead ? "failed" : "queued", error.slice(0, 2000), String(backoffSec(job.attempts))],
    );
    return dead ? "dead" : "retry";
  }

  async depth(): Promise<number> {
    const p = await db();
    const r = await p.query(`SELECT count(*)::int AS n FROM jobs WHERE status = 'queued'`);
    return r.rows[0].n;
  }
}
