import "server-only";
import { FORM_HOSTS, LOGIN_HOSTS } from "../google-urls";

export const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
};

export type FetchOutcome =
  | { kind: "ok"; finalUrl: URL; status: number; html: string }
  | { kind: "login"; finalUrl: URL }
  | { kind: "blocked"; finalUrl: URL };

/**
 * GET/POST with redirects followed manually so every hop stays on an allowed Google host.
 * A redirect to accounts.google.com is reported as "login".
 */
export async function fetchGoogle(
  start: URL,
  init: { method?: "GET" | "POST"; body?: URLSearchParams } = {},
  maxHops = 6,
): Promise<FetchOutcome> {
  let url = start;
  let method = init.method ?? "GET";
  let body: URLSearchParams | undefined = init.body;

  for (let hop = 0; hop <= maxHops; hop++) {
    const res = await fetch(url, {
      method,
      body,
      redirect: "manual",
      cache: "no-store",
      headers: {
        ...BROWSER_HEADERS,
        ...(body ? { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    });

    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, url);
      const host = next.hostname.toLowerCase();
      if (LOGIN_HOSTS.has(host)) return { kind: "login", finalUrl: next };
      if (!FORM_HOSTS.has(host)) return { kind: "blocked", finalUrl: next };
      url = next;
      // 303 (and historically 301/302 after POST) switch to GET.
      if (res.status !== 307 && res.status !== 308) {
        method = "GET";
        body = undefined;
      }
      continue;
    }

    return { kind: "ok", finalUrl: url, status: res.status, html: await res.text() };
  }
  throw new Error("Too many redirects");
}
