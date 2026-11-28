import type { AnswerMap, FieldAnswer, FormQuestion, Profile } from "./types";
import { OTHER_OPTION } from "./types";

type ProfileField = "fullName" | "firstName" | "lastName" | "email" | "phone" | "organization" | "rollNo";

interface BuiltInRule {
  field: ProfileField;
  label: string;
  keywords: string[];
  /** If any of these appear in the question, this rule does not apply. */
  exclude?: string[];
}

/**
 * Built-in matchers. When several match, the longest (most specific) keyword wins,
 * so "Name of your college" → organization rather than full name.
 */
export const BUILT_IN_RULES: BuiltInRule[] = [
  {
    field: "email",
    label: "Email",
    keywords: ["email", "e-mail", "mail id", "email id", "email address", "gmail"],
  },
  {
    field: "phone",
    label: "Phone",
    keywords: ["phone", "mobile", "contact", "whatsapp", "cell", "telephone", "phone number", "mobile number", "contact number"],
    exclude: ["email", "e-mail", "mail"],
  },
  {
    field: "firstName",
    label: "First name",
    keywords: ["first name", "given name", "fname", "forename"],
  },
  {
    field: "lastName",
    label: "Last name",
    keywords: ["last name", "surname", "family name", "lname"],
  },
  {
    field: "fullName",
    label: "Full name",
    keywords: ["name", "full name", "your name", "student name", "participant name", "applicant name", "candidate name"],
    exclude: [
      "college", "company", "school", "university", "organization", "organisation", "institute", "institution",
      "father", "mother", "parent", "guardian", "team", "project", "event", "user name", "username", "nickname",
      "first name", "last name", "surname", "middle name",
    ],
  },
  {
    field: "organization",
    label: "College/Company",
    keywords: [
      "college", "company", "university", "school", "organization", "organisation", "institute", "institution",
      "employer", "workplace", "college name", "company name",
    ],
  },
  {
    field: "rollNo",
    label: "Roll No/ID",
    keywords: [
      "roll", "roll no", "roll number", "student id", "employee id", "registration", "enrollment", "enrolment",
      "usn", "prn", "reg no", "admission number", "id number",
    ],
    exclude: ["email id", "mail id"],
  },
];

/** Lower-case, collapse punctuation to spaces so word-boundary matching is predictable. */
export function normalize(text: string): string {
  return ` ${text.toLowerCase().replace(/[^a-z0-9@\-]+/g, " ").replace(/\s+/g, " ").trim()} `;
}

/** Whole-word / whole-phrase, case-insensitive match. */
export function containsKeyword(haystack: string, keyword: string): boolean {
  const k = normalize(keyword);
  if (k.trim() === "") return false;
  return normalize(haystack).includes(k);
}

export interface MatchResult {
  value: string;
  source: "profile" | "rule";
  matchedBy: string;
  score: number;
}

/** Find the best profile value for a question title, or null. Custom rules beat built-ins. */
export function matchQuestion(question: Pick<FormQuestion, "title">, profile: Profile): MatchResult | null {
  const text = question.title;
  let best: MatchResult | null = null;
  const consider = (m: MatchResult) => {
    if (!best || m.score > best.score) best = m;
  };

  for (const rule of profile.customRules) {
    const keyword = rule.keyword.trim();
    if (!keyword || rule.answer === "") continue;
    if (containsKeyword(text, keyword)) {
      consider({ value: rule.answer, source: "rule", matchedBy: `Rule "${keyword}"`, score: 1000 + keyword.length });
    }
  }

  for (const rule of BUILT_IN_RULES) {
    const value = profile[rule.field].trim();
    if (!value) continue;
    if (rule.exclude?.some((x) => containsKeyword(text, x))) continue;
    for (const kw of rule.keywords) {
      if (containsKeyword(text, kw)) {
        consider({ value, source: "profile", matchedBy: `"${kw}" → ${rule.label}`, score: kw.length });
      }
    }
  }
  return best;
}

const eqi = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Coerce a matched string into a valid answer for the question type, or null if it doesn't fit. */
export function coerceToQuestion(q: FormQuestion, raw: string): Pick<FieldAnswer, "value" | "otherText"> | null {
  switch (q.type) {
    case "short_text":
    case "paragraph":
      return { value: raw };
    case "multiple_choice":
    case "dropdown":
    case "linear_scale": {
      const opt = q.options.find((o) => eqi(o.label, raw));
      if (opt) return { value: opt.label };
      if (q.hasOther && q.type === "multiple_choice") return { value: OTHER_OPTION, otherText: raw };
      return null;
    }
    case "checkboxes": {
      const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
      const picked: string[] = [];
      const unmatched: string[] = [];
      for (const p of parts) {
        const opt = q.options.find((o) => eqi(o.label, p));
        if (opt) picked.push(opt.label);
        else unmatched.push(p);
      }
      if (unmatched.length && q.hasOther) {
        picked.push(OTHER_OPTION);
        return { value: picked, otherText: unmatched.join(", ") };
      }
      return picked.length ? { value: picked } : null;
    }
    case "date":
      return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(raw) ? { value: raw } : null;
    case "time":
      return /^\d{2}:\d{2}$/.test(raw) ? { value: raw } : null;
  }
}

export function emptyAnswer(q: FormQuestion): FieldAnswer {
  return { value: q.type === "checkboxes" ? [] : "", source: "none" };
}

/**
 * Compute initial answers for every question from the saved profile.
 * Pass `{ fallback: false }` to leave unmatched questions empty (e.g. so the AI can try first).
 */
export function autoFill(questions: FormQuestion[], profile: Profile, opts: { fallback?: boolean } = {}): AnswerMap {
  const answers: AnswerMap = {};
  for (const q of questions) {
    const match = matchQuestion(q, profile);
    const coerced = match ? coerceToQuestion(q, match.value) : null;
    answers[q.entryId] =
      match && coerced ? { ...coerced, source: match.source, matchedBy: match.matchedBy } : emptyAnswer(q);
  }
  return opts.fallback === false ? answers : applyFallback(questions, answers, profile);
}

/** Fill still-empty text questions with the profile's fallback default, if configured. */
export function applyFallback(questions: FormQuestion[], current: AnswerMap, profile: Profile): AnswerMap {
  const fb = profile.fallback;
  if (fb.mode !== "default" || fb.value === "") return current;
  const answers: AnswerMap = { ...current };
  for (const q of questions) {
    const isText = q.type === "short_text" || q.type === "paragraph";
    if (!isText || isAnswered(answers[q.entryId])) continue;
    if (fb.requiredOnly && !q.required) continue;
    answers[q.entryId] = { value: fb.value, source: "fallback", matchedBy: "Fallback default" };
  }
  return answers;
}

export function isAnswered(a: FieldAnswer | undefined): boolean {
  if (!a) return false;
  if (Array.isArray(a.value)) {
    if (a.value.length === 0) return false;
    if (a.value.includes(OTHER_OPTION) && !a.otherText?.trim()) return false;
    return true;
  }
  if (a.value === OTHER_OPTION) return !!a.otherText?.trim();
  return a.value.trim() !== "";
}

export interface FillSummary {
  total: number;
  autoFilled: number;
  answered: number;
  requiredRemaining: number;
}

export function summarize(questions: FormQuestion[], answers: AnswerMap): FillSummary {
  let autoFilled = 0;
  let answered = 0;
  let requiredRemaining = 0;
  for (const q of questions) {
    const a = answers[q.entryId];
    const done = isAnswered(a);
    if (done) answered++;
    if (done && a && (a.source === "profile" || a.source === "rule" || a.source === "fallback" || a.source === "ai")) autoFilled++;
    if (q.required && !done) requiredRemaining++;
  }
  return { total: questions.length, autoFilled, answered, requiredRemaining };
}
