import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { git } from "../src/core/workspace.ts";

/** Create a git repo with a base commit and a head commit. */
export async function tempRepo(base: Record<string, string>, head: Record<string, string | null>): Promise<{ dir: string; base: string; head: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "prpilot-test-"));
  const write = async (files: Record<string, string | null>) => {
    for (const [f, c] of Object.entries(files)) {
      const p = path.join(dir, f);
      if (c === null) { await fs.rm(p, { force: true }); continue; }
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, c);
    }
  };
  const id = ["-c", "user.email=t@t", "-c", "user.name=t"];
  await git(dir, ["init", "-q", "-b", "main"]);
  await write(base);
  await git(dir, ["add", "-A"]);
  await git(dir, [...id, "commit", "-qm", "base"]);
  const b = (await git(dir, ["rev-parse", "HEAD"])).stdout.trim();
  await write(head);
  await git(dir, ["add", "-A"]);
  await git(dir, [...id, "commit", "-qm", "head"]);
  const h = (await git(dir, ["rev-parse", "HEAD"])).stdout.trim();
  return { dir, base: b, head: h };
}
