import type { AnswerMap, FormQuestion, QuestionType } from "./types";
import { OTHER_OPTION } from "./types";
import type { FormUrls } from "./parser";

/** Hosts we are willing to fetch while resolving a form link (SSRF guard). */
export const FORM_HOSTS = new Set(["docs.google.com", "forms.gle", "goo.gl", "forms.google.com"]);
export const LOGIN_HOSTS = new Set(["accounts.google.com"]);

/** Parse user input into a URL on an allowed host, or return null. */
export function toAllowedFormUrl(input: string): URL | null {
  let raw = input.trim();
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!FORM_HOSTS.has(url.hostname.toLowerCase())) return null;
  url.protocol = "https:";
  return url;
}

/**
 * Derive canonical viewform / formResponse URLs from a docs.google.com form URL.
 * Accepts /forms/d/e/<id>/..., /forms/u/<n>/d/e/<id>/... and /forms/d/<id>/... paths.
 */
export function canonicalFormUrls(url: URL): FormUrls | null {
  if (url.hostname !== "docs.google.com") return null;
  const m = url.pathname.match(/^\/forms(?:\/u\/\d+)?\/d\/(e\/)?([A-Za-z0-9_-]+)/);
  if (!m) return null;
  const base = `https://docs.google.com/forms/d/${m[1] ?? ""}${m[2]}`;
  return { viewFormUrl: `${base}/viewform`, formResponseUrl: `${base}/formResponse` };
}

/** Validate a formResponse URL coming from the client before we POST to it. */
export function isValidFormResponseUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" &&
      u.hostname === "docs.google.com" &&
      /^\/forms\/d\/(e\/)?[A-Za-z0-9_-]+\/formResponse$/.test(u.pathname)
    );
  } catch {
    return false;
  }
}

type Pair = [string, string];

/** Expand one answer into the key/value pairs Google expects. `mode` differs for date/time. */
function answerPairs(entryId: string, type: QuestionType, answers: AnswerMap, mode: "submit" | "prefill"): Pair[] {
  const a = answers[entryId];
  if (!a) return [];
  const pairs: Pair[] = [];
  const values = (Array.isArray(a.value) ? a.value : [a.value]).filter((v) => v !== "");

  if (mode === "submit" && type === "date" && values[0]) {
    // "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM"
    const m = values[0].match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (m) {
      pairs.push([`${entryId}_year`, m[1]], [`${entryId}_month`, String(+m[2])], [`${entryId}_day`, String(+m[3])]);
      if (m[4]) pairs.push([`${entryId}_hour`, m[4]], [`${entryId}_minute`, m[5]]);
      return pairs;
    }
  }
  if (mode === "submit" && type === "time" && values[0]) {
    const m = values[0].match(/^(\d{1,2}):(\d{2})/);
    if (m) return [[`${entryId}_hour`, m[1].padStart(2, "0")], [`${entryId}_minute`, m[2]]];
  }
  if (mode === "prefill" && type === "date" && values[0]) {
    // Google's prefill format: YYYY-MM-DD or YYYY-MM-DD HH:MM
    return [[entryId, values[0].replace("T", " ")]];
  }

  for (const v of values) pairs.push([entryId, v]);
  if (values.includes(OTHER_OPTION)) {
    pairs.push([`${entryId}.other_option_response`, a.otherText ?? ""]);
  }
  return pairs;
}

/** Build the x-www-form-urlencoded body for a formResponse POST. Checkbox values repeat the key. */
export function buildSubmissionBody(
  questions: Pick<FormQuestion, "entryId" | "type">[],
  answers: AnswerMap,
  pageCount: number,
  fbzx: string | null,
): URLSearchParams {
  const body = new URLSearchParams();
  for (const q of questions) {
    for (const [k, v] of answerPairs(q.entryId, q.type, answers, "submit")) body.append(k, v);
  }
  body.append("fvv", "1");
  // Multi-page forms reject submissions unless every page appears in pageHistory.
  body.append("pageHistory", Array.from({ length: Math.max(1, pageCount) }, (_, i) => i).join(","));
  if (fbzx) body.append("fbzx", fbzx);
  return body;
}

/** Google's native pre-filled link: viewform?usp=pp_url&entry.X=... */
export function buildPrefillUrl(
  viewFormUrl: string,
  questions: Pick<FormQuestion, "entryId" | "type">[],
  answers: AnswerMap,
): string {
  const params = new URLSearchParams({ usp: "pp_url" });
  for (const q of questions) {
    for (const [k, v] of answerPairs(q.entryId, q.type, answers, "prefill")) params.append(k, v);
  }
  return `${viewFormUrl}?${params.toString()}`;
}
