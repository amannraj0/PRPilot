/**
 * Job processing: clone → review → post → record.
 * Runs inside the GitHub Actions worker (or the docker-compose worker).
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { GitHubApp, GitHubError, RepoClient } from "../github/app.ts";
import { ReviewJob, MemoryJob } from "../github/webhook.ts";
import { inlineComments, summaryBody, checkConclusion, parseMarker } from "../github/format.ts";
import { git, Workspace } from "../core/workspace.ts";
import { reviewPullRequest, ReviewResult } from "../core/review.ts";
import { createSandbox } from "../core/sandbox.ts";
import { createLLM } from "../core/llm/index.ts";
import { loadAppCredentials, saveReview, setReviewUrl, PgMemoryStore, postedFindings } from "../store/store.ts";
import { hasDatabase } from "../store/db.ts";
import { EMPTY_MEMORY, FileMemoryStore, MemoryStore } from "../core/memory.ts";
import type { Job } from "../queue/queue.ts";

const log = (...a: unknown[]) => console.log(`[worker ${new Date().toISOString()}]`, ...a);

function memoryStore(): MemoryStore {
  return hasDatabase() ? new PgMemoryStore() : new FileMemoryStore(path.join(os.homedir(), ".prpilot", "memory.json"));
}

function redact(s: string, secret: string): string {
  return secret ? s.split(secret).join("***") : s;
}

async function appClient(): Promise<GitHubApp> {
  const creds = await loadAppCredentials();
  if (!creds) throw new Error("GitHub App is not configured (run the setup page or set GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY / GITHUB_WEBHOOK_SECRET)");
  return new GitHubApp(creds);
}

export async function cloneAt(token: string, owner: string, repo: string, number: number, headSha: string, baseSha: string): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "prpilot-clone-"));
  const dir = path.join(tmp, repo);
  const url = `https://x-access-token:${token}@github.com/${owner}/${repo}.git`;
  try {
    await git(tmp, ["clone", "--quiet", "--filter=blob:none", "--no-checkout", url, dir]);
    await git(dir, ["fetch", "--quiet", "origin", `+refs/pull/${number}/head:refs/remotes/origin/pr`, baseSha]);
    await git(dir, ["checkout", "--quiet", "--detach", headSha]);
    await git(dir, ["remote", "set-url", "origin", `https://github.com/${owner}/${repo}.git`]);
  } catch (e) {
    await fs.rm(tmp, { recursive: true, force: true });
    throw new Error(redact((e as Error).message, token));
  }
  return { dir, cleanup: () => fs.rm(tmp, { recursive: true, force: true }) };
}

export async function postReview(client: RepoClient, job: ReviewJob, r: ReviewResult, dashboardUrl?: string): Promise<string | undefined> {
  const { inline, outside } = inlineComments(r.findings);
  const body = summaryBody(r, outside, dashboardUrl);
  try {
    const res = await client.createReview(job.owner, job.repo, job.number, job.headSha, body, inline);
    return res.html_url;
  } catch (e) {
    // 422 = a line GitHub would not accept (e.g. the PR moved on). Fall back to
    // a summary-only review so the team still gets the findings.
    if (!(e instanceof GitHubError) || e.status !== 422) throw e;
    log("inline review rejected, posting summary only:", e.message);
    const all = summaryBody(r, r.findings, dashboardUrl);
    const res = await client.createReview(job.owner, job.repo, job.number, job.headSha, all, []);
    return res.html_url;
  }
}

export async function processReview(job: ReviewJob): Promise<{ reviewId?: number; findings: number }> {
  const app = await appClient();
  const client = await app.forInstallation(job.installationId);
  if (!job.headSha || !job.baseSha) {
    const pr = await client.getPull(job.owner, job.repo, job.number);
    job.headSha = pr.head.sha;
    job.baseSha = pr.base.sha;
    job.title = pr.title;
    job.body = pr.body ?? undefined;
    job.author = pr.user?.login;
  }
  const full = `${job.owner}/${job.repo}`;
  log(`review ${full}#${job.number} @ ${job.headSha.slice(0, 7)} (${job.trigger})`);
  let checkId: number | undefined;
  try { checkId = (await client.createCheck(job.owner, job.repo, job.headSha)).id; } catch (e) { log("check run not created:", (e as Error).message); }

  const clone = await cloneAt(client.token, job.owner, job.repo, job.number, job.headSha, job.baseSha);
  try {
    const mergeBase = (await git(clone.dir, ["merge-base", job.baseSha, job.headSha]).catch(() => ({ stdout: job.baseSha }))).stdout.trim() || job.baseSha;
    const ws = new Workspace(clone.dir, mergeBase, job.headSha);
    const memory = await memoryStore().load(full).catch(() => EMPTY_MEMORY);
    const sandbox = await createSandbox(undefined);
    const llm = job.mode === "baseline" ? null : createLLM();
    const alreadyPosted = hasDatabase() ? await postedFindings(full, job.number).catch(() => []) : [];
    const r = await reviewPullRequest({ ws, pr: { repo: full, number: job.number, title: job.title, body: job.body, author: job.author }, llm, sandbox, mode: job.mode, memory, alreadyPosted });
    log(`done: ${r.findings.length} findings, ${r.usage.steps} steps, $${r.usage.costUsd.toFixed(4)}, ${r.sandbox} sandbox`);

    let reviewId: number | undefined;
    const site = process.env.PUBLIC_URL?.replace(/\/$/, "");
    if (hasDatabase()) reviewId = await saveReview({ repo: full, number: job.number, headSha: job.headSha, title: job.title, author: job.author, trigger: job.trigger }, r);
    const dash = site && reviewId ? `${site}/reviews/${reviewId}` : undefined;
    const url = await postReview(client, job, r, dash);
    if (reviewId && url) await setReviewUrl(reviewId, url);
    if (checkId) {
      const title = r.complete === false ? "Review did not finish" : r.findings.length ? `${r.findings.length} finding${r.findings.length === 1 ? "" : "s"}` : "No issues found";
      await client.completeCheck(job.owner, job.repo, checkId, checkConclusion(r), title, summaryBody(r, r.findings, dash), dash).catch((e) => log("check update failed:", e.message));
    }
    return { reviewId, findings: r.findings.length };
  } catch (e) {
    if (checkId) await client.completeCheck(job.owner, job.repo, checkId, "neutral", "PR Pilot could not finish", redact((e as Error).message, client.token)).catch(() => {});
    if (hasDatabase()) await saveReview({ repo: full, number: job.number, headSha: job.headSha, title: job.title, author: job.author, trigger: job.trigger }, null, { error: redact((e as Error).message, client.token) }).catch(() => {});
    throw e;
  } finally {
    await clone.cleanup();
  }
}

export async function processMemory(job: MemoryJob): Promise<void> {
  const app = await appClient();
  const client = await app.forInstallation(job.installationId);
  const full = `${job.owner}/${job.repo}`;
  const store = memoryStore();
  if (job.command.kind === "remember") {
    await store.addConvention(full, job.command.text, job.user);
    await client.replyToReviewComment(job.owner, job.repo, job.number, job.inReplyTo ?? job.commentId, `Noted. I will apply this convention to future reviews of \`${full}\`:\n> ${job.command.text}`).catch(() => {});
    return;
  }
  if (!job.inReplyTo) {
    await client.replyToReviewComment(job.owner, job.repo, job.number, job.commentId, "Reply to one of my review comments with `@prpilot false positive` so I know which finding you mean.").catch(() => {});
    return;
  }
  const parent = await client.getReviewComment(job.owner, job.repo, job.inReplyTo);
  const marker = parseMarker(parent.body ?? "");
  if (!marker) return;
  await store.suppress(full, marker.title, { path: marker.path, reason: job.command.reason, by: job.user });
  await client.replyToReviewComment(job.owner, job.repo, job.number, job.inReplyTo, `Thanks @${job.user}. I marked **${marker.title}** as a false positive and will not raise it again in this repository.`).catch(() => {});
}

export async function processJob(job: Job): Promise<void> {
  const p = job.payload as ReviewJob | MemoryJob;
  if (p.kind === "review") await processReview(p);
  else if (p.kind === "memory") await processMemory(p);
  else throw new Error(`unknown job kind ${(p as { kind: string }).kind}`);
}
