/** Turn ranked findings into GitHub review comments and a summary. */
import type { RankedFinding } from "../core/findings.ts";
import type { ReviewResult } from "../core/review.ts";
import type { ReviewCommentInput } from "./app.ts";

const ICON: Record<string, string> = { critical: "🛑", high: "🔴", medium: "🟠", low: "🟡", nit: "⚪" };

export const MARKER = "<!-- prpilot:finding";

/** The marker payload is base64url JSON, so nothing in a title can end the HTML comment early. */
function encodeMarker(v: { title: string; path: string }): string {
  return Buffer.from(JSON.stringify(v)).toString("base64url");
}

export function commentBody(f: RankedFinding): string {
  const parts = [
    `${ICON[f.severity] ?? ""} **${f.severity.toUpperCase()} · ${f.category}** — ${f.title}`,
    "",
    f.body,
  ];
  if (f.suggestion) parts.push("", "```suggestion", f.suggestion.replace(/\n$/, ""), "```");
  if (f.evidence) parts.push("", `<details><summary>Evidence</summary>\n\n\`\`\`\n${f.evidence}\n\`\`\`\n</details>`);
  parts.push("", `<sub>Confidence ${Math.round(f.confidence * 100)}%. Wrong? Reply \`@prpilot false positive\` and PR Pilot will not raise this again in this repo.</sub>`);
  parts.push(`${MARKER} ${encodeMarker({ title: f.title, path: f.path })} -->`);
  return parts.join("\n");
}

export function inlineComments(findings: RankedFinding[]): { inline: ReviewCommentInput[]; outside: RankedFinding[] } {
  const inline: ReviewCommentInput[] = [];
  const outside: RankedFinding[] = [];
  for (const f of findings) {
    if (!f.anchor) { outside.push(f); continue; }
    const c: ReviewCommentInput = { path: f.anchor.path, line: f.anchor.line, side: "RIGHT", body: commentBody(f) };
    if (f.anchor.startLine && f.anchor.startLine < f.anchor.line) { c.start_line = f.anchor.startLine; c.start_side = "RIGHT"; }
    inline.push(c);
  }
  return { inline, outside };
}

function shortReason(summary: string): string {
  if (/429|quota|rate.?limit/i.test(summary)) return "the model provider's rate limit or quota was reached";
  if (/401|403|api key|unauthor/i.test(summary)) return "the model API key was rejected";
  if (/timeout|timed out|ETIMEDOUT/i.test(summary)) return "the model API timed out";
  return "the model call failed";
}

export function summaryBody(r: ReviewResult, outside: RankedFinding[], dashboardUrl?: string): string {
  const counts = r.findings.reduce<Record<string, number>>((a, f) => ((a[f.severity] = (a[f.severity] ?? 0) + 1), a), {});
  const sev = ["critical", "high", "medium", "low", "nit"].filter((s) => counts[s]).map((s) => `${ICON[s]} ${counts[s]} ${s}`).join(" · ");
  const tests = r.tests.length
    ? r.tests.map((t) => `\`${t.ref}${t.target ? ` ${t.target}` : ""}\`: ${t.passed ? "✅ pass" : "❌ fail"}${t.counts.ran !== undefined ? ` (${t.counts.ran} ran)` : ""}`).join(", ")
    : "not run";
  const lines = [
    `### PR Pilot review`,
    "",
    r.complete === false ? "PR Pilot could not complete this review." : r.summary,
    "",
    r.findings.length ? `**Findings:** ${sev}` : r.repeated ? `**No new issues.** ${r.repeated} earlier comment${r.repeated === 1 ? "" : "s"} on this PR still appl${r.repeated === 1 ? "ies" : "y"}.` : r.complete === false ? `⚠️ **This review did not finish** (${shortReason(r.summary)}), so a lack of comments does not mean the change is correct. Comment \`@prpilot review\` to try again.` : "**No issues found.** ✅",
  ];
  if (outside.length) {
    lines.push("", "**Outside the diff:**");
    for (const f of outside) lines.push(`- ${ICON[f.severity]} \`${f.path}:${f.line}\` — **${f.title}**: ${f.body}`);
  }
  lines.push(
    "",
    `<sub>Tests: ${tests} · ${r.usage.steps} model steps, ${r.usage.toolCalls} tool calls · ${(r.usage.inputTokens + r.usage.outputTokens).toLocaleString("en-US")} tokens · $${r.usage.costUsd.toFixed(4)} · ${(r.durationMs / 1000).toFixed(1)}s · ${r.model}${dashboardUrl ? ` · [trace](${dashboardUrl})` : ""}</sub>`,
  );
  return lines.join("\n");
}

export function checkConclusion(r: ReviewResult): "success" | "neutral" {
  if (r.complete === false) return "neutral";
  return r.findings.some((f) => f.severity === "critical" || f.severity === "high") ? "neutral" : "success";
}

/** Recover the finding title from a PR Pilot comment body (for false-positive replies). */
export function parseMarker(body: string): { title: string; path: string } | null {
  const m = /<!-- prpilot:finding ([A-Za-z0-9_-]+) -->/.exec(body);
  if (!m) return null;
  try {
    const v = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8"));
    return typeof v?.title === "string" && typeof v?.path === "string" ? { title: v.title, path: v.path } : null;
  } catch {
    return null;
  }
}

/** The GitHub App manifest used by the one-click setup page. */
export function appManifest(baseUrl: string, name = "PR Pilot") {
  return {
    name,
    url: baseUrl,
    description: "Agentic code review: reads the diff, explores the repo with tools, runs tests in a sandbox and posts specific review comments.",
    hook_attributes: { url: `${baseUrl}/api/webhook`, active: true },
    redirect_url: `${baseUrl}/api/setup/callback`,
    setup_url: `${baseUrl}/setup?installed=1`,
    public: true,
    default_permissions: {
      contents: "read",
      pull_requests: "write",
      checks: "write",
      issues: "write",
      metadata: "read",
      actions: "write",
    },
    default_events: ["pull_request", "issue_comment", "pull_request_review_comment"],
  };
}
