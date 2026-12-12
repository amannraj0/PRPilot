export type Severity = "critical" | "high" | "medium" | "low" | "nit";

export interface Finding {
  path: string;
  line: number;
  end_line?: number;
  severity: Severity;
  category: string;
  title: string;
  body: string;
  suggestion?: string;
  confidence: number;
  evidence?: string;
  anchor?: { path: string; line: number; startLine?: number };
  source?: string;
}

export interface TraceStep {
  i: number;
  kind: "llm" | "tool" | "info" | "error" | "post";
  name: string;
  startedAt: string;
  durationMs: number;
  agent?: string;
  input?: unknown;
  output?: unknown;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  error?: string;
}

export interface Usage {
  steps: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  toolCalls: number;
  testRuns: number;
  limits?: { maxSteps: number; maxInputTokens: number; maxOutputTokens: number; maxCostUsd: number; maxToolCalls: number; maxTestRuns: number };
}

export interface Review {
  id: number | string;
  demo?: boolean;
  repo: string;
  pr_number: number;
  head_sha: string;
  title: string;
  author: string | null;
  trigger: string | null;
  mode: string;
  model: string;
  status: string;
  summary: string;
  findings: Finding[];
  dropped: number;
  tests: { ref: string; target?: string; passed: boolean; counts: Record<string, number>; failures: number }[];
  usage: Usage;
  diff: { files?: number; additions?: number; deletions?: number; paths?: string[] };
  duration_ms: number;
  review_url: string | null;
  error: string | null;
  created_at: string;
  groundTruth?: { file: string; line: number; category: string; severity: string; explain: string } | null;
  caught?: boolean | null;
  diffText?: string;
  trace?: TraceStep[];
}

export interface CaseScore {
  id: string;
  repo: string;
  kind: "bug" | "clean";
  caught: boolean | null;
  matched?: { title: string; line: number; severity: string; confidence: number };
  falsePositives: { path: string; line: number; title: string; severity: string }[];
  nits: number;
  findings: number;
  testsDetect: boolean | null;
  costUsd: number;
  steps: number;
  toolCalls: number;
  durationMs: number;
  stopReason: string;
}

export interface EvalRun {
  mode: "baseline" | "single" | "planner";
  model: string;
  sandbox: string;
  startedAt: string;
  cases: number;
  bugCases: number;
  cleanCases: number;
  caught: number;
  catchRate: number;
  falsePositives: number;
  precision: number;
  fpPerPR: number;
  cleanAlarmRate: number;
  catchRateTestDetectable: number | null;
  catchRateReasoningOnly: number | null;
  totalCostUsd: number;
  meanCostUsd: number;
  meanSteps: number;
  meanDurationMs: number;
  byRepo: Record<string, { caught: number; bugs: number }>;
  byCategory: Record<string, { caught: number; bugs: number }>;
  scores: CaseScore[];
}

export interface CaseMeta {
  id: string;
  repo: string;
  title: string;
  body: string;
  kind: "bug" | "clean";
  bug: null | { file: string; line: number; category: string; severity: string; explain: string };
}

export interface EvalSummary {
  generatedAt: string;
  cases: CaseMeta[];
  runs: EvalRun[];
}
