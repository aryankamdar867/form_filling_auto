import { NextResponse } from "next/server";
import { buildSubmissionBody, isValidFormResponseUrl } from "@/lib/google-urls";
import { fetchGoogle } from "@/lib/server/fetch-form";
import type { SubmitErrorCode, SubmitFormRequest, SubmitFormResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(code: SubmitErrorCode, message: string, status: number) {
  return NextResponse.json<SubmitFormResponse>({ ok: false, error: { code, message } }, { status });
}

function isRequest(v: unknown): v is SubmitFormRequest {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.formResponseUrl === "string" &&
    typeof r.answers === "object" &&
    r.answers !== null &&
    Array.isArray(r.questions) &&
    r.questions.every(
      (q) => q && typeof q === "object" && typeof (q as { entryId?: unknown }).entryId === "string",
    ) &&
    typeof r.pageCount === "number"
  );
}

const CONFIRMATION_MARKERS = [
  "freebirdFormviewerViewResponseConfirmationMessage",
  "Your response has been recorded",
];

export async function POST(req: Request) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return fail("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  if (!isRequest(payload)) return fail("INVALID_REQUEST", "Missing or malformed submission fields.", 400);
  if (!isValidFormResponseUrl(payload.formResponseUrl)) {
    return fail("INVALID_REQUEST", "formResponseUrl must be a docs.google.com/forms/.../formResponse URL.", 400);
  }

  const body = buildSubmissionBody(payload.questions, payload.answers, payload.pageCount, payload.fbzx ?? null);

  let outcome;
  try {
    outcome = await fetchGoogle(new URL(payload.formResponseUrl), { method: "POST", body });
  } catch {
    return fail("NETWORK_ERROR", "Could not reach Google Forms to submit. Try again or use the pre-filled link.", 502);
  }

  if (outcome.kind === "login") {
    return fail("LOGIN_REQUIRED", "Google requires sign-in to submit this form. Use “Open pre-filled form” instead.", 403);
  }
  if (outcome.kind === "blocked") return fail("REJECTED", "Google redirected the submission unexpectedly.", 502);

  const { status, html } = outcome;
  if (status === 400) {
    return fail(
      "REJECTED",
      "Google rejected the response — usually a required question is empty or an answer doesn't match the question's validation. Check your answers or open the pre-filled form.",
      422,
    );
  }
  if (status === 401 || status === 403) {
    return fail("LOGIN_REQUIRED", "Google denied the submission (the form may need sign-in).", 403);
  }
  if (status >= 400) return fail("REJECTED", `Google returned HTTP ${status} for the submission.`, 502);

  const confirmed = CONFIRMATION_MARKERS.some((m) => html.includes(m));
  return NextResponse.json<SubmitFormResponse>({
    ok: true,
    confirmed,
    message: confirmed
      ? "Google confirmed: your response has been recorded."
      : "Google accepted the submission (HTTP 200) but no confirmation message was detected. Verify in the form if needed.",
  });
}
