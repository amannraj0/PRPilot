import { Queue, MemoryQueue } from "./queue.ts";
import { PostgresQueue } from "./postgres.ts";

let singleton: Queue | null = null;

/** QUEUE=redis uses REDIS_URL; otherwise Postgres when DATABASE_URL is set. */
export async function getQueue(): Promise<Queue> {
  if (singleton) return singleton;
  if (process.env.QUEUE === "redis" || (process.env.REDIS_URL && !process.env.DATABASE_URL)) {
    const { RedisQueue } = await import("./redis.ts");
    singleton = new RedisQueue();
  } else if (process.env.DATABASE_URL) {
    singleton = new PostgresQueue();
  } else {
    singleton = new MemoryQueue();
  }
  return singleton;
}

export * from "./queue.ts";
