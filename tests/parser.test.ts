import { describe, expect, it } from "vitest";
import {
  extractFbPublicLoadData,
  extractFbzx,
  FormParseError,
  parseFbPublicLoadData,
  parseFormHtml,
} from "@/lib/parser";
import { buildPrefillUrl, buildSubmissionBody, canonicalFormUrls, isValidFormResponseUrl, toAllowedFormUrl } from "@/lib/google-urls";
import { OTHER_OPTION, type AnswerMap } from "@/lib/types";
import { SAMPLE_URLS, sampleHtml, samplePayload } from "./fixtures/sample-form";

describe("extractFbPublicLoadData", () => {
  it("pulls the JSON array out of the viewform HTML", () => {
    const data = extractFbPublicLoadData(sampleHtml());
    expect(Array.isArray(data)).toBe(true);
    expect((data[1] as unknown[])[8]).toBe("AI Workshop Registration 2026");
  });

  it("throws PAYLOAD_NOT_FOUND for pages without the payload (e.g. sign-in page)", () => {
    const html = "<html><body><form action='https://accounts.google.com/ServiceLogin'></form></body></html>";
    expect(() => extractFbPublicLoadData(html)).toThrowError(FormParseError);
    try {
      extractFbPublicLoadData(html);
    } catch (e) {
      expect((e as FormParseError).code).toBe("PAYLOAD_NOT_FOUND");
    }
  });

  it("throws PAYLOAD_INVALID on malformed JSON", () => {
    const html = "<script>var FB_PUBLIC_LOAD_DATA_ = [null, [oops;</script>";
    expect(() => extractFbPublicLoadData(html)).toThrow(/not valid JSON/);
  });

  it("extracts the fbzx token", () => {
    expect(extractFbzx(sampleHtml())).toBe("-4567891234567890123");
    expect(extractFbzx("<html></html>")).toBeNull();
  });
});

describe("parseFbPublicLoadData", () => {
  const form = parseFormHtml(sampleHtml(), SAMPLE_URLS);
  const byTitle = (t: string) => form.questions.find((q) => q.title === t)!;

  it("reads title, description and URLs", () => {
    expect(form.title).toBe("AI Workshop Registration 2026");
    expect(form.description).toContain("Seats are limited.");
    expect(form.formResponseUrl).toBe(SAMPLE_URLS.formResponseUrl);
    expect(form.fbzx).toBe("-4567891234567890123");
  });

  it("returns questions in order with entry ids, skipping non-question items", () => {
    expect(form.questions.map((q) => q.entryId)).toEqual([
      "entry.1000000001",
      "entry.1000000002",
      "entry.1000000003",
      "entry.1000000004",
      "entry.1000000005",
      "entry.1000000006",
      "entry.1000000007",
      "entry.1000000008",
      "entry.1000000010",
      "entry.1000000011",
      "entry.1000000012",
      "entry.1000000013",
      "entry.1000000171",
      "entry.1000000172",
    ]);
  });

  it("maps type codes and required flags", () => {
    expect(byTitle("Full Name")).toMatchObject({ type: "short_text", required: true, pageIndex: 0 });
    expect(byTitle("Mobile / WhatsApp number")).toMatchObject({
      type: "short_text",
      required: false,
      description: "10 digits, no country code",
    });
    expect(byTitle("Any comments?").type).toBe("paragraph");
    expect(byTitle("City").type).toBe("dropdown");
    expect(byTitle("Topics of interest").type).toBe("checkboxes");
    expect(byTitle("Date of birth")).toMatchObject({ type: "date", dateOptions: { includeTime: false, includeYear: true } });
    expect(byTitle("Preferred slot").type).toBe("time");
  });

  it("parses options and detects the Other option", () => {
    const year = byTitle("Year of study");
    expect(year.type).toBe("multiple_choice");
    expect(year.options.map((o) => o.label)).toEqual(["First", "Second", "Third"]);
    expect(year.hasOther).toBe(true);
    expect(byTitle("City").hasOther).toBe(false);
  });

  it("parses linear scales with labels", () => {
    const scale = byTitle("Rate your excitement");
    expect(scale).toMatchObject({ type: "linear_scale", required: true, pageIndex: 1 });
    expect(scale.options.map((o) => o.label)).toEqual(["1", "2", "3", "4", "5"]);
    expect(scale.scaleLabels).toEqual({ low: "Meh", high: "Very excited" });
  });

  it("expands grids into one question per row", () => {
    expect(byTitle("Rate these — Food")).toMatchObject({ type: "multiple_choice", required: true });
    expect(byTitle("Rate these — Venue")).toMatchObject({ required: false });
  });

  it("counts pages and warns about file uploads", () => {
    expect(form.pageCount).toBe(2);
    expect(form.warnings.some((w) => w.includes("Upload resume"))).toBe(true);
  });

  it("adds an emailAddress question when the form collects responder emails", () => {
    const f = parseFbPublicLoadData(samplePayload(3), SAMPLE_URLS);
    expect(f.questions[0]).toMatchObject({ entryId: "emailAddress", required: true, type: "short_text" });
  });

  it("warns when verified emails (sign-in) are required", () => {
    const f = parseFbPublicLoadData(samplePayload(1), SAMPLE_URLS);
    expect(f.questions[0].entryId).not.toBe("emailAddress");
    expect(f.warnings.join(" ")).toMatch(/signed-in Google account/);
  });

  it("falls back to the file name when the header title is missing", () => {
    const p = samplePayload();
    (p[1] as unknown[])[8] = null;
    expect(parseFbPublicLoadData(p, SAMPLE_URLS).title).toBe("AI Workshop Registration (File name)");
  });

  it("rejects structurally invalid payloads", () => {
    expect(() => parseFbPublicLoadData([null, []], SAMPLE_URLS)).toThrow(FormParseError);
  });
});

describe("google URL helpers", () => {
  it("accepts forms.gle and docs.google.com links, rejects others", () => {
    expect(toAllowedFormUrl("forms.gle/abc123")?.href).toBe("https://forms.gle/abc123");
    expect(toAllowedFormUrl("https://docs.google.com/forms/d/e/X/viewform")).not.toBeNull();
    expect(toAllowedFormUrl("https://evil.example.com/forms")).toBeNull();
    expect(toAllowedFormUrl("not a url")).toBeNull();
  });

  it("derives canonical URLs from variants", () => {
    const u = canonicalFormUrls(new URL("https://docs.google.com/forms/u/0/d/e/1FAIpQL_x-Y/viewform?usp=sf_link"));
    expect(u).toEqual({
      viewFormUrl: "https://docs.google.com/forms/d/e/1FAIpQL_x-Y/viewform",
      formResponseUrl: "https://docs.google.com/forms/d/e/1FAIpQL_x-Y/formResponse",
    });
    expect(canonicalFormUrls(new URL("https://docs.google.com/document/d/abc/edit"))).toBeNull();
  });

  it("validates formResponse URLs", () => {
    expect(isValidFormResponseUrl(SAMPLE_URLS.formResponseUrl)).toBe(true);
    expect(isValidFormResponseUrl("https://docs.google.com.evil.com/forms/d/e/x/formResponse")).toBe(false);
    expect(isValidFormResponseUrl("http://docs.google.com/forms/d/e/x/formResponse")).toBe(false);
  });

  const form = parseFormHtml(sampleHtml(), SAMPLE_URLS);
  const answers: AnswerMap = {
    "entry.1000000001": { value: "Asha Verma", source: "profile" },
    "entry.1000000006": { value: OTHER_OPTION, otherText: "Fourth", source: "manual" },
    "entry.1000000007": { value: ["AI", "Cloud"], source: "manual" },
    "entry.1000000011": { value: "2003-07-09", source: "manual" },
    "entry.1000000012": { value: "14:30", source: "manual" },
    "entry.1000000013": { value: "", source: "none" },
  };

  it("builds a urlencoded body with repeated checkbox keys, split dates and pageHistory", () => {
    const body = buildSubmissionBody(form.questions, answers, form.pageCount, form.fbzx);
    expect(body.get("entry.1000000001")).toBe("Asha Verma");
    expect(body.getAll("entry.1000000007")).toEqual(["AI", "Cloud"]);
    expect(body.get("entry.1000000006")).toBe(OTHER_OPTION);
    expect(body.get("entry.1000000006.other_option_response")).toBe("Fourth");
    expect(body.get("entry.1000000011_year")).toBe("2003");
    expect(body.get("entry.1000000011_month")).toBe("7");
    expect(body.get("entry.1000000011_day")).toBe("9");
    expect(body.get("entry.1000000012_hour")).toBe("14");
    expect(body.get("entry.1000000012_minute")).toBe("30");
    expect(body.has("entry.1000000013")).toBe(false);
    expect(body.get("pageHistory")).toBe("0,1");
    expect(body.get("fbzx")).toBe(form.fbzx);
  });

  it("builds Google's native pre-filled link", () => {
    const link = new URL(buildPrefillUrl(form.viewFormUrl, form.questions, answers));
    expect(link.origin + link.pathname).toBe(SAMPLE_URLS.viewFormUrl);
    expect(link.searchParams.get("usp")).toBe("pp_url");
    expect(link.searchParams.getAll("entry.1000000007")).toEqual(["AI", "Cloud"]);
    expect(link.searchParams.get("entry.1000000011")).toBe("2003-07-09");
    expect(link.searchParams.get("entry.1000000012")).toBe("14:30");
  });
});
