import { NextResponse } from "next/server";
import { batchQuestions, buildAiPrompt, extractJsonObject, sanitizeAiAnswers } from "@/lib/ai";
import { AiProviderError, completePrompt, resolveProvider } from "@/lib/server/ai-providers";
import type { AiAnswerRequest, AiAnswerResponse, AiErrorCode, FormQuestion } from "@/lib/types";
import type { ResolvedProvider } from "@/lib/server/ai-providers";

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
  const answers: Record<string, string | string[]> = {};
  let firstError: AiProviderError | null = null;

  // Answer one batch; if the provider says it's too large, split it in half and try each part.
  const answerBatch = async (batch: FormQuestion[]): Promise<void> => {
    try {
      const text = await completePrompt(provider, buildAiPrompt({ ...body, questions: batch }));
      const parsed = extractJsonObject(text);
      if (!parsed) throw new AiProviderError("AI_FAILED", `${provider.info.label}'s reply couldn't be read as answers.`);
      Object.assign(answers, sanitizeAiAnswers(parsed, batch));
    } catch (e) {
      if (e instanceof AiProviderError && e.tooLarge && batch.length > 1) {
        const mid = Math.ceil(batch.length / 2);
        await answerBatch(batch.slice(0, mid));
        await answerBatch(batch.slice(mid));
        return;
      }
      throw e;
    }
  };

  // Sequential on purpose: free tiers limit tokens per minute, and completePrompt waits out 429s.
  for (const batch of batchQuestions(questions)) {
    try {
      await answerBatch(batch);
    } catch (e) {
      firstError = e instanceof AiProviderError ? e : new AiProviderError("AI_FAILED", "The AI request failed unexpectedly.");
      break; // a rate-limit or key problem will hit the remaining batches too
    }
  }

  const answered = Object.keys(answers).length;
  if (firstError && answered === 0) {
    return fail(firstError.code, firstError.message, firstError.code === "AI_RATE_LIMITED" ? 429 : 502);
  }
  return NextResponse.json<AiAnswerResponse>({
    ok: true,
    answers,
    model: modelLabel(provider),
    ...(firstError ? { note: `Some questions were skipped: ${firstError.message} Click "Fill remaining with AI" to retry.` } : {}),
  });
}

function modelLabel(p: ResolvedProvider) {
  return `${p.info.label} · ${p.model}`;
}
