/** Provider-neutral chat + tool-calling types. */

export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON string, exactly as the model produced it. */
  arguments: string;
  /** Provider-specific data that must be echoed back (e.g. Gemini thought signatures). */
  extra?: unknown;
}

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; name: string; content: string };

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatResponse {
  content: string;
  toolCalls: ToolCall[];
  usage: Usage;
  model: string;
  finishReason: string;
}

export type ToolChoice = "auto" | "required" | "none" | { name: string };

export interface ChatOptions {
  toolChoice?: ToolChoice;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

export interface LLM {
  readonly provider: string;
  readonly model: string;
  chat(messages: ChatMessage[], tools: ToolSpec[], opts?: ChatOptions): Promise<ChatResponse>;
}

export class LLMError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = false) {
    super(message);
  }
}
