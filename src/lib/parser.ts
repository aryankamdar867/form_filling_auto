import type { FormQuestion, ParsedForm, QuestionOption, QuestionType } from "./types";

/**
 * Google Forms embeds the whole form definition in the viewform HTML as
 *   var FB_PUBLIC_LOAD_DATA_ = [ ... ];
 *
 * Layout (undocumented, reverse-engineered, stable for years):
 *   data[1][0]   form description
 *   data[1][1]   items[]
 *   data[1][8]   form title (header)
 *   data[1][10]  settings; [6] = email collection mode
 *   data[3]      file name (fallback title)
 *
 * Each item:
 *   item[0] item id, item[1] title, item[2] description, item[3] type code,
 *   item[4] fields[] — field[0] entry id, field[1] options, field[2] required,
 *                       field[3] scale labels / grid row label,
 *                       field[6] time settings, field[7] date settings
 */

/** Google's numeric item type codes. */
export const ITEM_TYPE = {
  SHORT_TEXT: 0,
  PARAGRAPH: 1,
  MULTIPLE_CHOICE: 2,
  DROPDOWN: 3,
  CHECKBOXES: 4,
  LINEAR_SCALE: 5,
  TITLE_AND_DESCRIPTION: 6,
  GRID: 7,
  SECTION: 8,
  DATE: 9,
  TIME: 10,
  IMAGE: 11,
  VIDEO: 12,
  FILE_UPLOAD: 13,
  RATING: 18,
} as const;

const SIMPLE_TYPES: Record<number, QuestionType> = {
  [ITEM_TYPE.SHORT_TEXT]: "short_text",
  [ITEM_TYPE.PARAGRAPH]: "paragraph",
  [ITEM_TYPE.MULTIPLE_CHOICE]: "multiple_choice",
  [ITEM_TYPE.DROPDOWN]: "dropdown",
  [ITEM_TYPE.CHECKBOXES]: "checkboxes",
  [ITEM_TYPE.LINEAR_SCALE]: "linear_scale",
  [ITEM_TYPE.RATING]: "linear_scale",
  [ITEM_TYPE.DATE]: "date",
  [ITEM_TYPE.TIME]: "time",
};

const NON_QUESTION_TYPES = new Set<number>([
  ITEM_TYPE.TITLE_AND_DESCRIPTION,
  ITEM_TYPE.SECTION,
  ITEM_TYPE.IMAGE,
  ITEM_TYPE.VIDEO,
]);

export class FormParseError extends Error {
  constructor(
    public code: "PAYLOAD_NOT_FOUND" | "PAYLOAD_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "FormParseError";
  }
}

/** Pull the raw FB_PUBLIC_LOAD_DATA_ array out of a viewform HTML page. */
export function extractFbPublicLoadData(html: string): unknown[] {
  const match = html.match(/FB_PUBLIC_LOAD_DATA_\s*=\s*([\s\S]*?);\s*<\/script>/);
  if (!match) {
    throw new FormParseError(
      "PAYLOAD_NOT_FOUND",
      "Could not find FB_PUBLIC_LOAD_DATA_ in the page. The form may require sign-in, be closed, or not be a Google Form.",
    );
  }
  let data: unknown;
  try {
    data = JSON.parse(match[1]);
  } catch {
    throw new FormParseError("PAYLOAD_INVALID", "FB_PUBLIC_LOAD_DATA_ was found but is not valid JSON.");
  }
  if (!Array.isArray(data) || !Array.isArray(data[1])) {
    throw new FormParseError("PAYLOAD_INVALID", "FB_PUBLIC_LOAD_DATA_ has an unexpected structure.");
  }
  return data;
}

/** Extract the hidden fbzx token (optional; Google uses it to tie submissions to a page load). */
export function extractFbzx(html: string): string | null {
  const m = html.match(/name="fbzx"\s+value="([^"]+)"/);
  return m ? m[1] : null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function parseOptions(raw: unknown): { options: QuestionOption[]; hasOther: boolean } {
  const options: QuestionOption[] = [];
  let hasOther = false;
  for (const opt of arr(raw)) {
    const o = arr(opt);
    if (o[4] === 1) {
      hasOther = true;
      continue;
    }
    const label = typeof o[0] === "string" ? o[0] : null;
    if (label !== null && label !== "") options.push({ label });
  }
  return { options, hasOther };
}

export interface FormUrls {
  viewFormUrl: string;
  formResponseUrl: string;
}

/**
 * Turn a raw FB_PUBLIC_LOAD_DATA_ array into a typed ParsedForm.
 * `urls` comes from the final (post-redirect) viewform URL.
 */
export function parseFbPublicLoadData(
  data: unknown[],
  urls: FormUrls,
  fbzx: string | null = null,
): ParsedForm {
  const formInfo = arr(data[1]);
  if (formInfo.length === 0) {
    throw new FormParseError("PAYLOAD_INVALID", "FB_PUBLIC_LOAD_DATA_ is missing the form definition.");
  }
  const items = arr(formInfo[1]);
  const settings = arr(formInfo[10]);

  const questions: FormQuestion[] = [];
  const warnings: string[] = [];
  let pageIndex = 0;

  // Email collection: 2/3 = "responder input" (rendered as a required email field submitted
  // as `emailAddress`); 1 = "verified" which needs a signed-in Google account.
  const emailMode = settings[6];
  if (emailMode === 2 || emailMode === 3) {
    questions.push({
      entryId: "emailAddress",
      title: "Email",
      description: "This form collects email addresses.",
      required: true,
      type: "short_text",
      options: [],
      hasOther: false,
      pageIndex: 0,
    });
  } else if (emailMode === 1) {
    warnings.push(
      "This form records verified email addresses, which requires a signed-in Google account. Direct submission will likely fail — use the pre-filled link.",
    );
  }

  for (const rawItem of items) {
    const item = arr(rawItem);
    const typeCode = item[3];
    const title = str(item[1]) ?? "Untitled question";
    const description = str(item[2]);

    if (typeof typeCode !== "number") continue;
    if (typeCode === ITEM_TYPE.SECTION) {
      pageIndex++;
      continue;
    }
    if (NON_QUESTION_TYPES.has(typeCode)) continue;

    const fields = arr(item[4]);

    if (typeCode === ITEM_TYPE.GRID) {
      // Each grid row is its own entry; expose them as individual choice questions.
      for (const rawField of fields) {
        const f = arr(rawField);
        if (typeof f[0] !== "number") continue;
        const row = str(arr(f[3])[0]) ?? "Row";
        const isCheckboxGrid = arr(f[11])[0] === 1;
        questions.push({
          entryId: `entry.${f[0]}`,
          title: `${title} — ${row}`,
          description,
          required: f[2] === 1,
          type: isCheckboxGrid ? "checkboxes" : "multiple_choice",
          ...parseOptions(f[1]),
          pageIndex,
        });
      }
      continue;
    }

    const type = SIMPLE_TYPES[typeCode];
    if (!type) {
      warnings.push(
        typeCode === ITEM_TYPE.FILE_UPLOAD
          ? `"${title}" is a file-upload question, which requires sign-in and cannot be auto-filled.`
          : `"${title}" has an unsupported question type (${typeCode}) and was skipped.`,
      );
      continue;
    }

    const field = arr(fields[0]);
    if (typeof field[0] !== "number" && typeof field[0] !== "string") {
      warnings.push(`"${title}" has no entry id and was skipped.`);
      continue;
    }

    const q: FormQuestion = {
      entryId: `entry.${field[0]}`,
      title,
      description,
      required: field[2] === 1,
      type,
      options: [],
      hasOther: false,
      pageIndex,
    };

    if (type === "multiple_choice" || type === "checkboxes" || type === "dropdown") {
      Object.assign(q, parseOptions(field[1]));
    } else if (type === "linear_scale") {
      if (typeCode === ITEM_TYPE.RATING) {
        // Rating items store the max rating in field[1] options or default to 5.
        const opts = parseOptions(field[1]).options;
        q.options = opts.length ? opts : [1, 2, 3, 4, 5].map((n) => ({ label: String(n) }));
      } else {
        q.options = parseOptions(field[1]).options;
        const labels = arr(field[3]);
        q.scaleLabels = { low: str(labels[0]), high: str(labels[1]) };
      }
    } else if (type === "date") {
      const d = arr(field[7]);
      q.dateOptions = { includeTime: d[0] === 1, includeYear: d[1] !== 0 };
    }

    questions.push(q);
  }

  return {
    title: str(formInfo[8]) ?? str(data[3]) ?? "Untitled form",
    description: str(formInfo[0]),
    viewFormUrl: urls.viewFormUrl,
    formResponseUrl: urls.formResponseUrl,
    questions,
    pageCount: pageIndex + 1,
    fbzx,
    warnings,
  };
}

/** Convenience: HTML → ParsedForm. */
export function parseFormHtml(html: string, urls: FormUrls): ParsedForm {
  return parseFbPublicLoadData(extractFbPublicLoadData(html), urls, extractFbzx(html));
}
