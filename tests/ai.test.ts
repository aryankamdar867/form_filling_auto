import { describe, expect, it } from "vitest";
import { applyAiAnswers, batchQuestions, buildAiPrompt, extractJsonObject, sanitizeAiAnswers } from "@/lib/ai";
import { autoFill } from "@/lib/autofill";
import { parseFormHtml } from "@/lib/parser";
import { EMPTY_PROFILE, OTHER_OPTION } from "@/lib/types";
import { SAMPLE_URLS, sampleHtml } from "./fixtures/sample-form";

const form = parseFormHtml(sampleHtml(), SAMPLE_URLS);
const profile = { ...EMPTY_PROFILE, fullName: "Asha Verma", email: "asha@example.com" };

describe("buildAiPrompt", () => {
  const prompt = buildAiPrompt({
    formTitle: form.title,
    formDescription: form.description,
    questions: form.questions.filter((q) => q.entryId === "entry.1000000006"),
    context: { fullName: "Asha Verma", email: "", phone: "", organization: "", rollNo: "", aboutMe: "2nd-year CS student" },
  });
  it("includes form, user context and question options", () => {
    expect(prompt).toContain("AI Workshop Registration 2026");
    expect(prompt).toContain("fullName: Asha Verma");
    expect(prompt).toContain("2nd-year CS student");
    expect(prompt).toContain('"entry.1000000006"');
    expect(prompt).toContain('"Second"');
    expect(prompt).not.toContain("email:");
  });
});

describe("extractJsonObject", () => {
  it("handles plain JSON, code fences and surrounding prose", () => {
    expect(extractJsonObject('{"a":"1"}')).toEqual({ a: "1" });
    expect(extractJsonObject('Here:\n```json\n{"a": ["x"]}\n```')).toEqual({ a: ["x"] });
    expect(extractJsonObject("Sure! {\"a\": 2} hope that helps")).toEqual({ a: 2 });
    expect(extractJsonObject("no json")).toBeNull();
    expect(extractJsonObject("[1,2]")).toBeNull();
  });
});

describe("sanitizeAiAnswers", () => {
  it("drops unknown ids and non-string values", () => {
    const out = sanitizeAiAnswers(
      { "entry.1000000010": 4, "entry.1000000007": ["AI", 3, null], "entry.999": "x", "entry.1000000013": { a: 1 } },
      form.questions,
    );
    expect(out).toEqual({ "entry.1000000010": "4", "entry.1000000007": ["AI", "3"] });
  });
});

describe("applyAiAnswers", () => {
  const base = autoFill(form.questions, profile, { fallback: false });
  const { answers, filled } = applyAiAnswers(form.questions, base, {
    "entry.1000000001": "Someone Else", // already filled from profile — must not be overwritten
    "entry.1000000006": "second", // option, case-insensitive
    "entry.1000000007": ["AI", "Robotics"], // unknown option → Other
    "entry.1000000008": "London", // not an option, no Other → rejected
    "entry.1000000010": "4",
    "entry.1000000011": "not a date", // invalid → rejected
    "entry.1000000013": "Excited to attend!",
    "entry.1000000171": "",
  });

  it("only fills empty questions with valid values", () => {
    expect(answers["entry.1000000001"]).toMatchObject({ value: "Asha Verma", source: "profile" });
    expect(answers["entry.1000000006"]).toMatchObject({ value: "Second", source: "ai" });
    expect(answers["entry.1000000007"]).toMatchObject({ value: ["AI", OTHER_OPTION], otherText: "Robotics" });
    expect(answers["entry.1000000008"].source).toBe("none");
    expect(answers["entry.1000000010"].value).toBe("4");
    expect(answers["entry.1000000011"].source).toBe("none");
    expect(answers["entry.1000000013"]).toMatchObject({ value: "Excited to attend!", source: "ai" });
    expect(answers["entry.1000000171"].source).toBe("none");
    expect(filled).toBe(4);
  });
});

describe("batchQuestions", () => {
  const many = Array.from({ length: 40 }, (_, i) => ({
    ...form.questions[0],
    entryId: `entry.${i}`,
    title: `Question number ${i} with some reasonably long wording to take up space`,
  }));
  it("splits by count and keeps order", () => {
    const b = batchQuestions(many, 1_000_000, 15);
    expect(b.map((x) => x.length)).toEqual([15, 15, 10]);
    expect(b.flat().map((q) => q.entryId)).toEqual(many.map((q) => q.entryId));
  });
  it("splits by size", () => {
    const b = batchQuestions(many, 500, 100);
    expect(b.length).toBeGreaterThan(3);
    expect(b.every((x) => x.length >= 1)).toBe(true);
  });
  it("puts an oversized single question in its own batch", () => {
    expect(batchQuestions([many[0]], 10, 15)).toEqual([[many[0]]]);
  });
});
