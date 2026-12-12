/**
 * Sandboxed test execution.
 *
 * The PR under review is untrusted code: a pull request can change the test
 * suite itself, so running it is the same as running a stranger's program.
 * Every run therefore gets:
 *   - no network (`--network none`, or a fresh network namespace)
 *   - a CPU limit, a memory limit and a process-count limit
 *   - a wall-clock timeout, enforced from outside the sandbox
 *   - no Linux capabilities and no privilege escalation
 *   - a throwaway copy of the checkout, so nothing leaks into the next run
 */
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

const exec = promisify(execFile);

export interface SandboxLimits {
  timeoutSec: number;
  cpus: number;
  memoryMb: number;
  pids: number;
}

export const DEFAULT_LIMITS: SandboxLimits = {
  timeoutSec: Number(process.env.PRPILOT_TEST_TIMEOUT ?? 90),
  cpus: 1,
  memoryMb: 768,
  pids: 256,
};

export interface RunResult {
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  output: string;
  /** Which isolation actually applied (reported in traces). */
  isolation: string;
}

export interface Sandbox {
  readonly kind: string;
  run(dir: string, command: string, opts?: { image?: string; limits?: Partial<SandboxLimits>; network?: boolean }): Promise<RunResult>;
}

const MAX_OUTPUT = 200_000;

function collect(child: ReturnType<typeof spawn>, timeoutMs: number, onTimeout: () => void): Promise<{ code: number | null; out: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    let out = "";
    let timedOut = false;
    const add = (b: Buffer) => { if (out.length < MAX_OUTPUT) out += b.toString(); };
    child.stdout?.on("data", add);
    child.stderr?.on("data", add);
    const t = setTimeout(() => { timedOut = true; onTimeout(); }, timeoutMs);
    child.on("close", (code) => { clearTimeout(t); resolve({ code, out, timedOut }); });
    child.on("error", (e) => { clearTimeout(t); resolve({ code: null, out: out + `\n[sandbox error] ${e.message}`, timedOut }); });
  });
}

/** Copy the checkout so the test run cannot modify what the agent reads. */
async function scratchCopy(dir: string): Promise<string> {
  const dest = path.join(os.tmpdir(), `prpilot-run-${crypto.randomBytes(5).toString("hex")}`);
  await fs.cp(dir, dest, { recursive: true, filter: (src) => !src.split(path.sep).includes(".git") });
  return dest;
}

/** Docker: the production sandbox. */
export class DockerSandbox implements Sandbox {
  readonly kind = "docker";
  constructor(private defaultImage = "python:3.12-slim") {}

  async run(dir: string, command: string, opts: { image?: string; limits?: Partial<SandboxLimits>; network?: boolean } = {}): Promise<RunResult> {
    const lim = { ...DEFAULT_LIMITS, ...opts.limits };
    const work = await scratchCopy(dir);
    const name = `prpilot-${crypto.randomBytes(6).toString("hex")}`;
    const args = [
      "run", "--rm", "--name", name,
      "--network", opts.network ? "bridge" : "none",
      "--cpus", String(lim.cpus),
      "--memory", `${lim.memoryMb}m`, "--memory-swap", `${lim.memoryMb}m`,
      "--pids-limit", String(lim.pids),
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
      // Run as the host user that owns the scratch copy: no root inside, and
      // no CAP_DAC_OVERRIDE needed to read the files.
      ...(typeof process.getuid === "function" ? ["--user", `${process.getuid()}:${process.getgid!()}`] : []),
      "--tmpfs", "/tmp:rw,size=256m",
      "-e", "HOME=/tmp", "-e", "PYTHONDONTWRITEBYTECODE=1", "-e", "CI=1", "-e", "NO_COLOR=1",
      "-v", `${work}:/work`, "-w", "/work",
      opts.image ?? this.defaultImage,
      "sh", "-c", command,
    ];
    const started = Date.now();
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
    const r = await collect(child, lim.timeoutSec * 1000, () => { exec("docker", ["kill", name]).catch(() => {}); });
    await fs.rm(work, { recursive: true, force: true }).catch(() => {});
    return {
      exitCode: r.timedOut ? null : r.code,
      timedOut: r.timedOut,
      durationMs: Date.now() - started,
      output: r.out,
      isolation: `docker ${opts.image ?? this.defaultImage}, network=${opts.network ? "on" : "none"}, cpus=${lim.cpus}, mem=${lim.memoryMb}MB, pids=${lim.pids}, timeout=${lim.timeoutSec}s, non-root`,
    };
  }
}

/**
 * Process sandbox: used where Docker is unavailable (local laptops without
 * Docker, the eval harness on small machines). It still removes the network
 * with a fresh user+network namespace (`unshare -rn`) and applies CPU-time,
 * address-space and process limits with `prlimit`.
 */
export class ProcessSandbox implements Sandbox {
  readonly kind = "process";
  private static unshareOk: boolean | undefined;

  static async canIsolateNetwork(): Promise<boolean> {
    if (ProcessSandbox.unshareOk !== undefined) return ProcessSandbox.unshareOk;
    try { await exec("unshare", ["-rn", "true"]); ProcessSandbox.unshareOk = true; } catch { ProcessSandbox.unshareOk = false; }
    return ProcessSandbox.unshareOk;
  }

  async run(dir: string, command: string, opts: { image?: string; limits?: Partial<SandboxLimits>; network?: boolean } = {}): Promise<RunResult> {
    const lim = { ...DEFAULT_LIMITS, ...opts.limits };
    const work = await scratchCopy(dir);
    const isolate = !opts.network && (await ProcessSandbox.canIsolateNetwork());
    const hasPrlimit = existsSync("/usr/bin/prlimit");
    const argv: string[] = [];
    if (isolate) argv.push("unshare", "-rn");
    // RLIMIT_AS works for Python, but V8/WebAssembly reserve large virtual
    // ranges up front, so Node gets a heap cap instead.
    const isNode = (opts.image ?? "").startsWith("node");
    if (hasPrlimit) argv.push("prlimit", `--cpu=${lim.timeoutSec * lim.cpus}`, ...(isNode ? [] : [`--as=${lim.memoryMb * 4 * 1024 * 1024}`]), `--nproc=${lim.pids + 2048}`);
    argv.push("sh", "-c", command);
    const started = Date.now();
    const child = spawn(argv[0], argv.slice(1), {
      cwd: work,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: work, PYTHONDONTWRITEBYTECODE: "1", CI: "1", NO_COLOR: "1", LANG: "C.UTF-8", NODE_OPTIONS: `--max-old-space-size=${lim.memoryMb}` },
    });
    const r = await collect(child, lim.timeoutSec * 1000, () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { /* gone */ } });
    await fs.rm(work, { recursive: true, force: true }).catch(() => {});
    return {
      exitCode: r.timedOut ? null : r.code,
      timedOut: r.timedOut,
      durationMs: Date.now() - started,
      output: r.out,
      isolation: `process, network=${isolate ? "none (netns)" : opts.network ? "on" : "NOT ISOLATED"}, cpu-time=${lim.timeoutSec * lim.cpus}s, timeout=${lim.timeoutSec}s`,
    };
  }
}

export async function dockerAvailable(): Promise<boolean> {
  try { await exec("docker", ["info", "--format", "{{.ServerVersion}}"], { timeout: 5000 }); return true; } catch { return false; }
}

export async function createSandbox(kind: string | undefined, image?: string): Promise<Sandbox> {
  const want = kind ?? process.env.PRPILOT_SANDBOX ?? "auto";
  if (want === "docker") return new DockerSandbox(image);
  if (want === "process") return new ProcessSandbox();
  return (await dockerAvailable()) ? new DockerSandbox(image) : new ProcessSandbox();
}

/* ------------------------------------------------------------------ */
/* Test command detection and output summarising                       */
/* ------------------------------------------------------------------ */

export interface TestPlan {
  language: "python" | "node" | "unknown";
  command: string;
  /** How to narrow the run to one target; `{target}` is replaced. */
  targetCommand?: string;
  image: string;
}

export async function detectTestPlan(dir: string, override?: { command?: string; image?: string }): Promise<TestPlan> {
  const has = (f: string) => existsSync(path.join(dir, f));
  if (override?.command) {
    const lang = has("package.json") ? "node" : has("pyproject.toml") || has("setup.py") || has("tests") ? "python" : "unknown";
    return { language: lang, command: override.command, image: override.image ?? (lang === "node" ? "node:22-slim" : "python:3.12-slim") };
  }
  if (has("package.json")) {
    const pkg = JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8")) as { scripts?: Record<string, string> };
    const t = pkg.scripts?.test;
    const command = t && !/no test specified/.test(t) ? "npm test --silent" : "node --test";
    return { language: "node", command, targetCommand: "node --test {target}", image: override?.image ?? "node:22-slim" };
  }
  if (has("pyproject.toml") || has("setup.py") || has("setup.cfg") || has("tests") || has("test")) {
    return {
      language: "python",
      command: "python -m unittest discover -s tests -t . -q 2>&1 || python -m unittest discover -q",
      targetCommand: "python -m unittest -q {target}",
      image: override?.image ?? "python:3.12-slim",
    };
  }
  return { language: "unknown", command: "echo 'no test suite detected' && exit 0", image: override?.image ?? "python:3.12-slim" };
}

export interface TestSummary {
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  counts: { ran?: number; failed?: number; errors?: number; passed?: number };
  failures: { name: string; location?: { path: string; line: number }; message: string }[];
  tail: string;
}

function stripRoot(p: string, root: string): string {
  let out = p.startsWith(root + "/") ? p.slice(root.length + 1) : p;
  const k = out.indexOf("prpilot-run-");
  if (k >= 0) out = out.slice(out.indexOf("/", k) + 1);
  return out;
}

/** Parse unittest / node:test / pytest output into something compact for the model. */
export function summariseTestOutput(r: RunResult, repoRootInSandbox = "/work"): TestSummary {
  const out = r.output;
  const counts: TestSummary["counts"] = {};
  let m: RegExpExecArray | null;
  if ((m = /Ran (\d+) tests? in/.exec(out))) counts.ran = Number(m[1]);
  if ((m = /FAILED \((?:failures=(\d+))?(?:, )?(?:errors=(\d+))?/.exec(out))) { counts.failed = Number(m[1] ?? 0); counts.errors = Number(m[2] ?? 0); }
  if ((m = /# tests (\d+)/.exec(out))) counts.ran = Number(m[1]);
  if ((m = /# pass (\d+)/.exec(out))) counts.passed = Number(m[1]);
  if ((m = /# fail (\d+)/.exec(out))) counts.failed = Number(m[1]);
  if ((m = /(\d+) failed/.exec(out)) && counts.failed === undefined) counts.failed = Number(m[1]);
  if ((m = /(\d+) passed/.exec(out)) && counts.passed === undefined) counts.passed = Number(m[1]);

  const failures: TestSummary["failures"] = [];
  // unittest blocks: "FAIL: test_x (module.Class.test_x)" ... "File \"...\", line N"
  const blocks = out.split(/^={20,}$/m);
  for (const b of blocks) {
    const head = /^(FAIL|ERROR): (\S+)(?: \(([^)]+)\))?/m.exec(b);
    if (!head) continue;
    const frames = [...b.matchAll(/File "([^"]+)", line (\d+)/g)].map((f) => ({ path: f[1], line: Number(f[2]) }));
    const local = frames.filter((f) => !f.path.includes("/lib/python") && !f.path.includes("site-packages"));
    const loc = local[local.length - 1];
    const msgLines = b.trim().split("\n").filter((l) => l.trim() && !/^-{10,}$/.test(l));
    failures.push({
      name: head[3] ? `${head[3]}` : head[2],
      location: loc ? { path: stripRoot(loc.path, repoRootInSandbox), line: loc.line } : undefined,
      message: msgLines.slice(-3).join(" | ").slice(0, 400),
    });
  }
  // node:test: "not ok 2 - name" followed by a YAML block with "location: '/work/x.test.js:12:3'".
  // Parsed line by line (no backtracking-heavy regexes over untrusted output).
  const lines = out.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const head = /^\s*not ok \d+ - (.*)$/.exec(lines[i]);
    if (!head) continue;
    const bodyLines: string[] = [];
    for (let j = i + 1; j < lines.length && !/^\s*(?:ok|not ok) \d+ /.test(lines[j]) && !/^# /.test(lines[j]); j++) bodyLines.push(lines[j]);
    const body = bodyLines.join("\n");
    if (/^\s*# Subtest/m.test(body) && !body.includes("error:")) continue;
    const loc = /location: '([^']+):(\d+):\d+'/.exec(body);
    const errLine = bodyLines.findIndex((l) => /^\s*error:/.test(l));
    const errText = errLine >= 0 ? (bodyLines[errLine].replace(/^\s*error:\s*\|?-?\s*/, "") || bodyLines[errLine + 1] || "").trim().replace(/^['"]|['"]$/g, "") : "";
    const stack: { path: string; line: number }[] = [];
    for (const l of bodyLines) {
      const m = /(\/[^\s():]+\.m?[jt]s):(\d+):\d+/.exec(l);
      if (m && !m[1].includes("node_modules")) stack.push({ path: m[1], line: Number(m[2]) });
    }
    const where = stack[0] ?? (loc ? { path: loc[1], line: Number(loc[2]) } : undefined);
    failures.push({
      name: head[1].trim(),
      location: where ? { path: stripRoot(where.path, repoRootInSandbox), line: where.line } : undefined,
      message: errText.slice(0, 300),
    });
  }
  const tail = out.length > 3000 ? "…" + out.slice(-3000) : out;
  return { passed: r.exitCode === 0 && !r.timedOut, exitCode: r.exitCode, timedOut: r.timedOut, counts, failures: failures.slice(0, 10), tail };
}
