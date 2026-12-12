/** Pick a model provider from the environment. */
import { LLM } from "./types.ts";
import { OpenAICompatLLM } from "./openai.ts";
import { AnthropicLLM } from "./anthropic.ts";

interface Preset { baseUrl: string; keyEnv: string[]; model: string; headers?: Record<string, string> }

export const PRESETS: Record<string, Preset> = {
  openai: { baseUrl: "https://api.openai.com/v1", keyEnv: ["OPENAI_API_KEY"], model: "gpt-4.1-mini" },
  gateway: { baseUrl: "https://ai-gateway.vercel.sh/v1", keyEnv: ["AI_GATEWAY_API_KEY", "VERCEL_OIDC_TOKEN"], model: "openai/gpt-4.1-mini" },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], model: "gemini-2.5-flash" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", keyEnv: ["GROQ_API_KEY"], model: "openai/gpt-oss-120b" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", keyEnv: ["OPENROUTER_API_KEY"], model: "openai/gpt-4.1-mini", headers: { "x-title": "PR Pilot" } },
  github: { baseUrl: "https://models.github.ai/inference", keyEnv: ["GITHUB_MODELS_TOKEN"], model: "openai/gpt-4.1-mini" },
};

const ORDER = ["anthropic", "openai", "gateway", "gemini", "groq", "openrouter", "github"];

export interface ResolvedProvider { provider: string; model: string }

/** Which provider would be used, without creating a client (safe to log). */
export function detectProvider(env: NodeJS.ProcessEnv = process.env): ResolvedProvider | null {
  const forced = env.PRPILOT_LLM_PROVIDER;
  const candidates = forced ? [forced] : ORDER;
  for (const p of candidates) {
    if (p === "anthropic") {
      if (env.ANTHROPIC_API_KEY) return { provider: p, model: env.PRPILOT_MODEL || "claude-haiku-4-5" };
      continue;
    }
    const preset = PRESETS[p];
    if (preset && preset.keyEnv.some((k) => env[k])) return { provider: p, model: env.PRPILOT_MODEL || preset.model };
  }
  return null;
}

export function createLLM(env: NodeJS.ProcessEnv = process.env): LLM | null {
  const d = detectProvider(env);
  if (!d) return null;
  if (d.provider === "anthropic") return new AnthropicLLM(env.ANTHROPIC_API_KEY!, d.model);
  const preset = PRESETS[d.provider];
  const key = preset.keyEnv.map((k) => env[k]).find(Boolean)!;
  return new OpenAICompatLLM({ provider: d.provider, baseUrl: env.PRPILOT_LLM_BASE_URL || preset.baseUrl, apiKey: key, model: d.model, headers: preset.headers });
}

export * from "./types.ts";
