/**
 * Structured review output.
 *
 * The model never writes free text straight into the pull request. It must
 * call `submit_review` with JSON that matches `ReviewSchema`; anything that
 * fails validation is sent back to the model as an error to fix.
 */
import { z } from "zod";
import { DiffFile, snapToDiff } from "./diff.ts";

export const SEVERITIES = ["critical", "high", "medium", "low", "nit"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 5, high: 4, medium: 3, low: 2, nit: 1 };

export const CATEGORIES = ["bug", "security", "performance", "error-handling", "concurrency", "test", "maintainability", "style"] as const;

export const FindingSchema = z.object({
  path: z.string().min(1).describe("File path relative to the repo root, as shown in the diff"),
  line: z.number().int().positive().describe("Line number in the NEW version of the file that the comment is about"),
  end_line: z.number().int().positive().optional().describe("Optional last line of a multi-line range"),
  severity: z.enum(SEVERITIES).describe("critical = data loss/security/crash on common path; high = wrong result; medium = edge-case bug; low = risky; nit = style"),
  category: z.enum(CATEGORIES),
  title: z.string().min(4).max(120).describe("One-line summary of the problem"),
  body: z.string().min(10).max(1500).describe("Why it is wrong and what input triggers it. Be concrete."),
  suggestion: z.string().max(1500).optional().describe("Replacement code for the line range, if a fix is obvious"),
  confidence: z.number().min(0).max(1).describe("How sure you are this is a real problem (0-1)"),
  evidence: z.string().max(600).optional().describe("Tool output that supports the finding, e.g. a failing test"),
});
export type Finding = z.infer<typeof FindingSchema>;

export const ReviewSchema = z.object({
  summary: z.string().min(1).max(2000).describe("2-4 sentence overview of the change and the review"),
  findings: z.array(FindingSchema).max(25),
});
export type ReviewOutput = z.infer<typeof ReviewSchema>;

const DROP = new Set(["$schema", "minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minItems", "maxItems", "pattern", "format", "additionalProperties"]);

/**
 * Some providers (Gemini) reject schemas with many numeric/length bounds.
 * The model gets the structural schema; the full rules are still enforced by
 * zod when the answer comes back, and violations are returned for repair.
 */
export function simplifySchema(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(simplifySchema);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!DROP.has(k)) out[k] = simplifySchema(x);
    return out;
  }
  return v;
}

/** JSON schema handed to the model as the parameters of submit_review. */
export function reviewJsonSchema(): Record<string, unknown> {
  return simplifySchema(z.toJSONSchema(ReviewSchema, { target: "draft-7" })) as Record<string, unknown>;
}

export interface RankedFinding extends Finding {
  /** Where the comment will be anchored (snapped onto a diff line), if it can be inline. */
  anchor?: { path: string; line: number; startLine?: number };
  score: number;
  /** Ids of findings merged into this one. */
  mergedFrom: number;
  source?: string;
}

export interface RankOptions {
  minConfidence: number;
  maxComments: number;
  maxNits: number;
  /** Paths/globs the repo asked us to ignore (from memory/config). */
  ignorePaths?: string[];
  /** Normalised titles the team marked as false positives before. */
  suppressed?: string[];
}

export const DEFAULT_RANK: RankOptions = { minConfidence: 0.5, maxComments: 10, maxNits: 2 };

const STOP = new Set(["the", "a", "an", "is", "of", "to", "in", "on", "and", "or", "for", "when", "be", "this", "that", "it", "with", "not", "can", "may"]);
export function tokens(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[^a-z0-9_ ]+/g, " ").split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t)));
}
function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const uni = a.size + b.size - inter;
  return uni === 0 ? 0 : inter / uni;
}
export function normaliseTitle(t: string): string {
  return [...tokens(t)].sort().join(" ");
}

function globToRe(g: string): RegExp {
  const re = g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "§").replace(/\*/g, "[^/]*").replace(/§/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${re}$`);
}

/**
 * Deduplicate, filter and rank.
 * 1. Drop findings below the confidence bar, on ignored paths, or matching a
 *    previously suppressed false positive.
 * 2. Merge findings on the same file that describe the same thing: within
 *    3 lines with overlapping wording, or within 1 line with the same category.
 * 3. Score = severity weight x confidence (+ a bonus for tool evidence), sort,
 *    cap the number of nits and the total number of comments.
 */
export function dedupeAndRank(raw: (Finding & { source?: string })[], files: DiffFile[], opts: RankOptions = DEFAULT_RANK): { kept: RankedFinding[]; dropped: { finding: Finding; reason: string }[] } {
  const dropped: { finding: Finding; reason: string }[] = [];
  const ignore = (opts.ignorePaths ?? []).map(globToRe);
  const suppressed = new Set(opts.suppressed ?? []);
  const byPath = new Map(files.map((f) => [f.path, f]));

  const candidates: RankedFinding[] = [];
  for (const f of raw) {
    const path = f.path.replace(/^\.?\//, "").replace(/^[ab]\//, "");
    const finding = { ...f, path };
    if (finding.confidence < opts.minConfidence) { dropped.push({ finding, reason: `confidence ${finding.confidence} < ${opts.minConfidence}` }); continue; }
    if (ignore.some((re) => re.test(path))) { dropped.push({ finding, reason: "path ignored by repo config" }); continue; }
    if (suppressed.has(normaliseTitle(finding.title))) { dropped.push({ finding, reason: "previously marked as false positive" }); continue; }
    const file = byPath.get(path);
    let anchor: RankedFinding["anchor"];
    if (file && file.status !== "deleted") {
      const line = snapToDiff(file, finding.line);
      if (line !== undefined) {
        const end = finding.end_line && finding.end_line > line ? snapToDiff(file, finding.end_line, 0) : undefined;
        anchor = end && end > line ? { path, line: end, startLine: line } : { path, line };
      }
    }
    const evidenceBonus = finding.evidence ? 0.5 : 0;
    candidates.push({ ...finding, anchor, score: SEVERITY_WEIGHT[finding.severity] * finding.confidence + evidenceBonus, mergedFrom: 1 });
  }

  candidates.sort((a, b) => b.score - a.score);
  const merged: RankedFinding[] = [];
  for (const c of candidates) {
    const ct = tokens(c.title + " " + c.body.slice(0, 160));
    // Same place and (same kind of problem on the same line, or the same words).
    const dup = merged.find((m) => {
      if (m.path !== c.path) return false;
      const d = Math.abs(m.line - c.line);
      return (d <= 1 && m.category === c.category) || (d <= 3 && jaccard(tokens(m.title + " " + m.body.slice(0, 160)), ct) >= 0.3);
    });
    if (dup) {
      dup.mergedFrom++;
      if (!dup.evidence && c.evidence) dup.evidence = c.evidence;
      if (!dup.suggestion && c.suggestion) dup.suggestion = c.suggestion;
      dropped.push({ finding: c, reason: "duplicate" });
      continue;
    }
    merged.push(c);
  }

  const kept: RankedFinding[] = [];
  let nits = 0;
  for (const m of merged) {
    if (m.severity === "nit") {
      if (nits >= opts.maxNits) { dropped.push({ finding: m, reason: "nit cap" }); continue; }
      nits++;
    }
    if (kept.length >= opts.maxComments) { dropped.push({ finding: m, reason: "comment cap" }); continue; }
    kept.push(m);
  }
  return { kept, dropped };
}
