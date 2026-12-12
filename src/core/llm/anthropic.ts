/** Native Anthropic Messages API client with tool use. */
import { ChatMessage, ChatOptions, ChatResponse, LLM, LLMError, ToolSpec } from "./types.ts";
import { withRetry, rateLimit } from "./openai.ts";

export class AnthropicLLM implements LLM {
  readonly provider = "anthropic";
  constructor(private apiKey: string, readonly model: string, private baseUrl = "https://api.anthropic.com") {}

  async chat(messages: ChatMessage[], tools: ToolSpec[], opts: ChatOptions = {}): Promise<ChatResponse> {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const wire: any[] = [];
    for (const m of messages) {
      if (m.role === "system") continue;
      if (m.role === "user") wire.push({ role: "user", content: m.content });
      else if (m.role === "assistant") {
        const content: any[] = [];
        if (m.content) content.push({ type: "text", text: m.content });
        for (const t of m.tool_calls ?? []) {
          let input: unknown = {};
          try { input = JSON.parse(t.arguments || "{}"); } catch { input = {}; }
          content.push({ type: "tool_use", id: t.id, name: t.name, input });
        }
        wire.push({ role: "assistant", content });
      } else {
        const block = { type: "tool_result", tool_use_id: m.tool_call_id, content: m.content };
        const last = wire[wire.length - 1];
        if (last?.role === "user" && Array.isArray(last.content) && last.content[0]?.type === "tool_result") last.content.push(block);
        else wire.push({ role: "user", content: [block] });
      }
    }
    const body: Record<string, unknown> = {
      model: this.model,
      system,
      messages: wire,
      max_tokens: opts.maxTokens ?? 2500,
      temperature: opts.temperature ?? 0.1,
    };
    if (tools.length) {
      body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
      const tc = opts.toolChoice;
      if (tc === "required") body.tool_choice = { type: "any" };
      else if (tc && typeof tc === "object") body.tool_choice = { type: "tool", name: tc.name };
    }
    return withRetry(async () => {
      await rateLimit();
      const res = await fetch(`${this.baseUrl}/v1/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify(body),
        signal: opts.signal ?? AbortSignal.timeout(120_000),
      });
      const text = await res.text();
      if (!res.ok) throw new LLMError(`anthropic ${res.status}: ${text.slice(0, 500)}`, res.status, res.status === 429 || res.status >= 500 || res.status === 529);
      const json = JSON.parse(text);
      return {
        content: (json.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join(""),
        toolCalls: (json.content ?? []).filter((c: any) => c.type === "tool_use").map((c: any) => ({ id: c.id, name: c.name, arguments: JSON.stringify(c.input ?? {}) })),
        usage: { inputTokens: json.usage?.input_tokens ?? 0, outputTokens: json.usage?.output_tokens ?? 0 },
        model: json.model ?? this.model,
        finishReason: json.stop_reason ?? "end_turn",
      };
    }, 5, "anthropic");
  }
}
