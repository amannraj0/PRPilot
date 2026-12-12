/**
 * A fake model for tests: replays a fixed list of responses, or computes the
 * next response from the conversation so far. No network, fully deterministic.
 */
import { ChatMessage, ChatResponse, LLM, ToolSpec } from "./types.ts";

export type Script = (messages: ChatMessage[], tools: ToolSpec[], turn: number) => Partial<ChatResponse>;

export class ScriptedLLM implements LLM {
  readonly provider = "scripted";
  readonly model = "scripted";
  turn = 0;
  readonly calls: ChatMessage[][] = [];

  constructor(private script: Script | Partial<ChatResponse>[]) {}

  async chat(messages: ChatMessage[], tools: ToolSpec[]): Promise<ChatResponse> {
    this.calls.push(structuredClone(messages));
    const t = this.turn++;
    const r = Array.isArray(this.script) ? this.script[Math.min(t, this.script.length - 1)] : this.script(messages, tools, t);
    return {
      content: r.content ?? "",
      toolCalls: r.toolCalls ?? [],
      usage: r.usage ?? { inputTokens: JSON.stringify(messages).length / 4, outputTokens: 50 },
      model: "scripted",
      finishReason: r.finishReason ?? (r.toolCalls?.length ? "tool_calls" : "stop"),
    };
  }
}

export function call(name: string, args: unknown, id = `c_${name}_${Math.random().toString(36).slice(2, 8)}`) {
  return { id, name, arguments: JSON.stringify(args) };
}
