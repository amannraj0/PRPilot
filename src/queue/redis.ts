import { Redis } from "ioredis";
import crypto from "node:crypto";
import { Job, Queue, MAX_ATTEMPTS, backoffSec } from "./queue.ts";

/**
 * Reliable queue on Redis: jobs move atomically from `ready` to `processing`
 * (BLMOVE), so a crashed worker's job is still visible and can be requeued.
 * Delayed retries sit in a sorted set until they are due.
 */
export class RedisQueue implements Queue {
  readonly name = "redis";
  private r: Redis;
  constructor(url = process.env.REDIS_URL ?? "redis://localhost:6379", private prefix = "prpilot") {
    this.r = new Redis(url, { maxRetriesPerRequest: 3, lazyConnect: false });
  }
  private k(s: string) { return `${this.prefix}:${s}`; }

  async enqueue(kind: string, payload: unknown, dedupeKey?: string): Promise<string | null> {
    if (dedupeKey) {
      const ok = await this.r.set(this.k(`dedupe:${dedupeKey}`), "1", "EX", 1800, "NX");
      if (!ok) return null;
    }
    const job = { id: crypto.randomUUID(), kind, payload, attempts: 0, dedupeKey };
    await this.r.lpush(this.k("ready"), JSON.stringify(job));
    return job.id;
  }

  async claim(_workerId: string, waitMs = 5000): Promise<Job | null> {
    const due = await this.r.zrangebyscore(this.k("delayed"), 0, Date.now());
    for (const d of due) if (await this.r.zrem(this.k("delayed"), d)) await this.r.lpush(this.k("ready"), d);
    const raw = await this.r.blmove(this.k("ready"), this.k("processing"), "RIGHT", "LEFT", waitMs / 1000);
    if (!raw) return null;
    const job = JSON.parse(raw);
    job.attempts++;
    job._raw = raw;
    return job;
  }

  async complete(job: Job & { _raw?: string; dedupeKey?: string }): Promise<void> {
    await this.r.lrem(this.k("processing"), 1, job._raw!);
    if (job.dedupeKey) await this.r.del(this.k(`dedupe:${job.dedupeKey}`));
  }

  async fail(job: Job & { _raw?: string; dedupeKey?: string }, error: string): Promise<"retry" | "dead"> {
    await this.r.lrem(this.k("processing"), 1, job._raw!);
    const { _raw, ...clean } = job;
    if (job.attempts >= MAX_ATTEMPTS) {
      await this.r.lpush(this.k("dead"), JSON.stringify({ ...clean, error }));
      if (job.dedupeKey) await this.r.del(this.k(`dedupe:${job.dedupeKey}`));
      return "dead";
    }
    await this.r.zadd(this.k("delayed"), Date.now() + backoffSec(job.attempts) * 1000, JSON.stringify(clean));
    return "retry";
  }

  async depth(): Promise<number> {
    return this.r.llen(this.k("ready"));
  }

  async close() { await this.r.quit(); }
}
