import { coerceToQuestion, isAnswered } from "./autofill";
import type { AiAnswerRequest, AnswerMap, FormQuestion } from "./types";
import { OTHER_OPTION } from "./types";

/** Describe one question compactly for the model. */
function describeQuestion(q: FormQuestion): Record<string, unknown> {
  const d: Record<string, unknown> = { id: q.entryId, question: q.title, type: q.type, required: q.required };
  if (q.description) d.help = q.description.length > 300 ? `${q.description.slice(0, 300)}…` : q.description;
  if (q.options.length) d.options = q.options.map((o) => o.label);
  if (q.hasOther) d.allowsOther = true;
  if (q.scaleLabels) d.scale = q.scaleLabels;
  return d;
}

/**
 * Split questions into batches small enough for free-tier per-request token limits
 * (Groq's free tier allows ~8k tokens per request including the reply).
 */
export function batchQuestions(questions: FormQuestion[], maxChars = 6000, maxCount = 15): FormQuestion[][] {
  const batches: FormQuestion[][] = [];
  let current: FormQuestion[] = [];
  let size = 0;
  for (const q of questions) {
    const len = JSON.stringify(describeQuestion(q)).length;
    if (current.length && (size + len > maxChars || current.length >= maxCount)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(q);
    size += len;
  }
  if (current.length) batches.push(current);
  return batches;
}

/** Build the prompt sent to the model. Pure, so it can be unit-tested. */
export function buildAiPrompt(req: AiAnswerRequest): string {
  const ctx = Object.entries(req.context)
    .filter(([, v]) => v.trim() !== "")
    .map(([k, v]) => `- ${k}: ${v}`)
    .join("\n");

  return [
    "You are filling in a Google Form on behalf of the user. Answer each question as the user would, in first person, briefly and plausibly.",
    "Rules:",
    "- Use the user's details below whenever they are relevant. Never invent contact details (email, phone, ID numbers); leave those as an empty string if unknown.",
    "- For multiple_choice, dropdown and linear_scale: answer with exactly one of the listed options, copied verbatim.",
    "- For checkboxes: answer with an array of one or more listed options, copied verbatim.",
    "- If allowsOther is true and no option fits, you may answer with any short text instead.",
    "- For date: YYYY-MM-DD. For time: HH:MM (24-hour).",
    "- For short_text keep it under 15 words; for paragraph 1-3 sentences.",
    "- If you truly cannot answer a question, use an empty string.",
    'Respond with ONLY a JSON object mapping each question id to its answer, e.g. {"entry.123": "Yes", "entry.456": ["A", "B"]}.',
    "",
    `Form title: ${req.formTitle}`,
    req.formDescription ? `Form description: ${req.formDescription}` : "",
    "",
    "About the user:",
    ctx || "- (no details provided)",
    "",
    "Questions:",
    JSON.stringify(req.questions.map(describeQuestion)),
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n");
}

/** Pull a JSON object out of model output (tolerates ```json fences and stray prose). */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const v = JSON.parse(body.slice(start, end + 1)) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Keep only string / string[] values for known question ids. */
export function sanitizeAiAnswers(
  raw: Record<string, unknown>,
  questions: Pick<FormQuestion, "entryId">[],
): Record<string, string | string[]> {
  const ids = new Set(questions.map((q) => q.entryId));
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!ids.has(k)) continue;
    if (typeof v === "string" || typeof v === "number") out[k] = String(v).trim();
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string" || typeof x === "number").map(String);
  }
  return out;
}

/**
 * Merge AI answers into the current answers: only fills questions that are still empty,
 * and only with values that are valid for the question (options are matched case-insensitively).
 */
export function applyAiAnswers(
  questions: FormQuestion[],
  current: AnswerMap,
  ai: Record<string, string | string[]>,
): { answers: AnswerMap; filled: number } {
  const answers: AnswerMap = { ...current };
  let filled = 0;
  for (const q of questions) {
    if (isAnswered(answers[q.entryId])) continue;
    const v = ai[q.entryId];
    if (v === undefined) continue;
    const raw = Array.isArray(v) ? v.join(", ") : v;
    if (raw.trim() === "") continue;
    const coerced = coerceToQuestion(q, raw);
    if (!coerced) continue;
    // A model answer that only landed in "Other" for a single-choice question is fine; for
    // checkboxes, drop an empty Other.
    if (Array.isArray(coerced.value) && coerced.value.includes(OTHER_OPTION) && !coerced.otherText) continue;
    answers[q.entryId] = { ...coerced, source: "ai", matchedBy: "AI — please double-check" };
    filled++;
  }
  return { answers, filled };
}
