/**
 * OpenAI-compatible chat completions with tool calling.
 * One client covers OpenAI, Vercel AI Gateway, Google Gemini, Groq,
 * OpenRouter and GitHub Models, because they all speak this wire format.
 */
import { ChatMessage, ChatOptions, ChatResponse, LLM, LLMError, ToolSpec } from "./types.ts";

export interface OpenAICompatConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  headers?: Record<string, string>;
  maxRetries?: number;
}

export async function withRetry<T>(fn: () => Promise<T>, maxRetries: number, label: string): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      const err = e as LLMError;
      attempt++;
      if (!err.retryable || attempt > maxRetries) throw e;
      const wait = Math.min(60_000, (err.status === 429 ? 8000 : 1000) * 2 ** (attempt - 1)) + Math.floor(Math.random() * 400);
      if (process.env.PRPILOT_DEBUG) console.error(`[${label}] retry ${attempt} in ${wait}ms: ${err.message}`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/** Spaces out requests when PRPILOT_RPM is set (free tiers allow ~10-15 requests/minute). */
let nextSlot = 0;
export async function rateLimit(): Promise<void> {
  const rpm = Number(process.env.PRPILOT_RPM ?? 0);
  if (!rpm) return;
  const gap = 60_000 / rpm;
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + gap;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

export class OpenAICompatLLM implements LLM {
  readonly provider: string;
  readonly model: string;
  private toolChoiceRequiredUnsupported = false;

  constructor(private cfg: OpenAICompatConfig) {
    this.provider = cfg.provider;
    this.model = cfg.model;
  }

  async chat(messages: ChatMessage[], tools: ToolSpec[], opts: ChatOptions = {}): Promise<ChatResponse> {
    const wire = messages.map((m) => {
      if (m.role === "assistant") {
        return {
          role: "assistant",
          content: m.content || (m.tool_calls?.length ? null : ""),
          ...(m.tool_calls?.length ? { tool_calls: m.tool_calls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: t.arguments }, ...(t.extra ? { extra_content: t.extra } : {}) })) } : {}),
        };
      }
      if (m.role === "tool") return { role: "tool", tool_call_id: m.tool_call_id, content: m.content };
      return { role: m.role, content: m.content };
    });
    let toolChoice: unknown = undefined;
    if (tools.length && opts.toolChoice) {
      if (typeof opts.toolChoice === "object") toolChoice = { type: "function", function: { name: opts.toolChoice.name } };
      else toolChoice = opts.toolChoice === "required" && this.toolChoiceRequiredUnsupported ? "auto" : opts.toolChoice;
    }
    const body: Record<string, unknown> = {
      model: this.model,
      messages: wire,
      temperature: opts.temperature ?? 0.1,
      max_tokens: opts.maxTokens ?? 2500,
    };
    if (tools.length) {
      body.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
      if (toolChoice !== undefined) body.tool_choice = toolChoice;
    }

    const call = async () => {
      await rateLimit();
      const res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.apiKey}`, ...this.cfg.headers },
        body: JSON.stringify(body),
        signal: opts.signal ?? AbortSignal.timeout(120_000),
      });
      const text = await res.text();
      if (!res.ok) {
        if (res.status === 400 && /tool_choice/i.test(text) && body.tool_choice) {
          this.toolChoiceRequiredUnsupported = true;
          body.tool_choice = "auto";
          throw new LLMError(`tool_choice unsupported, retrying with auto`, 400, true);
        }
        // A per-day quota will not recover within our retry window: fail fast.
        const daily = res.status === 429 && /per ?day|PerDay|daily/i.test(text);
        throw new LLMError(`${this.provider} ${res.status}: ${text.slice(0, 500)}`, res.status, !daily && (res.status === 429 || res.status >= 500));
      }
      let json: any;
      try { json = JSON.parse(text); } catch { throw new LLMError(`${this.provider}: non-JSON response: ${text.slice(0, 200)}`, res.status, true); }
      const choice = json.choices?.[0];
      if (!choice) throw new LLMError(`${this.provider}: response had no choices: ${text.slice(0, 300)}`, res.status, true);
      const msg = choice.message ?? {};
      return {
        content: typeof msg.content === "string" ? msg.content : Array.isArray(msg.content) ? msg.content.map((c: any) => c.text ?? "").join("") : "",
        toolCalls: (msg.tool_calls ?? []).map((t: any, i: number) => ({
          id: t.id || `call_${Date.now()}_${i}`,
          name: t.function?.name ?? "",
          arguments: typeof t.function?.arguments === "string" ? t.function.arguments : JSON.stringify(t.function?.arguments ?? {}),
          ...(t.extra_content ? { extra: t.extra_content } : {}),
        })),
        usage: { inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: json.usage?.completion_tokens ?? 0 },
        model: json.model ?? this.model,
        finishReason: choice.finish_reason ?? "stop",
      } satisfies ChatResponse;
    };
    return withRetry(call, this.cfg.maxRetries ?? 7, this.provider);
  }
}
