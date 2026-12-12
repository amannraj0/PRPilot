import { describe, it, expect } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryQueue } from "../src/queue/queue.ts";
import { FileMemoryStore, loadRepoConfig } from "../src/core/memory.ts";
import { encrypt, decrypt } from "../src/store/crypto.ts";
import { costUsd, priceFor } from "../src/core/budget.ts";
import { detectProvider } from "../src/core/llm/index.ts";
import { handle } from "../src/server/api.ts";

describe("queue", () => {
  it("dedupes pending jobs and retries failures up to the limit", async () => {
    const q = new MemoryQueue();
    expect(await q.enqueue("review", { n: 1 }, "k")).toBe("1");
    expect(await q.enqueue("review", { n: 1 }, "k")).toBeNull();
    for (let i = 0; i < 2; i++) expect(await q.fail((await q.claim())!, "boom")).toBe("retry");
    expect(await q.fail((await q.claim())!, "boom")).toBe("dead");
    expect(q.dead).toHaveLength(1);
  });
});

describe("memory", () => {
  it("stores conventions and suppressions per repo", async () => {
    const f = path.join(await fs.mkdtemp(path.join(os.tmpdir(), "mem-")), "m.json");
    const s = new FileMemoryStore(f);
    await s.addConvention("a/b", "Money is integer paise");
    await s.suppress("a/b", "Uses float for money", { by: "dev" });
    const m = await s.load("a/b");
    expect(m.conventions[0].text).toBe("Money is integer paise");
    expect(m.suppressed[0].key).toBe("float money uses");
    expect((await s.load("other")).conventions).toEqual([]);
  });
  it("loads and validates .prpilot.yml", async () => {
    const d = await fs.mkdtemp(path.join(os.tmpdir(), "cfg-"));
    await fs.writeFile(path.join(d, ".prpilot.yml"), "test_command: pytest -q\nignore: ['docs/**']\nconventions:\n  - Use integer paise\nmin_confidence: 0.7\n");
    expect((await loadRepoConfig(d)).config).toMatchObject({ test_command: "pytest -q", ignore: ["docs/**"], min_confidence: 0.7 });
    await fs.writeFile(path.join(d, ".prpilot.yml"), "min_confidence: 7\n");
    expect((await loadRepoConfig(d)).error).toMatch(/min_confidence/);
  });
});

describe("secrets and pricing", () => {
  it("encrypts with AES-GCM and detects tampering", () => {
    const t = encrypt("-----BEGIN KEY-----", "x".repeat(32));
    expect(decrypt(t, "x".repeat(32))).toBe("-----BEGIN KEY-----");
    expect(() => decrypt(t, "y".repeat(32))).toThrow();
  });
  it("prices models and picks a provider from env", () => {
    expect(priceFor("openai/gpt-4.1-mini")).toEqual([0.4, 1.6]);
    expect(costUsd("gpt-4.1-mini", { inputTokens: 1_000_000, outputTokens: 0 })).toBeCloseTo(0.4);
    expect(detectProvider({ GEMINI_API_KEY: "k" } as any)).toEqual({ provider: "gemini", model: "gemini-2.5-flash" });
    expect(detectProvider({ OPENAI_API_KEY: "k", PRPILOT_MODEL: "gpt-5-mini" } as any)).toEqual({ provider: "openai", model: "gpt-5-mini" });
    expect(detectProvider({} as any)).toBeNull();
  });
});

describe("api", () => {
  const req = (method: string, p: string, body = "", headers: Record<string, string> = {}) => handle({ method, path: p, query: new URL(`http://x${p}`).searchParams, headers, body });
  it("serves health, eval and demo reviews without a database", async () => {
    const h = JSON.parse((await req("GET", "/api/health")).body);
    expect(h.ok).toBe(true);
    const e = JSON.parse((await req("GET", "/api/eval")).body);
    expect(e.runs.length).toBeGreaterThan(0);
    expect((await req("GET", "/api/nope")).status).toBe(404);
  });
  it("refuses webhooks until the app is configured", async () => {
    expect((await req("POST", "/api/webhook", "{}", { "x-github-event": "ping" })).status).toBe(503);
  });
});
