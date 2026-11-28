import { NextResponse } from "next/server";
import { buildAiPrompt, extractJsonObject, sanitizeAiAnswers } from "@/lib/ai";
import { AiProviderError, completePrompt, resolveProvider } from "@/lib/server/ai-providers";
import type { AiAnswerRequest, AiAnswerResponse, AiErrorCode } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_QUESTIONS = 60;

function fail(code: AiErrorCode, message: string, status: number) {
  return NextResponse.json<AiAnswerResponse>({ ok: false, error: { code, message } }, { status });
}

/** Lets the UI know whether AI answering is available, without exposing any key. */
export function GET() {
  const p = resolveProvider(process.env);
  return NextResponse.json({ configured: !!p, provider: p?.info.label ?? null, model: p?.model ?? null });
}

function isRequest(v: unknown): v is AiAnswerRequest {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  return typeof r.formTitle === "string" && Array.isArray(r.questions) && !!r.context && typeof r.context === "object";
}

export async function POST(req: Request) {
  const provider = resolveProvider(process.env);
  if (!provider) {
    return fail(
      "AI_NOT_CONFIGURED",
      "AI answers aren't set up. Add a free GROQ_API_KEY (console.groq.com/keys) or OPENROUTER_API_KEY to .env.local and restart the server.",
      503,
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  if (!isRequest(body)) return fail("INVALID_REQUEST", "Missing form title, questions or context.", 400);
  if (body.questions.length === 0) {
    return NextResponse.json<AiAnswerResponse>({ ok: true, answers: {}, model: provider.model });
  }

  const questions = body.questions.slice(0, MAX_QUESTIONS);
  let text: string;
  try {
    text = await completePrompt(provider, buildAiPrompt({ ...body, questions }));
  } catch (e) {
    if (e instanceof AiProviderError) return fail(e.code, e.message, e.code === "AI_RATE_LIMITED" ? 429 : 502);
    return fail("AI_FAILED", "The AI request failed unexpectedly.", 502);
  }

  const parsed = extractJsonObject(text);
  if (!parsed) return fail("AI_FAILED", `${provider.info.label}'s reply couldn't be read as answers. Try again.`, 502);

  return NextResponse.json<AiAnswerResponse>({
    ok: true,
    answers: sanitizeAiAnswers(parsed, questions),
    model: `${provider.info.label} · ${provider.model}`,
  });
}
