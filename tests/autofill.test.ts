import { describe, expect, it } from "vitest";
import { autoFill, containsKeyword, isAnswered, matchQuestion, summarize } from "@/lib/autofill";
import { parseFormHtml } from "@/lib/parser";
import { EMPTY_PROFILE, OTHER_OPTION, type Profile } from "@/lib/types";
import { SAMPLE_URLS, sampleHtml } from "./fixtures/sample-form";

const profile: Profile = {
  ...EMPTY_PROFILE,
  fullName: "Asha Verma",
  firstName: "Asha",
  lastName: "Verma",
  email: "asha@example.com",
  phone: "9876543210",
  organization: "ABC Institute of Technology",
  rollNo: "21CS1042",
  customRules: [
    { id: "1", keyword: "city", answer: "pune" },
    { id: "2", keyword: "year of study", answer: "Second" },
    { id: "3", keyword: "topics", answer: "AI, Robotics" },
  ],
};

const m = (title: string, p: Profile = profile) => matchQuestion({ title }, p)?.value ?? null;

describe("containsKeyword", () => {
  it("is case-insensitive and whole-word", () => {
    expect(containsKeyword("Your FULL NAME please", "full name")).toBe(true);
    expect(containsKeyword("Rename the file", "name")).toBe(false);
    expect(containsKeyword("E-mail:", "e-mail")).toBe(true);
  });
});

describe("matchQuestion — built-in keywords", () => {
  it.each([
    ["Full Name", "Asha Verma"],
    ["What is your name?", "Asha Verma"],
    ["Name", "Asha Verma"],
    ["Student Name (as per ID card)", "Asha Verma"],
    ["First Name", "Asha"],
    ["Surname", "Verma"],
    ["Email Address", "asha@example.com"],
    ["Email ID", "asha@example.com"],
    ["Your e-mail", "asha@example.com"],
    ["Phone Number", "9876543210"],
    ["Mobile / WhatsApp number", "9876543210"],
    ["Contact No.", "9876543210"],
    ["Name of your College", "ABC Institute of Technology"],
    ["Company", "ABC Institute of Technology"],
    ["Roll No.", "21CS1042"],
    ["Enrollment number", "21CS1042"],
  ])("%s → %s", (title, expected) => {
    expect(m(title)).toBe(expected);
  });

  it("does not misfire on related-but-different questions", () => {
    expect(m("Father's Name")).toBeNull();
    expect(m("Team name")).toBeNull();
    expect(m("Contact email")).toBe("asha@example.com");
    expect(m("Favourite colour")).toBeNull();
  });

  it("skips profile fields that are empty", () => {
    expect(m("Phone Number", { ...profile, phone: "" })).toBeNull();
  });

  it("lets custom rules win over built-ins", () => {
    const p = { ...profile, customRules: [{ id: "x", keyword: "college", answer: "Custom College" }] };
    const r = matchQuestion({ title: "Name of your College" }, p);
    expect(r).toMatchObject({ value: "Custom College", source: "rule" });
  });
});

describe("autoFill", () => {
  const form = parseFormHtml(sampleHtml(), SAMPLE_URLS);
  const answers = autoFill(form.questions, profile);
  const a = (entry: string) => answers[entry];

  it("fills text fields from the profile", () => {
    expect(a("entry.1000000001")).toMatchObject({ value: "Asha Verma", source: "profile" });
    expect(a("entry.1000000002").value).toBe("asha@example.com");
    expect(a("entry.1000000003").value).toBe("9876543210");
    expect(a("entry.1000000004").value).toBe("ABC Institute of Technology");
    expect(a("entry.1000000005").value).toBe("21CS1042");
  });

  it("maps rule answers onto choice options case-insensitively", () => {
    expect(a("entry.1000000008")).toMatchObject({ value: "Pune", source: "rule" });
    expect(a("entry.1000000006").value).toBe("Second");
  });

  it("splits checkbox rules and routes unknown values to Other", () => {
    expect(a("entry.1000000007")).toMatchObject({ value: ["AI", OTHER_OPTION], otherText: "Robotics" });
  });

  it("leaves unmatched fields empty by default", () => {
    expect(a("entry.1000000013")).toEqual({ value: "", source: "none" });
    expect(a("entry.1000000010").value).toBe("");
  });

  it("applies the fallback default to unmatched text fields", () => {
    const p: Profile = { ...profile, fallback: { mode: "default", value: "N/A", requiredOnly: false } };
    const res = autoFill(form.questions, p);
    expect(res["entry.1000000013"]).toMatchObject({ value: "N/A", source: "fallback" });
    // Not applied to non-text questions
    expect(res["entry.1000000010"].value).toBe("");
  });

  it("respects requiredOnly for the fallback", () => {
    const p: Profile = { ...profile, fallback: { mode: "default", value: "N/A", requiredOnly: true } };
    expect(autoFill(form.questions, p)["entry.1000000013"].source).toBe("none"); // optional paragraph
  });

  it("summarizes filled vs. remaining required", () => {
    const s = summarize(form.questions, answers);
    expect(s.total).toBe(14);
    expect(s.autoFilled).toBe(8);
    // Remaining required: linear scale + grid "Food" row
    expect(s.requiredRemaining).toBe(2);
  });

  it("treats Other without text as unanswered", () => {
    expect(isAnswered({ value: OTHER_OPTION, source: "manual" })).toBe(false);
    expect(isAnswered({ value: [OTHER_OPTION], otherText: "x", source: "manual" })).toBe(true);
  });
});
