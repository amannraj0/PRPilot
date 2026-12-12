/**
 * Cost control. Every model call is charged against a budget before the next
 * one is allowed; when a limit is hit the agent is told to submit what it has.
 */
import type { Usage } from "./llm/types.ts";

/** USD per 1M tokens [input, output]. List prices; override with PRPILOT_PRICE="in,out". */
export const PRICES: Record<string, [number, number]> = {
  "gpt-4.1-mini": [0.4, 1.6],
  "gpt-4.1-nano": [0.1, 0.4],
  "gpt-4o-mini": [0.15, 0.6],
  "gpt-5-mini": [0.25, 2.0],
  "gpt-5-nano": [0.05, 0.4],
  "claude-haiku-4-5": [1.0, 5.0],
  "claude-sonnet-4-5": [3.0, 15.0],
  "gemini-2.5-flash": [0.3, 2.5],
  "gemini-2.5-flash-lite": [0.1, 0.4],
  "gemini-2.0-flash": [0.1, 0.4],
  "llama-3.3-70b-versatile": [0.59, 0.79],
  "openai/gpt-oss-120b": [0.15, 0.75],
  "openai/gpt-oss-20b": [0.075, 0.3],
  scripted: [0, 0],
  baseline: [0, 0],
};

export function priceFor(model: string): [number, number] {
  const env = process.env.PRPILOT_PRICE;
  if (env) {
    const [a, b] = env.split(",").map(Number);
    if (Number.isFinite(a) && Number.isFinite(b)) return [a, b];
  }
  const bare = model.replace(/^(openai|anthropic|google|groq|meta-llama)\//, "");
  if (PRICES[model]) return PRICES[model];
  if (PRICES[bare]) return PRICES[bare];
  const key = Object.keys(PRICES).sort((a, b) => b.length - a.length).find((k) => bare.startsWith(k));
  return key ? PRICES[key] : [1, 4]; // unknown model: assume a mid-priced model so budgets stay conservative
}

export function costUsd(model: string, u: Usage): number {
  const [i, o] = priceFor(model);
  return (u.inputTokens * i + u.outputTokens * o) / 1_000_000;
}

export interface BudgetLimits {
  maxSteps: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  maxCostUsd: number;
  maxToolCalls: number;
  maxTestRuns: number;
}

export const DEFAULT_BUDGET: BudgetLimits = {
  maxSteps: 10,
  maxInputTokens: 250_000,
  maxOutputTokens: 20_000,
  maxCostUsd: 0.1,
  maxToolCalls: 24,
  maxTestRuns: 3,
};

export class Budget {
  steps = 0;
  inputTokens = 0;
  outputTokens = 0;
  costUsd = 0;
  toolCalls = 0;
  testRuns = 0;

  constructor(readonly limits: BudgetLimits = DEFAULT_BUDGET) {}

  charge(model: string, u: Usage): void {
    this.steps++;
    this.inputTokens += u.inputTokens;
    this.outputTokens += u.outputTokens;
    this.costUsd += costUsd(model, u);
  }

  /** Reason the run must stop now, or null. */
  exhausted(): string | null {
    const l = this.limits;
    if (this.steps >= l.maxSteps) return `step limit (${l.maxSteps})`;
    if (this.inputTokens >= l.maxInputTokens) return `input-token limit (${l.maxInputTokens})`;
    if (this.outputTokens >= l.maxOutputTokens) return `output-token limit (${l.maxOutputTokens})`;
    if (this.costUsd >= l.maxCostUsd) return `cost limit ($${l.maxCostUsd})`;
    if (this.toolCalls >= l.maxToolCalls) return `tool-call limit (${l.maxToolCalls})`;
    return null;
  }

  /** True when the next step should be the last one (forced submit). */
  nearlyExhausted(): boolean {
    const l = this.limits;
    return this.steps >= l.maxSteps - 1 || this.inputTokens >= l.maxInputTokens * 0.85 || this.costUsd >= l.maxCostUsd * 0.85 || this.toolCalls >= l.maxToolCalls - 1;
  }

  snapshot() {
    return { steps: this.steps, inputTokens: this.inputTokens, outputTokens: this.outputTokens, costUsd: Number(this.costUsd.toFixed(6)), toolCalls: this.toolCalls, testRuns: this.testRuns, limits: this.limits };
  }
}
