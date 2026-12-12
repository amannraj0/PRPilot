/**
 * Repo-level memory.
 *
 * Two sources are merged before every review:
 *  1. `.prpilot.yml` in the repository (written by the team, versioned).
 *  2. Learned memory (stored by PR Pilot): conventions the team taught it with
 *     "@prpilot remember: …" replies, and findings they marked as false
 *     positives with "@prpilot false positive" or a 👎 reaction. Suppressed
 *     findings are filtered out of future reviews of the same repository.
 */
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import { normaliseTitle } from "./findings.ts";

export const RepoConfigSchema = z.object({
  test_command: z.string().optional(),
  setup_command: z.string().optional(),
  image: z.string().optional(),
  ignore: z.array(z.string()).default([]),
  conventions: z.array(z.string()).default([]),
  max_comments: z.number().int().min(1).max(30).optional(),
  min_confidence: z.number().min(0).max(1).optional(),
  mode: z.enum(["single", "planner", "baseline"]).optional(),
  timeout_sec: z.number().int().min(10).max(600).optional(),
});
export type RepoConfig = z.infer<typeof RepoConfigSchema>;

export async function loadRepoConfig(root: string): Promise<{ config: RepoConfig; error?: string }> {
  for (const name of [".prpilot.yml", ".prpilot.yaml", ".github/prpilot.yml"]) {
    const p = path.join(root, name);
    if (!existsSync(p)) continue;
    try {
      const parsed = RepoConfigSchema.safeParse(YAML.parse(await fs.readFile(p, "utf8")) ?? {});
      if (parsed.success) return { config: parsed.data };
      return { config: RepoConfigSchema.parse({}), error: `${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` };
    } catch (e) {
      return { config: RepoConfigSchema.parse({}), error: `${name}: ${(e as Error).message}` };
    }
  }
  return { config: RepoConfigSchema.parse({}) };
}

export interface LearnedMemory {
  conventions: { text: string; addedBy?: string; at: string }[];
  suppressed: { title: string; key: string; path?: string; reason?: string; addedBy?: string; at: string }[];
}

export const EMPTY_MEMORY: LearnedMemory = { conventions: [], suppressed: [] };

export interface MemoryStore {
  load(repo: string): Promise<LearnedMemory>;
  addConvention(repo: string, text: string, by?: string): Promise<void>;
  suppress(repo: string, title: string, extra?: { path?: string; reason?: string; by?: string }): Promise<void>;
}

/** JSON-file memory, used by the CLI, the eval harness and tests. */
export class FileMemoryStore implements MemoryStore {
  constructor(private file: string) {}
  private async all(): Promise<Record<string, LearnedMemory>> {
    try { return JSON.parse(await fs.readFile(this.file, "utf8")); } catch { return {}; }
  }
  private async save(all: Record<string, LearnedMemory>) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(this.file, JSON.stringify(all, null, 2));
  }
  async load(repo: string): Promise<LearnedMemory> {
    return (await this.all())[repo] ?? structuredClone(EMPTY_MEMORY);
  }
  async addConvention(repo: string, text: string, by?: string) {
    const all = await this.all();
    const m = all[repo] ?? structuredClone(EMPTY_MEMORY);
    if (!m.conventions.some((c) => c.text === text)) m.conventions.push({ text, addedBy: by, at: new Date().toISOString() });
    all[repo] = m;
    await this.save(all);
  }
  async suppress(repo: string, title: string, extra: { path?: string; reason?: string; by?: string } = {}) {
    const all = await this.all();
    const m = all[repo] ?? structuredClone(EMPTY_MEMORY);
    const key = normaliseTitle(title);
    if (!m.suppressed.some((s) => s.key === key)) m.suppressed.push({ title, key, path: extra.path, reason: extra.reason, addedBy: extra.by, at: new Date().toISOString() });
    all[repo] = m;
    await this.save(all);
  }
}

/** Parse a PR comment for memory commands. */
export function parseMemoryCommand(body: string): { kind: "remember"; text: string } | { kind: "false-positive"; reason?: string } | null {
  const b = body.trim();
  const rem = /@prpilot\s+remember[:\s]+([\s\S]{3,500})/i.exec(b);
  if (rem) return { kind: "remember", text: rem[1].trim().split("\n")[0].trim() };
  const fp = /@prpilot\s+(?:false[\s-]?positive|fp|ignore this)\b[:\s]*([\s\S]{0,300})/i.exec(b);
  if (fp) return { kind: "false-positive", reason: fp[1].trim() || undefined };
  return null;
}
