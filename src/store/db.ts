/** PostgreSQL access: one pool, schema applied on first use. */
import pg from "pg";
import { SCHEMA_SQL } from "./schema.ts";

let pool: pg.Pool | null = null;
let ready: Promise<void> | null = null;

export function hasDatabase(): boolean {
  return !!process.env.DATABASE_URL;
}

export function getPool(): pg.Pool {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  if (!pool) {
    const url = process.env.DATABASE_URL;
    const local = /localhost|127\.0\.0\.1|@postgres[:/]/.test(url);
    pool = new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX ?? 3), ssl: local ? undefined : { rejectUnauthorized: false }, idleTimeoutMillis: 10_000 });
  }
  return pool;
}

export async function db(): Promise<pg.Pool> {
  const p = getPool();
  ready ??= p.query(SCHEMA_SQL).then(() => undefined).catch((e) => { ready = null; throw e; });
  await ready;
  return p;
}

export async function closeDb(): Promise<void> {
  if (pool) await pool.end();
  pool = null;
  ready = null;
}

