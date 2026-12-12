/**
 * Webhook verification and routing. Pure functions: easy to unit test.
 */
import crypto from "node:crypto";
import { parseMemoryCommand } from "../core/memory.ts";

export function verifySignature(secret: string, rawBody: string | Buffer, header: string | undefined | null): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = Buffer.from("sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex"));
  const given = Buffer.from(header);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

export interface ReviewJob {
  kind: "review";
  installationId: number;
  owner: string;
  repo: string;
  number: number;
  headSha: string;
  baseSha: string;
  title: string;
  body?: string;
  author?: string;
  trigger: string;
  mode?: "single" | "planner" | "baseline";
}

export interface MemoryJob {
  kind: "memory";
  installationId: number;
  owner: string;
  repo: string;
  number: number;
  commentId: number;
  inReplyTo?: number;
  command: { kind: "remember"; text: string } | { kind: "false-positive"; reason?: string };
  user: string;
}

export type Routed =
  | { action: "enqueue"; job: ReviewJob | MemoryJob }
  | { action: "installation"; installationId: number; account: string; accountType: string; repos: string[]; event: string }
  | { action: "ignore"; reason: string };

const REVIEW_ACTIONS = new Set(["opened", "synchronize", "reopened", "ready_for_review"]);

export function routeEvent(event: string, p: any, botLogin?: string): Routed {
  if (event === "ping") return { action: "ignore", reason: "ping" };
  if (event === "installation" || event === "installation_repositories") {
    const repos = (p.repositories ?? p.repositories_added ?? []).map((r: any) => r.full_name);
    return { action: "installation", installationId: p.installation?.id, account: p.installation?.account?.login ?? "", accountType: p.installation?.account?.type ?? "", repos, event: `${event}.${p.action}` };
  }
  const installationId = p.installation?.id;
  if (!installationId) return { action: "ignore", reason: "no installation in payload" };
  const owner = p.repository?.owner?.login;
  const repo = p.repository?.name;

  if (event === "pull_request") {
    if (!REVIEW_ACTIONS.has(p.action)) return { action: "ignore", reason: `pull_request.${p.action}` };
    const pr = p.pull_request;
    if (pr.draft) return { action: "ignore", reason: "draft PR" };
    if (pr.state !== "open") return { action: "ignore", reason: "PR not open" };
    if (botLogin && pr.user?.login === botLogin) return { action: "ignore", reason: "PR opened by the bot" };
    return { action: "enqueue", job: { kind: "review", installationId, owner, repo, number: pr.number, headSha: pr.head.sha, baseSha: pr.base.sha, title: pr.title, body: pr.body ?? undefined, author: pr.user?.login, trigger: `pull_request.${p.action}` } };
  }

  if (event === "issue_comment" && p.action === "created" && p.issue?.pull_request) {
    const body: string = p.comment?.body ?? "";
    if (botLogin && p.comment?.user?.login === botLogin) return { action: "ignore", reason: "own comment" };
    const m = /@prpilot\s+review(?:\s+(planner|single|baseline))?/i.exec(body);
    if (!m) return { action: "ignore", reason: "comment without command" };
    // head/base SHAs are looked up by the worker (issue payloads do not include them).
    return { action: "enqueue", job: { kind: "review", installationId, owner, repo, number: p.issue.number, headSha: "", baseSha: "", title: p.issue.title, body: p.issue.body ?? undefined, author: p.issue.user?.login, trigger: "comment", mode: m[1]?.toLowerCase() as ReviewJob["mode"] } };
  }

  if (event === "pull_request_review_comment" && p.action === "created") {
    if (botLogin && p.comment?.user?.login === botLogin) return { action: "ignore", reason: "own comment" };
    const cmd = parseMemoryCommand(p.comment?.body ?? "");
    if (!cmd) return { action: "ignore", reason: "review comment without command" };
    return { action: "enqueue", job: { kind: "memory", installationId, owner, repo, number: p.pull_request.number, commentId: p.comment.id, inReplyTo: p.comment.in_reply_to_id, command: cmd, user: p.comment.user?.login ?? "" } };
  }
  return { action: "ignore", reason: `unhandled event ${event}` };
}
