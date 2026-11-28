import { NextResponse } from "next/server";
import { canonicalFormUrls, toAllowedFormUrl } from "@/lib/google-urls";
import { FormParseError, parseFormHtml } from "@/lib/parser";
import { fetchGoogle } from "@/lib/server/fetch-form";
import type { ParseErrorCode, ParseFormResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(code: ParseErrorCode, message: string, status: number) {
  return NextResponse.json<ParseFormResponse>({ ok: false, error: { code, message } }, { status });
}

export async function POST(req: Request) {
  let input: unknown;
  try {
    input = ((await req.json()) as { url?: unknown })?.url;
  } catch {
    return fail("INVALID_URL", "Request body must be JSON: { \"url\": \"...\" }.", 400);
  }
  if (typeof input !== "string" || !input.trim()) {
    return fail("INVALID_URL", "Please paste a Google Form link.", 400);
  }

  const start = toAllowedFormUrl(input);
  if (!start) {
    return fail(
      "NOT_GOOGLE_FORM",
      "That doesn't look like a Google Form link. Use a docs.google.com/forms/... or forms.gle/... URL.",
      400,
    );
  }
  if (start.hostname === "docs.google.com" && /\/edit\b/.test(start.pathname)) {
    return fail(
      "NOT_GOOGLE_FORM",
      "This is the form's editor link. Use the public link from the form's Send → Link button (ends in /viewform).",
      400,
    );
  }

  let outcome;
  try {
    outcome = await fetchGoogle(start);
  } catch (e) {
    const msg = e instanceof Error && e.name === "TimeoutError" ? "Google took too long to respond." : "Could not reach Google Forms.";
    return fail("NETWORK_ERROR", `${msg} Check the link and your connection, then try again.`, 502);
  }

  if (outcome.kind === "login") {
    return fail(
      "LOGIN_REQUIRED",
      "This form requires signing in with a Google account (it may be restricted to an organization or collect verified emails). FormFill can't read it server-side — open it in your browser instead.",
      403,
    );
  }
  if (outcome.kind === "blocked") {
    return fail("NOT_GOOGLE_FORM", "The link redirected somewhere other than Google Forms.", 400);
  }

  const { finalUrl, status, html } = outcome;
  if (/\/closedform$/.test(finalUrl.pathname)) {
    return fail("FORM_CLOSED", "This form is no longer accepting responses.", 410);
  }
  if (status === 404) return fail("FORM_NOT_FOUND", "Google says this form doesn't exist (404). Check the link.", 404);
  if (status === 401 || status === 403) {
    return fail("LOGIN_REQUIRED", "Google denied access to this form. It is probably private or organization-only.", 403);
  }
  if (status >= 400) return fail("NETWORK_ERROR", `Google returned HTTP ${status}.`, 502);

  const urls = canonicalFormUrls(finalUrl);
  if (!urls) {
    return fail("NOT_GOOGLE_FORM", "The link did not resolve to a Google Form (expected docs.google.com/forms/...).", 400);
  }

  try {
    const form = parseFormHtml(html, urls);
    return NextResponse.json<ParseFormResponse>({ ok: true, form });
  } catch (e) {
    if (e instanceof FormParseError) {
      const loginHint = /ServiceLogin|accounts\.google\.com\/v3\/signin/.test(html);
      if (loginHint) {
        return fail("LOGIN_REQUIRED", "This form requires a Google sign-in, so its questions can't be read server-side.", 403);
      }
      return fail(e.code, e.message, 422);
    }
    return fail("PAYLOAD_INVALID", "Something unexpected went wrong while reading the form.", 500);
  }
}
