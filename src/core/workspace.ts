/**
 * A checked-out repository the agent is allowed to look at.
 *
 * Every path the model passes in goes through `resolveSafe`, so a tool call
 * like read_file("../../etc/passwd") cannot escape the checkout.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";

const run = promisify(execFile);

export interface GitResult {
  stdout: string;
  stderr: string;
}

export async function git(cwd: string, args: string[], opts: { maxBuffer?: number } = {}): Promise<GitResult> {
  const r = await run("git", args, { cwd, maxBuffer: opts.maxBuffer ?? 64 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return { stdout: r.stdout.toString(), stderr: r.stderr.toString() };
}

export interface SearchHit {
  path: string;
  line: number;
  text: string;
}

const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "build", ".venv", "venv", "__pycache__", ".next", ".turbo", "coverage", ".mypy_cache", ".pytest_cache"]);

export class Workspace {
  constructor(
    /** Absolute path of the checkout at the PR head. */
    readonly root: string,
    /** Commit (or ref) the PR is based on. */
    readonly baseRef: string,
    /** Commit (or ref) of the PR head. */
    readonly headRef: string = "HEAD",
  ) {}

  resolveSafe(p: string): string {
    const cleaned = p.replace(/^\/+/, "").replace(/^\.\//, "");
    const abs = path.resolve(this.root, cleaned);
    const rel = path.relative(this.root, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`path escapes the repository: ${p}`);
    if (rel.split(path.sep).includes(".git")) throw new Error(`.git is not readable: ${p}`);
    return abs;
  }

  async exists(p: string): Promise<boolean> {
    try { return existsSync(this.resolveSafe(p)); } catch { return false; }
  }

  async readText(p: string): Promise<string> {
    return fs.readFile(this.resolveSafe(p), "utf8");
  }

  /** Read a file with line numbers. Line numbers are 1-based and inclusive. */
  async readFile(p: string, start = 1, end?: number, maxLines = 300): Promise<{ path: string; start: number; end: number; total: number; text: string }> {
    const abs = this.resolveSafe(p);
    const stat = await fs.stat(abs).catch(() => null);
    if (!stat) throw new Error(`file not found: ${p}`);
    if (stat.isDirectory()) throw new Error(`${p} is a directory; use list_files`);
    if (stat.size > 2_000_000) throw new Error(`${p} is too large to read (${stat.size} bytes)`);
    const content = await fs.readFile(abs, "utf8");
    if (content.includes("\u0000")) throw new Error(`${p} looks like a binary file`);
    const all = content.split("\n");
    if (all.length > 0 && all[all.length - 1] === "") all.pop();
    const s = Math.max(1, Math.floor(start));
    let e = Math.min(all.length, Math.floor(end ?? s + maxLines - 1));
    if (e - s + 1 > maxLines) e = s + maxLines - 1;
    const width = String(e).length;
    const text = all.slice(s - 1, e).map((l, i) => `${String(s + i).padStart(width)}| ${l}`).join("\n");
    return { path: p, start: s, end: e, total: all.length, text };
  }

  /** Tracked files (falls back to a directory walk outside git). */
  async listFiles(dir = "", limit = 400): Promise<string[]> {
    const base = dir ? this.resolveSafe(dir) : this.root;
    let files: string[] = [];
    try {
      const r = await git(this.root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", path.relative(this.root, base) || "."]);
      files = r.stdout.split("\0").filter(Boolean);
    } catch {
      files = await this.walk(base);
    }
    files = files.filter((f) => !f.split("/").some((seg) => IGNORED_DIRS.has(seg))).sort();
    return files.slice(0, limit);
  }

  private async walk(dir: string, out: string[] = []): Promise<string[]> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (IGNORED_DIRS.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) await this.walk(abs, out);
      else out.push(path.relative(this.root, abs));
    }
    return out;
  }

  /** Search the code. `query` is a literal string unless `regex` is set. */
  async search(query: string, opts: { regex?: boolean; pathGlob?: string; maxResults?: number } = {}): Promise<{ hits: SearchHit[]; truncated: boolean }> {
    const max = opts.maxResults ?? 40;
    if (!query) throw new Error("query must not be empty");
    try {
      const args = ["--line-number", "--no-heading", "--color", "never", "--max-columns", "300", "--max-count", "20", "--glob", "!.git"];
      if (!opts.regex) args.push("--fixed-strings");
      if (opts.pathGlob) args.push("--glob", opts.pathGlob);
      args.push("--", query, ".");
      const r = await run("rg", args, { cwd: this.root, maxBuffer: 16 * 1024 * 1024 }).catch((e: { code?: number; stdout?: string }) => {
        if (e.code === 1) return { stdout: "" }; // no matches
        throw e;
      });
      const hits: SearchHit[] = [];
      for (const line of r.stdout.toString().split("\n")) {
        const m = /^(?:\.\/)?(.+?):(\d+):(.*)$/.exec(line);
        if (!m) continue;
        if (m[1].split("/").some((seg) => IGNORED_DIRS.has(seg))) continue;
        hits.push({ path: m[1], line: Number(m[2]), text: m[3].trim().slice(0, 240) });
      }
      hits.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
      return { hits: hits.slice(0, max), truncated: hits.length > max };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      return this.searchJs(query, opts.regex ?? false, max);
    }
  }

  private async searchJs(query: string, regex: boolean, max: number): Promise<{ hits: SearchHit[]; truncated: boolean }> {
    const re = regex ? new RegExp(query) : null;
    const hits: SearchHit[] = [];
    for (const f of await this.listFiles("", 5000)) {
      let text: string;
      try { text = await fs.readFile(path.join(this.root, f), "utf8"); } catch { continue; }
      if (text.includes("\u0000")) continue;
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (re ? re.test(lines[i]) : lines[i].includes(query)) {
          hits.push({ path: f, line: i + 1, text: lines[i].trim().slice(0, 240) });
          if (hits.length > max) return { hits: hits.slice(0, max), truncated: true };
        }
      }
    }
    return { hits, truncated: false };
  }

  /** Unified diff between the base and the head of the PR. */
  async diff(): Promise<string> {
    const r = await git(this.root, ["diff", "--no-color", "--no-ext-diff", "-U3", "--find-renames", `${this.baseRef}...${this.headRef}`]);
    return r.stdout;
  }

  /** A second checkout of the base commit (created on first use). */
  async baseCheckout(): Promise<string> {
    const dir = this.root.replace(/\/+$/, "") + ".base";
    if (!existsSync(dir)) {
      await git(this.root, ["worktree", "add", "--detach", dir, this.baseRef]);
    }
    return dir;
  }
}
