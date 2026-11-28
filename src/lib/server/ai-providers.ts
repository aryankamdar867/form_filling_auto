/**
 * Free-tier AI providers FormFill can use. Pick one with AI_PROVIDER, or just set one key:
 *   GROQ_API_KEY        https://console.groq.com/keys        (recommended: free, fast, no card)
 *   OPENROUTER_API_KEY  https://openrouter.ai/keys           (free ":free" models, no card)
 *   GEMINI_API_KEY      https://aistudio.google.com/apikey   (Google Gemini free tier)
 * AI_MODEL overrides the provider's default model.
 */

export type ProviderId = "groq" | "openrouter" | "gemini";

interface ProviderInfo {
  id: ProviderId;
  label: string;
  keyEnv: string;
  defaultModel: string;
  keyUrl: string;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  groq: {
    id: "groq",
    label: "Groq",
    keyEnv: "GROQ_API_KEY",
    defaultModel: "openai/gpt-oss-120b",
    keyUrl: "https://console.groq.com/keys",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    keyEnv: "OPENROUTER_API_KEY",
    defaultModel: "meta-llama/llama-3.3-70b-instruct:free",
    keyUrl: "https://openrouter.ai/keys",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    keyEnv: "GEMINI_API_KEY",
    defaultModel: "gemini-2.5-flash",
    keyUrl: "https://aistudio.google.com/apikey",
  },
};

const ORDER: ProviderId[] = ["groq", "openrouter", "gemini"];

export interface ResolvedProvider {
  info: ProviderInfo;
  apiKey: string;
  model: string;
}

type Env = Record<string, string | undefined>;

/** Choose the provider from env: AI_PROVIDER if set, otherwise the first one with a key. */
export function resolveProvider(env: Env): ResolvedProvider | null {
  const wanted = env.AI_PROVIDER?.trim().toLowerCase() as ProviderId | undefined;
  const candidates = wanted && wanted in PROVIDERS ? [wanted] : ORDER;
  for (const id of candidates) {
    const info = PROVIDERS[id];
    const apiKey = env[info.keyEnv]?.trim();
    if (!apiKey) continue;
    const model = env.AI_MODEL?.trim() || (id === "gemini" ? env.GEMINI_MODEL?.trim() : "") || info.defaultModel;
    return { info, apiKey, model };
  }
  return null;
}

export class AiProviderError extends Error {
  constructor(
    public code: "AI_RATE_LIMITED" | "AI_FAILED",
    message: string,
    /** The requested model doesn't exist / was retired. */
    public modelUnavailable = false,
    /** The request was too big for the provider's per-request token limit (HTTP 413). */
    public tooLarge = false,
    /** Seconds the provider asked us to wait before retrying (HTTP 429). */
    public retryAfter: number | null = null,
  ) {
    super(message);
  }
}

/** Preferred text models per provider, best first. Providers retire models often, so this is only a hint. */
const PREFERRED_MODELS: Record<ProviderId, RegExp[]> = {
  groq: [/^openai\/gpt-oss-120b$/, /^qwen\/qwen3/, /^openai\/gpt-oss-20b$/, /llama-?3\.3-70b/, /llama/, /gpt-oss/],
  openrouter: [/:free$/],
  gemini: [/flash/],
};
/** Never pick these: speech, moderation and guard models. */
const NON_CHAT = /whisper|orpheus|tts|guard|safeguard|embed|allam|vision-only/i;

/** Choose a replacement model from the provider's live model list. Pure, for testing. */
export function pickFallbackModel(id: ProviderId, available: string[], exclude: string): string | null {
  const usable = available.filter((m) => m !== exclude && !NON_CHAT.test(m));
  for (const re of PREFERRED_MODELS[id]) {
    const hit = usable.find((m) => re.test(m));
    if (hit) return hit;
  }
  return usable[0] ?? null;
}

const OPENAI_COMPAT_BASE: Partial<Record<ProviderId, string>> = {
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

/** Remembered replacement when the configured model turned out to be retired (per server process). */
const fallbackCache = new Map<string, string>();

async function listModels(p: ResolvedProvider): Promise<string[]> {
  const base = OPENAI_COMPAT_BASE[p.info.id];
  if (!base) return [];
  try {
    const res = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${p.apiKey}` },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: { id?: string; active?: boolean }[] };
    return (data.data ?? []).filter((m) => m.active !== false && typeof m.id === "string").map((m) => m.id!);
  } catch {
    return [];
  }
}

/**
 * Send one prompt; returns the model's raw text reply. If the model has been retired,
 * picks a current one from the provider's model list and retries once.
 */
export async function completePrompt(p: ResolvedProvider, prompt: string): Promise<string> {
  const cacheKey = `${p.info.id}:${p.model}`;
  const cached = fallbackCache.get(cacheKey);
  if (cached) return requestOnce({ ...p, model: cached }, prompt);
  try {
    return await withRateLimitRetry(() => requestOnce(p, prompt));
  } catch (e) {
    if (!(e instanceof AiProviderError) || !e.modelUnavailable) throw e;
    const replacement = pickFallbackModel(p.info.id, await listModels(p), p.model);
    if (!replacement) throw e;
    fallbackCache.set(cacheKey, replacement);
    console.warn(`[FormFill] ${p.info.label} model "${p.model}" unavailable; using "${replacement}" instead.`);
    return withRateLimitRetry(() => requestOnce({ ...p, model: replacement }, prompt));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** On a per-minute rate limit, wait as long as the provider asks (up to 30s) and retry, at most twice. */
async function withRateLimitRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof AiProviderError) || e.code !== "AI_RATE_LIMITED" || attempt >= 2) throw e;
      const wait = Math.min(Math.max(e.retryAfter ?? 10, 1), 30);
      if ((e.retryAfter ?? 0) > 30) throw e; // daily quota, not worth waiting for
      await sleep(wait * 1000);
    }
  }
}

/** Upper bound on the reply size; ~20 short answers plus reasoning fit comfortably. */
export const MAX_OUTPUT_TOKENS = 2500;

async function requestOnce(p: ResolvedProvider, prompt: string): Promise<string> {
  const { info, apiKey, model } = p;
  let res: Response;
  try {
    if (info.id === "gemini") {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.4,
              responseMimeType: "application/json",
              maxOutputTokens: MAX_OUTPUT_TOKENS,
            },
          }),
          signal: AbortSignal.timeout(45_000),
          cache: "no-store",
        },
      );
    } else {
      // Groq and OpenRouter both speak the OpenAI chat-completions format.
      const base = OPENAI_COMPAT_BASE[info.id]!;
      res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          ...(info.id === "openrouter" ? { "X-Title": "FormFill" } : {}),
        },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          messages: [{ role: "user", content: prompt }],
          // Free tiers count max output tokens against the per-request limit, so keep it modest.
          max_tokens: MAX_OUTPUT_TOKENS,
          // gpt-oss models "think" before answering; low effort keeps that short.
          ...(/gpt-oss/.test(model) ? { reasoning_effort: "low" } : {}),
          // Groq supports strict JSON mode; for OpenRouter's varied free models we parse leniently instead.
          ...(info.id === "groq" ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(45_000),
        cache: "no-store",
      });
    }
  } catch {
    throw new AiProviderError("AI_FAILED", `Couldn't reach ${info.label}. Check your internet connection.`);
  }

  if (res.status === 429) {
    const ra = Number(res.headers.get("retry-after"));
    throw new AiProviderError(
      "AI_RATE_LIMITED",
      `${info.label} free-tier limit reached. Wait a minute and try again.`,
      false,
      false,
      Number.isFinite(ra) && ra > 0 ? ra : null,
    );
  }
  if (res.status === 413) {
    throw new AiProviderError("AI_FAILED", `This form is too large for ${info.label}'s free tier in one request.`, false, true);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403 || /API key not valid|invalid_api_key|API_KEY_INVALID/i.test(detail)) {
      throw new AiProviderError("AI_FAILED", `${info.label} rejected the API key. Check ${info.keyEnv} in .env.local.`);
    }
    if (res.status === 404 || /model_not_found|decommissioned|does not exist|not a valid model/i.test(detail)) {
      throw new AiProviderError(
        "AI_FAILED",
        `${info.label} model "${model}" isn't available. Set AI_MODEL in .env.local to a current model.`,
        true,
      );
    }
    throw new AiProviderError("AI_FAILED", `${info.label} returned HTTP ${res.status}.`);
  }

  const data = (await res.json().catch(() => null)) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    choices?: { message?: { content?: string } }[];
  } | null;
  return info.id === "gemini"
    ? (data?.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") ?? "")
    : (data?.choices?.[0]?.message?.content ?? "");
}
