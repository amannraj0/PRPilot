/**
 * Job queue. The webhook handler must answer GitHub within 10 seconds, but a
 * review takes a minute, so webhooks only enqueue; workers do the work.
 *
 * Three implementations share one interface:
 *   PostgresQueue  production (Neon): FOR UPDATE SKIP LOCKED, retries with backoff
 *   RedisQueue     local docker-compose: reliable-queue pattern (BLMOVE)
 *   MemoryQueue    tests
 */
export interface Job<T = unknown> {
  id: string;
  kind: string;
  payload: T;
  attempts: number;
}

export interface Queue {
  readonly name: string;
  /** Returns the job id, or null when an identical job is already pending. */
  enqueue(kind: string, payload: unknown, dedupeKey?: string): Promise<string | null>;
  claim(workerId: string, waitMs?: number): Promise<Job | null>;
  complete(job: Job): Promise<void>;
  fail(job: Job, error: string): Promise<"retry" | "dead">;
  depth(): Promise<number>;
}

export const MAX_ATTEMPTS = 3;
export const backoffSec = (attempt: number) => Math.min(600, 15 * 4 ** (attempt - 1));

export class MemoryQueue implements Queue {
  readonly name = "memory";
  private items: (Job & { key?: string; runAfter: number })[] = [];
  private running = new Map<string, Job & { key?: string }>();
  private seq = 0;
  readonly dead: { job: Job; error: string }[] = [];

  async enqueue(kind: string, payload: unknown, dedupeKey?: string) {
    if (dedupeKey && ([...this.items, ...this.running.values()].some((j) => j.key === dedupeKey))) return null;
    const id = String(++this.seq);
    this.items.push({ id, kind, payload, attempts: 0, key: dedupeKey, runAfter: 0 });
    return id;
  }
  async claim() {
    const i = this.items.findIndex((j) => j.runAfter <= Date.now());
    if (i < 0) return null;
    const [j] = this.items.splice(i, 1);
    j.attempts++;
    this.running.set(j.id, j);
    return j;
  }
  async complete(job: Job) { this.running.delete(job.id); }
  async fail(job: Job, error: string) {
    const j = this.running.get(job.id);
    this.running.delete(job.id);
    if (j && j.attempts < MAX_ATTEMPTS) { this.items.push({ ...j, runAfter: 0 }); return "retry" as const; }
    this.dead.push({ job, error });
    return "dead" as const;
  }
  async depth() { return this.items.length; }
}
