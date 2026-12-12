/**
 * GitHub App authentication and the handful of REST calls PR Pilot needs.
 * No SDK: plain fetch, so the whole flow is visible and easy to test.
 */
import crypto from "node:crypto";

const API = process.env.GITHUB_API_URL ?? "https://api.github.com";

export interface AppCredentials {
  appId: string;
  privateKey: string;
  webhookSecret: string;
  slug?: string;
  clientId?: string;
  clientSecret?: string;
  htmlUrl?: string;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** RS256 JWT that identifies the App itself (valid 9 minutes). */
export function appJwt(appId: string, privateKeyPem: string, now = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }));
  const sig = crypto.createSign("RSA-SHA256").update(`${header}.${payload}`).sign(privateKeyPem);
  return `${header}.${payload}.${b64url(sig)}`;
}

export class GitHubError extends Error {
  constructor(message: string, readonly status: number, readonly body?: unknown) {
    super(message);
  }
}

export async function gh<T = any>(method: string, path: string, token: string | null, body?: unknown, opts: { accept?: string } = {}): Promise<T> {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    method,
    headers: {
      accept: opts.accept ?? "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "prpilot",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json: any = text;
  try { json = text ? JSON.parse(text) : null; } catch { /* plain text, e.g. diffs */ }
  if (!res.ok) throw new GitHubError(`GitHub ${method} ${path} -> ${res.status}: ${typeof json === "object" ? json?.message : text.slice(0, 200)}`, res.status, json);
  return json as T;
}

/** Exchange the manifest-flow code for the new App's credentials. */
export async function convertManifestCode(code: string): Promise<AppCredentials & { owner: string }> {
  const r = await gh("POST", `/app-manifests/${encodeURIComponent(code)}/conversions`, null);
  return { appId: String(r.id), slug: r.slug, privateKey: r.pem, webhookSecret: r.webhook_secret, clientId: r.client_id, clientSecret: r.client_secret, htmlUrl: r.html_url, owner: r.owner?.login ?? "" };
}

export class GitHubApp {
  private tokens = new Map<number, { token: string; expires: number }>();
  constructor(readonly creds: AppCredentials) {}

  jwt(): string {
    return appJwt(this.creds.appId, this.creds.privateKey);
  }

  async installationToken(installationId: number): Promise<string> {
    const hit = this.tokens.get(installationId);
    if (hit && hit.expires - Date.now() > 5 * 60_000) return hit.token;
    const r = await gh("POST", `/app/installations/${installationId}/access_tokens`, this.jwt());
    this.tokens.set(installationId, { token: r.token, expires: Date.parse(r.expires_at) });
    return r.token;
  }

  async installationFor(owner: string, repo: string): Promise<number> {
    const r = await gh("GET", `/repos/${owner}/${repo}/installation`, this.jwt());
    return r.id;
  }

  async forInstallation(installationId: number): Promise<RepoClient> {
    return new RepoClient(await this.installationToken(installationId));
  }
}

export interface ReviewCommentInput {
  path: string;
  line: number;
  start_line?: number;
  side: "RIGHT";
  start_side?: "RIGHT";
  body: string;
}

/** Calls made with an installation token. */
export class RepoClient {
  constructor(readonly token: string) {}

  getPull(owner: string, repo: string, n: number) {
    return gh("GET", `/repos/${owner}/${repo}/pulls/${n}`, this.token);
  }

  createCheck(owner: string, repo: string, headSha: string, name = "PR Pilot") {
    return gh("POST", `/repos/${owner}/${repo}/check-runs`, this.token, { name, head_sha: headSha, status: "in_progress", started_at: new Date().toISOString() });
  }

  completeCheck(owner: string, repo: string, id: number, conclusion: "success" | "neutral" | "failure" | "action_required", title: string, summary: string, detailsUrl?: string) {
    return gh("PATCH", `/repos/${owner}/${repo}/check-runs/${id}`, this.token, {
      status: "completed", conclusion, completed_at: new Date().toISOString(),
      ...(detailsUrl ? { details_url: detailsUrl } : {}),
      output: { title: title.slice(0, 250), summary: summary.slice(0, 60_000) },
    });
  }

  createReview(owner: string, repo: string, n: number, commitId: string, body: string, comments: ReviewCommentInput[]) {
    return gh("POST", `/repos/${owner}/${repo}/pulls/${n}/reviews`, this.token, { commit_id: commitId, event: "COMMENT", body, comments });
  }

  commentOnIssue(owner: string, repo: string, n: number, body: string) {
    return gh("POST", `/repos/${owner}/${repo}/issues/${n}/comments`, this.token, { body });
  }

  getReviewComment(owner: string, repo: string, id: number) {
    return gh("GET", `/repos/${owner}/${repo}/pulls/comments/${id}`, this.token);
  }

  replyToReviewComment(owner: string, repo: string, n: number, commentId: number, body: string) {
    return gh("POST", `/repos/${owner}/${repo}/pulls/${n}/comments/${commentId}/replies`, this.token, { body });
  }

  react(owner: string, repo: string, kind: "issue" | "review", commentId: number, content: "+1" | "eyes" | "rocket") {
    const p = kind === "issue" ? `/repos/${owner}/${repo}/issues/comments/${commentId}/reactions` : `/repos/${owner}/${repo}/pulls/comments/${commentId}/reactions`;
    return gh("POST", p, this.token, { content });
  }

  dispatchWorkflow(owner: string, repo: string, workflow: string, ref: string, inputs: Record<string, string> = {}) {
    return gh("POST", `/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`, this.token, { ref, inputs });
  }
}
