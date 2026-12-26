import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  MONGODB_DB: z.string().min(1).optional(),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional(),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/**
 * Validated environment. Resolved lazily so `next build` can import server
 * modules without a database configured; the first real use fails fast.
 */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

// ---------------------------------------------------------------------------
// AI providers (chat and embeddings are configured independently)
// ---------------------------------------------------------------------------

/** OpenAI-compatible presets. Every provider is reached through `/chat/completions` and `/embeddings`. */
export const AI_PROVIDERS = {
  groq: {
    baseUrl: "https://api.groq.com/openai/v1",
    model: "nomic-embed-text-v1_5",
    dimensions: 768,
    chatModel: "llama-3.3-70b-versatile",
    apiKeyEnv: "GROQ_API_KEY",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "text-embedding-3-small",
    dimensions: 1536,
    chatModel: "gpt-4o-mini",
    apiKeyEnv: "OPENAI_API_KEY",
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-embedding-001",
    dimensions: 3072,
    chatModel: "gemini-2.5-flash",
    apiKeyEnv: "GEMINI_API_KEY",
  },
} as const;

export type AiProvider = keyof typeof AI_PROVIDERS;

function parseProvider(raw: string, varName: string): AiProvider {
  const key = raw.trim().toLowerCase();
  if (!(key in AI_PROVIDERS)) {
    throw new Error(`${varName} must be "Groq", "OpenAI" or "Gemini" (got "${raw}")`);
  }
  return key as AiProvider;
}

/**
 * Legacy single toggle (AI_PROVIDER, case-insensitive; defaults to OpenAI).
 * Used as the fallback for both CHAT_PROVIDER and EMBEDDING_PROVIDER.
 */
export function getAiProvider(): AiProvider {
  return parseProvider(process.env.AI_PROVIDER || "openai", "AI_PROVIDER");
}

type Role = { providerVar: "CHAT_PROVIDER" | "EMBEDDING_PROVIDER"; baseUrlVar: "CHAT_BASE_URL" | "EMBEDDING_BASE_URL" };
const CHAT: Role = { providerVar: "CHAT_PROVIDER", baseUrlVar: "CHAT_BASE_URL" };
const EMBEDDING: Role = { providerVar: "EMBEDDING_PROVIDER", baseUrlVar: "EMBEDDING_BASE_URL" };

/**
 * Provider and endpoint for one role. The role-specific provider var wins
 * over AI_PROVIDER. The legacy AI_BASE_URL only applies when the role's
 * provider was *not* set explicitly, so e.g. a Gemini AI_BASE_URL can never
 * redirect CHAT_PROVIDER=Groq traffic.
 */
function resolveRole(role: Role): { provider: AiProvider; baseUrl: string } {
  const explicit = process.env[role.providerVar]?.trim();
  const provider = explicit ? parseProvider(explicit, role.providerVar) : getAiProvider();
  const baseUrl =
    process.env[role.baseUrlVar]?.trim() ||
    (!explicit && process.env.AI_BASE_URL?.trim()) ||
    AI_PROVIDERS[provider].baseUrl;
  return { provider, baseUrl: baseUrl.replace(/\/+$/, "") };
}

export function getChatProvider(): AiProvider {
  return resolveRole(CHAT).provider;
}

export function getEmbeddingProvider(): AiProvider {
  return resolveRole(EMBEDDING).provider;
}

export type EmbeddingConfig = {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  dimensions: number;
  /** Send `dimensions` in the request (OpenAI text-embedding-3 models can shorten vectors). */
  requestDimensions: boolean;
  indexName: string;
};

/**
 * Embedding settings from EMBEDDING_PROVIDER (falls back to AI_PROVIDER).
 * Does not require MONGODB_URI or an API key, so models and the index script
 * can use it.
 */
export function getEmbeddingConfig(): EmbeddingConfig {
  const { provider, baseUrl } = resolveRole(EMBEDDING);
  const preset = AI_PROVIDERS[provider];

  const model = process.env.EMBEDDING_MODEL?.trim() || preset.model;
  const explicitDims = process.env.EMBEDDING_DIMENSIONS?.trim();
  const dimensions = explicitDims
    ? z.coerce.number().int().min(1).max(8192).parse(explicitDims)
    : preset.dimensions;

  if (provider === "groq" && /nomic-embed-text/i.test(model) && dimensions !== 768) {
    throw new Error(`${model} produces 768-dimensional vectors; set EMBEDDING_DIMENSIONS=768 or leave it unset`);
  }

  return {
    provider,
    baseUrl,
    model,
    dimensions,
    requestDimensions: provider === "openai" && !!explicitDims && /^text-embedding-3/.test(model),
    indexName: process.env.VECTOR_INDEX_NAME || "chunk_vector_index",
  };
}

export type ChatConfig = { provider: AiProvider; baseUrl: string; model: string };

/** Chat (LLM) settings from CHAT_PROVIDER (falls back to AI_PROVIDER); CHAT_MODEL overrides the default. */
export function getChatConfig(): ChatConfig {
  const { provider, baseUrl } = resolveRole(CHAT);
  return {
    provider,
    baseUrl,
    model: process.env.CHAT_MODEL?.trim() || AI_PROVIDERS[provider].chatModel,
  };
}

export function getAiApiKey(provider: AiProvider): string {
  const name = AI_PROVIDERS[provider].apiKeyEnv;
  const key = process.env[name]?.trim();
  if (!key) throw new Error(`${name} is required for the ${provider} provider`);
  return key;
}
