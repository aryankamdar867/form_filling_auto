import { describe, expect, it } from "vitest";
import { pickFallbackModel, resolveProvider } from "@/lib/server/ai-providers";

describe("resolveProvider", () => {
  it("returns null with no keys", () => {
    expect(resolveProvider({})).toBeNull();
    expect(resolveProvider({ GROQ_API_KEY: "  " })).toBeNull();
  });
  it("picks the first configured provider (Groq → OpenRouter → Gemini)", () => {
    expect(resolveProvider({ GEMINI_API_KEY: "g", OPENROUTER_API_KEY: "o" })?.info.id).toBe("openrouter");
    expect(resolveProvider({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q" })).toMatchObject({
      apiKey: "q",
      model: "openai/gpt-oss-120b",
    });
  });
  it("honours AI_PROVIDER and AI_MODEL", () => {
    const p = resolveProvider({ AI_PROVIDER: "Gemini", GEMINI_API_KEY: "g", GROQ_API_KEY: "q", AI_MODEL: "m1" });
    expect(p).toMatchObject({ apiKey: "g", model: "m1" });
    expect(p?.info.id).toBe("gemini");
  });
  it("returns null when the forced provider has no key", () => {
    expect(resolveProvider({ AI_PROVIDER: "openrouter", GROQ_API_KEY: "q" })).toBeNull();
  });
  it("keeps GEMINI_MODEL working for Gemini", () => {
    expect(resolveProvider({ GEMINI_API_KEY: "g", GEMINI_MODEL: "gm" })?.model).toBe("gm");
  });
});

describe("pickFallbackModel", () => {
  const groqModels = [
    "allam-2-7b",
    "canopylabs/orpheus-v1-english",
    "meta-llama/llama-prompt-guard-2-86m",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "openai/gpt-oss-safeguard-20b",
    "qwen/qwen3.8-27b",
    "whisper-large-v3",
  ];
  it("prefers the strongest chat model and skips speech/guard models", () => {
    expect(pickFallbackModel("groq", groqModels, "llama-3.3-70b-versatile")).toBe("openai/gpt-oss-120b");
    expect(pickFallbackModel("groq", groqModels, "openai/gpt-oss-120b")).toBe("qwen/qwen3.8-27b");
    expect(pickFallbackModel("groq", ["whisper-large-v3", "allam-2-7b"], "x")).toBeNull();
  });
  it("picks a :free model on OpenRouter", () => {
    expect(pickFallbackModel("openrouter", ["paid/model", "some/model:free"], "x")).toBe("some/model:free");
  });
});
