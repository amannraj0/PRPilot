/**
 * The agent loop (hand-written, no framework).
 *
 *   ┌──────────── observe ────────────┐
 *   │  model ──tool calls──▶ tools    │   repeat until submit_review,
 *   │    ▲                     │      │   or a budget limit forces it
 *   │    └──── tool results ◀──┘      │
 *   └─────────────────────────────────┘
 *
 * Guarantees:
 *  - bounded: step, token, cost, tool-call and test-run budgets
 *  - structured: the only way out is submit_review with schema-valid JSON
 *  - observable: every model call and tool call is a trace step
 */
import { z } from "zod";
import type { ChatMessage, LLM, ToolCall } from "./llm/types.ts";
import { Budget } from "./budget.ts";
import { Tracer, clip } from "./trace.ts";
import { ReviewOutput, ReviewSchema } from "./findings.ts";
import { ToolRunner, TOOL_SPECS } from "./tools.ts";

export interface LoopOptions {
  llm: LLM;
  runner: ToolRunner;
  budget: Budget;
  tracer: Tracer;
  system: string;
  user: string;
  tools: string[];
  agent?: string;
  /** Terminal tool and its schema (submit_review by default). */
  finish?: { name: string; schema: z.ZodTypeAny; spec?: (typeof TOOL_SPECS)[string] };
  /** Per-loop step cap on top of the shared budget (used by sub-agents). */
  maxSteps?: number;
}

export interface LoopResult<T> {
  output: T | null;
  stopReason: "submitted" | "budget" | "no-progress" | "error";
  steps: number;
  detail?: string;
}

function parseArgs(s: string): unknown {
  try { return JSON.parse(s || "{}"); } catch { return s; }
}

export async function runAgentLoop<T = ReviewOutput>(o: LoopOptions): Promise<LoopResult<T>> {
  const finish = o.finish ?? { name: "submit_review", schema: ReviewSchema };
  const toolSpecs = [...o.runner.specs(o.tools), finish.spec ?? TOOL_SPECS[finish.name]].filter(Boolean);
  const messages: ChatMessage[] = [
    { role: "system", content: o.system },
    { role: "user", content: o.user },
  ];
  const agent = o.agent ?? "reviewer";
  let localSteps = 0;
  let nudges = 0;
  let invalidSubmits = 0;

  for (;;) {
    const hardStop = o.budget.exhausted();
    const lastChance = o.budget.nearlyExhausted() || (o.maxSteps !== undefined && localSteps >= o.maxSteps - 1);
    if (hardStop && localSteps > 0) {
      o.tracer.info("budget-exhausted", { reason: hardStop }, agent);
      return { output: null, stopReason: "budget", steps: localSteps, detail: hardStop };
    }
    if (lastChance) {
      messages.push({ role: "user", content: `Budget almost used (${JSON.stringify(o.budget.snapshot())}). Stop exploring and call ${finish.name} now with what you have found.` });
    }

    let res;
    try {
      res = await o.tracer.span(
        "llm",
        `${o.llm.provider}:${o.llm.model}`,
        { messages: messages.length, lastChance },
        () => o.llm.chat(messages, toolSpecs, { toolChoice: lastChance ? { name: finish.name } : "required", maxTokens: 3000 }),
        (r) => ({
          inputTokens: r.usage.inputTokens,
          outputTokens: r.usage.outputTokens,
          output: { content: clip(r.content, 800), toolCalls: r.toolCalls.map((t) => ({ name: t.name, args: clip(parseArgs(t.arguments), 600) })) },
        }),
        agent,
      );
    } catch (e) {
      return { output: null, stopReason: "error", steps: localSteps, detail: (e as Error).message };
    }
    localSteps++;
    o.budget.charge(res.model || o.llm.model, res.usage);
    const lastStep = o.tracer.steps[o.tracer.steps.length - 1];
    if (lastStep) lastStep.costUsd = Number((o.budget.costUsd).toFixed(6));

    const calls: ToolCall[] = res.toolCalls;
    messages.push({ role: "assistant", content: res.content ?? "", tool_calls: calls.length ? calls : undefined });

    if (!calls.length) {
      if (++nudges > 2) return { output: null, stopReason: "no-progress", steps: localSteps, detail: "model kept answering without tools" };
      messages.push({ role: "user", content: `Use the tools to investigate, then call ${finish.name}. Do not answer in plain text.` });
      continue;
    }

    let submitted: T | null = null;
    for (const c of calls) {
      if (c.name === finish.name) {
        const parsed = finish.schema.safeParse(parseArgs(c.arguments));
        if (parsed.success) {
          submitted = parsed.data as T;
          messages.push({ role: "tool", tool_call_id: c.id, name: c.name, content: "accepted" });
          o.tracer.info(`${finish.name}:accepted`, clip(parsed.data, 3000), agent);
        } else {
          invalidSubmits++;
          const issues = parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
          o.tracer.record({ kind: "error", name: `${finish.name}:invalid`, agent, startedAt: new Date().toISOString(), durationMs: 0, error: issues });
          messages.push({ role: "tool", tool_call_id: c.id, name: c.name, content: `ERROR: output does not match the schema: ${issues}. Fix it and call ${finish.name} again.` });
        }
        continue;
      }
      o.budget.toolCalls++;
      const r = await o.tracer.span(
        "tool",
        c.name,
        clip(parseArgs(c.arguments), 600),
        () => o.runner.execute(c.name, c.arguments),
        (x) => ({ output: clip(x.text, 1500), ...(x.ok ? {} : { error: x.text.slice(0, 300) }) }),
        agent,
      );
      messages.push({ role: "tool", tool_call_id: c.id, name: c.name, content: r.cached ? `(cached) ${r.text}` : r.text });
    }
    if (submitted) return { output: submitted, stopReason: "submitted", steps: localSteps };
    if (invalidSubmits > 3) return { output: null, stopReason: "error", steps: localSteps, detail: "model could not produce schema-valid output" };
  }
}
