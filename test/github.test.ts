import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import { verifySignature, routeEvent } from "../src/github/webhook.ts";
import { appJwt } from "../src/github/app.ts";
import { commentBody, inlineComments, parseMarker, summaryBody, appManifest } from "../src/github/format.ts";
import { parseMemoryCommand } from "../src/core/memory.ts";

const pr = (action: string, extra: any = {}) => ({ action, installation: { id: 7 }, repository: { name: "shop", owner: { login: "asha" } }, pull_request: { number: 4, draft: false, state: "open", title: "Add tiers", body: "b", user: { login: "dev" }, head: { sha: "h" }, base: { sha: "b" }, ...extra } });

describe("webhooks", () => {
  it("verifies HMAC signatures in constant time", () => {
    const body = '{"a":1}';
    const sig = "sha256=" + crypto.createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(verifySignature("s3cret", body, sig)).toBe(true);
    expect(verifySignature("wrong", body, sig)).toBe(false);
    expect(verifySignature("s3cret", body + " ", sig)).toBe(false);
    expect(verifySignature("s3cret", body, undefined)).toBe(false);
  });
  it("routes pull_request events to review jobs", () => {
    const r = routeEvent("pull_request", pr("opened"));
    expect(r).toMatchObject({ action: "enqueue", job: { kind: "review", installationId: 7, owner: "asha", repo: "shop", number: 4, headSha: "h", baseSha: "b" } });
    expect(routeEvent("pull_request", pr("closed")).action).toBe("ignore");
    expect(routeEvent("pull_request", pr("opened", { draft: true })).action).toBe("ignore");
    expect(routeEvent("pull_request", pr("opened", { user: { login: "prpilot[bot]" } }), "prpilot[bot]").action).toBe("ignore");
  });
  it("routes @prpilot commands", () => {
    const c = routeEvent("issue_comment", { action: "created", installation: { id: 7 }, repository: { name: "shop", owner: { login: "asha" } }, issue: { number: 4, pull_request: {}, title: "t" }, comment: { body: "@prpilot review planner", user: { login: "dev" } } });
    expect(c).toMatchObject({ action: "enqueue", job: { kind: "review", mode: "planner", trigger: "comment" } });
    const fp = routeEvent("pull_request_review_comment", { action: "created", installation: { id: 7 }, repository: { name: "shop", owner: { login: "asha" } }, pull_request: { number: 4 }, comment: { id: 99, in_reply_to_id: 98, body: "@prpilot false positive: we validate upstream", user: { login: "dev" } } });
    expect(fp).toMatchObject({ action: "enqueue", job: { kind: "memory", inReplyTo: 98, command: { kind: "false-positive", reason: "we validate upstream" } } });
  });
  it("parses memory commands", () => {
    expect(parseMemoryCommand("@prpilot remember: money is integer paise")).toEqual({ kind: "remember", text: "money is integer paise" });
    expect(parseMemoryCommand("@prpilot fp")).toEqual({ kind: "false-positive", reason: undefined });
    expect(parseMemoryCommand("thanks!")).toBeNull();
  });
});

describe("app auth", () => {
  it("signs an RS256 JWT GitHub can verify", () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const jwt = appJwt("123", privateKey, 1_700_000_000);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toEqual({ iat: 1_699_999_940, exp: 1_700_000_540, iss: "123" });
    expect(crypto.createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(s, "base64url"))).toBe(true);
  });
  it("builds a manifest with least-privilege permissions", () => {
    const m = appManifest("https://x.dev");
    expect(m.hook_attributes.url).toBe("https://x.dev/api/webhook");
    expect(m.default_permissions.contents).toBe("read");
  });
});

describe("formatting", () => {
  const f = { path: "a.py", line: 3, severity: "high" as const, category: "bug" as const, title: 'Off "by" one', body: "Explain", suggestion: "x = 1\n", confidence: 0.8, score: 3, mergedFrom: 1, anchor: { path: "a.py", line: 3, startLine: 2 } };
  it("renders a suggestion block and a recoverable marker", () => {
    const b = commentBody(f);
    expect(b).toContain("```suggestion\nx = 1\n```");
    expect(parseMarker(b)).toEqual({ title: 'Off "by" one', path: "a.py" });
  });
  it("splits inline vs outside-diff findings", () => {
    const { inline, outside } = inlineComments([f, { ...f, anchor: undefined, title: "elsewhere" }]);
    expect(inline[0]).toMatchObject({ path: "a.py", line: 3, start_line: 2, side: "RIGHT" });
    expect(outside[0].title).toBe("elsewhere");
  });
  it("summarises cost and tests", () => {
    const s = summaryBody({ summary: "ok", findings: [f], tests: [{ ref: "head", passed: false, counts: { ran: 3 }, failures: 1 }], usage: { steps: 3, toolCalls: 4, inputTokens: 1000, outputTokens: 200, costUsd: 0.0021 }, durationMs: 4200, model: "m" } as any, []);
    expect(s).toContain("🔴 1 high");
    expect(s).toContain("$0.0021");
    expect(s).toContain("`head`: ❌ fail (3 ran)");
  });
});

describe("incomplete reviews", () => {
  it("never reports 'no issues' when the model failed", () => {
    const r = { summary: "Review stopped early (error: gemini 429: quota per day)", findings: [], tests: [], usage: { steps: 3, toolCalls: 3, inputTokens: 1, outputTokens: 1, costUsd: 0 }, durationMs: 1, model: "m", complete: false } as any;
    const s = summaryBody(r, []);
    expect(s).not.toContain("No issues found");
    expect(s).toContain("did not finish");
    expect(s).toContain("rate limit or quota");
  });
});
