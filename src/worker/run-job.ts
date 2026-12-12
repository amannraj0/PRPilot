/**
 * Worker entry point.
 *
 *   tsx src/worker/run-job.ts --drain          claim jobs until the queue is empty (GitHub Actions)
 *   tsx src/worker/run-job.ts --loop           poll forever (docker-compose)
 *   tsx src/worker/run-job.ts --payload f.json run one job from a file (debugging)
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { getQueue } from "../queue/index.ts";
import { processJob } from "./process.ts";
import { closeDb, hasDatabase } from "../store/db.ts";

const argv = process.argv.slice(2);
const workerId = `${os.hostname()}-${process.pid}`;
const deadline = Date.now() + Number(process.env.WORKER_MAX_MINUTES ?? 25) * 60_000;

async function runOne(): Promise<boolean> {
  const q = await getQueue();
  const job = await q.claim(workerId, 5000);
  if (!job) return false;
  console.log(`[worker] claimed job ${job.id} (${job.kind}, attempt ${job.attempts})`);
  try {
    await processJob(job);
    await q.complete(job);
    console.log(`[worker] job ${job.id} done`);
  } catch (e) {
    const outcome = await q.fail(job, (e as Error).stack ?? String(e));
    console.error(`[worker] job ${job.id} failed (${outcome}):`, (e as Error).message);
  }
  return true;
}

async function main() {
  if (argv.includes("--payload")) {
    const file = argv[argv.indexOf("--payload") + 1];
    const payload = JSON.parse(readFileSync(file, "utf8"));
    await processJob({ id: "manual", kind: payload.kind, payload, attempts: 1 });
    return;
  }
  if (!hasDatabase() && process.env.QUEUE !== "redis") throw new Error("Set DATABASE_URL (or QUEUE=redis with REDIS_URL) so the worker can find jobs.");
  if (argv.includes("--loop")) {
    for (;;) {
      const worked = await runOne().catch((e) => { console.error(e); return false; });
      if (!worked) await new Promise((r) => setTimeout(r, 2000));
    }
  }
  let n = 0;
  while (Date.now() < deadline && (await runOne())) n++;
  console.log(`[worker] drained ${n} job(s)`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => closeDb().catch(() => {}));
