/**
 * Tracing: every model call and tool call becomes a step with timing, token
 * counts and cost, so a review can be replayed and debugged after the fact.
 */
export type StepKind = "llm" | "tool" | "info" | "error" | "post";

export interface TraceStep {
  i: number;
  kind: StepKind;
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

export class Tracer {
  readonly steps: TraceStep[] = [];
  private listeners: ((s: TraceStep) => void)[] = [];

  onStep(fn: (s: TraceStep) => void): void {
    this.listeners.push(fn);
  }

  record(step: Omit<TraceStep, "i">): TraceStep {
    const s = { ...step, i: this.steps.length } as TraceStep;
    this.steps.push(s);
    for (const l of this.listeners) {
      try { l(s); } catch { /* listeners must not break the run */ }
    }
    return s;
  }

  async span<T>(kind: StepKind, name: string, input: unknown, fn: () => Promise<T>, extra: (r: T) => Partial<TraceStep> = () => ({}), agent?: string): Promise<T> {
    const started = Date.now();
    try {
      const r = await fn();
      this.record({ kind, name, agent, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, input, ...extra(r) });
      return r;
    } catch (e) {
      this.record({ kind: "error", name, agent, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, input, error: (e as Error).message });
      throw e;
    }
  }

  info(name: string, output?: unknown, agent?: string): void {
    this.record({ kind: "info", name, agent, startedAt: new Date().toISOString(), durationMs: 0, output });
  }
}

/** Clip large values so traces stay small enough to store and render. */
export function clip(v: unknown, max = 4000): unknown {
  if (typeof v === "string") return v.length > max ? v.slice(0, max) + `… [+${v.length - max} chars]` : v;
  if (v && typeof v === "object") {
    const s = JSON.stringify(v);
    if (s.length <= max) return v;
    return s.slice(0, max) + `… [+${s.length - max} chars]`;
  }
  return v;
}
