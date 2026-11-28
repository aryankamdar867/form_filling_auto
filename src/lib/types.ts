// ---------- Parsed Google Form schema ----------

export type QuestionType =
  | "short_text"
  | "paragraph"
  | "multiple_choice"
  | "checkboxes"
  | "dropdown"
  | "linear_scale"
  | "date"
  | "time";

export interface QuestionOption {
  /** Label shown to the user, and the value submitted to Google. */
  label: string;
}

export interface FormQuestion {
  /** Submission key, e.g. `entry.123456789` (or `emailAddress` for the collected-email field). */
  entryId: string;
  title: string;
  description: string | null;
  required: boolean;
  type: QuestionType;
  options: QuestionOption[];
  /** Choice questions only: an "Other: ____" free-text option is offered. */
  hasOther: boolean;
  /** Linear scale only: labels for the lowest / highest values. */
  scaleLabels?: { low: string | null; high: string | null };
  /** Date only: whether the date includes a year / a time component. */
  dateOptions?: { includeYear: boolean; includeTime: boolean };
  /** Zero-based page (section) index the question appears on. */
  pageIndex: number;
}

export interface ParsedForm {
  title: string;
  description: string | null;
  /** Public viewform URL, e.g. https://docs.google.com/forms/d/e/<id>/viewform */
  viewFormUrl: string;
  /** Canonical submission endpoint, e.g. https://docs.google.com/forms/d/e/<id>/formResponse */
  formResponseUrl: string;
  questions: FormQuestion[];
  /** Number of pages (sections) in the form; Google needs `pageHistory` for multi-page forms. */
  pageCount: number;
  /** Hidden `fbzx` token from the page, sent back on submit when available. */
  fbzx: string | null;
  /** Non-fatal notes, e.g. skipped unsupported question types. */
  warnings: string[];
}

// ---------- API contracts ----------

export type ParseErrorCode =
  | "INVALID_URL"
  | "NOT_GOOGLE_FORM"
  | "LOGIN_REQUIRED"
  | "FORM_NOT_FOUND"
  | "FORM_CLOSED"
  | "PAYLOAD_NOT_FOUND"
  | "PAYLOAD_INVALID"
  | "NETWORK_ERROR";

export interface ApiError<C extends string = string> {
  ok: false;
  error: { code: C; message: string };
}

export type ParseFormResponse = { ok: true; form: ParsedForm } | ApiError<ParseErrorCode>;

export type SubmitErrorCode =
  | "INVALID_REQUEST"
  | "LOGIN_REQUIRED"
  | "REJECTED"
  | "NETWORK_ERROR";

export type SubmitFormResponse =
  | { ok: true; confirmed: boolean; message: string }
  | ApiError<SubmitErrorCode>;

export interface SubmitFormRequest {
  formResponseUrl: string;
  answers: AnswerMap;
  questions: Pick<FormQuestion, "entryId" | "type">[];
  pageCount: number;
  fbzx: string | null;
}

// ---------- Answers ----------

export type AnswerSource = "profile" | "rule" | "fallback" | "ai" | "manual" | "none";

export interface FieldAnswer {
  /** string for single-valued questions, string[] for checkboxes. */
  value: string | string[];
  /** Free text for the "Other" option (when the value is/contains OTHER_OPTION). */
  otherText?: string;
  source: AnswerSource;
  /** Human-readable reason for an auto-fill, e.g. `Matched "email" → Email`. */
  matchedBy?: string;
}

export type AnswerMap = Record<string, FieldAnswer>;

/** Sentinel value Google uses for the "Other" choice. */
export const OTHER_OPTION = "__other_option__";

// ---------- Profile ----------

export interface CustomRule {
  id: string;
  keyword: string;
  answer: string;
}

export type FallbackMode = "blank" | "default";

export interface Profile {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  organization: string;
  rollNo: string;
  customRules: CustomRule[];
  /** Free-text context about you that the AI uses to answer unmatched questions. */
  aboutMe: string;
  /** Ask the AI (Groq / OpenRouter / Gemini) to answer questions the profile couldn't match. */
  useAi: boolean;
  fallback: {
    mode: FallbackMode;
    value: string;
    /** Only apply the fallback to required questions. */
    requiredOnly: boolean;
  };
}

export const EMPTY_PROFILE: Profile = {
  fullName: "",
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  organization: "",
  rollNo: "",
  customRules: [],
  aboutMe: "",
  useAi: true,
  fallback: { mode: "blank", value: "N/A", requiredOnly: true },
};

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  submittedAt: string; // ISO timestamp
  method: "direct" | "prefill";
}

// ---------- AI answers ----------

export interface AiAnswerRequest {
  formTitle: string;
  formDescription: string | null;
  questions: FormQuestion[];
  /** Profile details the AI may use as context (never the custom-rule internals). */
  context: {
    fullName: string;
    email: string;
    phone: string;
    organization: string;
    rollNo: string;
    aboutMe: string;
  };
}

export type AiErrorCode = "AI_NOT_CONFIGURED" | "AI_RATE_LIMITED" | "AI_FAILED" | "INVALID_REQUEST";

export type AiAnswerResponse =
  | { ok: true; answers: Record<string, string | string[]>; model: string; note?: string }
  | ApiError<AiErrorCode>;
