"use client";

import { isAnswered } from "@/lib/autofill";
import type { FieldAnswer, FormQuestion } from "@/lib/types";
import { OTHER_OPTION } from "@/lib/types";

interface Props {
  question: FormQuestion;
  answer: FieldAnswer;
  onChange: (a: FieldAnswer) => void;
}

const SOURCE_BADGE: Record<FieldAnswer["source"], { text: string; cls: string } | null> = {
  profile: { text: "Auto-filled", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  rule: { text: "Custom rule", cls: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" },
  fallback: { text: "Default", cls: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" },
  ai: null, // AI answers are shown without a badge
  manual: { text: "Edited", cls: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200" },
  none: null,
};

export function QuestionField({ question: q, answer, onChange }: Props) {
  const filled = isAnswered(answer);
  const needsInput = q.required && !filled;
  const auto = filled && (answer.source === "profile" || answer.source === "rule" || answer.source === "fallback" || answer.source === "ai");
  const badge = filled ? SOURCE_BADGE[answer.source] : null;
  const id = q.entryId.replace(/\W/g, "_");

  const update = (patch: Partial<FieldAnswer>) => onChange({ ...answer, ...patch, source: "manual", matchedBy: undefined });

  const border = needsInput
    ? "border-amber-300 ring-1 ring-amber-200 dark:border-amber-500/50 dark:ring-amber-500/20"
    : auto && answer.source === "ai"
      ? "border-fuchsia-300 dark:border-fuchsia-500/40"
      : auto
      ? "border-emerald-300 dark:border-emerald-500/40"
      : "border-slate-200 dark:border-slate-800";

  const single = typeof answer.value === "string" ? answer.value : "";
  const multi = Array.isArray(answer.value) ? answer.value : [];

  // Typing in the "Other" box also selects the Other option.
  const otherInput = (selectOther: () => Partial<FieldAnswer>) =>
    q.hasOther && (
      <input
        className="input mt-1"
        placeholder="Other…"
        aria-label={`${q.title} — other`}
        value={answer.otherText ?? ""}
        onChange={(e) => update({ ...selectOther(), otherText: e.target.value })}
      />
    );

  let control: React.ReactNode;
  switch (q.type) {
    case "short_text":
      control = <input id={id} className="input" value={single} onChange={(e) => update({ value: e.target.value })} />;
      break;
    case "paragraph":
      control = (
        <textarea id={id} rows={3} className="input resize-y" value={single} onChange={(e) => update({ value: e.target.value })} />
      );
      break;
    case "date":
      control = (
        <input
          id={id}
          type={q.dateOptions?.includeTime ? "datetime-local" : "date"}
          className="input max-w-xs"
          value={single}
          onChange={(e) => update({ value: e.target.value })}
        />
      );
      break;
    case "time":
      control = (
        <input id={id} type="time" className="input max-w-xs" value={single} onChange={(e) => update({ value: e.target.value })} />
      );
      break;
    case "dropdown":
      control = (
        <select id={id} className="input max-w-md" value={single} onChange={(e) => update({ value: e.target.value })}>
          <option value="">Choose…</option>
          {q.options.map((o) => (
            <option key={o.label} value={o.label}>
              {o.label}
            </option>
          ))}
        </select>
      );
      break;
    case "linear_scale":
      control = (
        <div className="flex flex-wrap items-center gap-3">
          {q.scaleLabels?.low && <span className="text-xs text-slate-500">{q.scaleLabels.low}</span>}
          {q.options.map((o) => (
            <label key={o.label} className="flex flex-col items-center gap-1 text-xs">
              {o.label}
              <input
                type="radio"
                name={id}
                className="h-4 w-4 accent-indigo-600"
                checked={single === o.label}
                onChange={() => update({ value: o.label })}
              />
            </label>
          ))}
          {q.scaleLabels?.high && <span className="text-xs text-slate-500">{q.scaleLabels.high}</span>}
          {single && (
            <button className="text-xs text-slate-500 underline" onClick={() => update({ value: "" })}>
              Clear
            </button>
          )}
        </div>
      );
      break;
    case "multiple_choice":
      control = (
        <div className="space-y-1.5">
          {q.options.map((o) => (
            <label key={o.label} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={id}
                className="h-4 w-4 accent-indigo-600"
                checked={single === o.label}
                onChange={() => update({ value: o.label })}
              />
              {o.label}
            </label>
          ))}
          {q.hasOther && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name={id}
                className="mt-3 h-4 w-4 accent-indigo-600"
                checked={single === OTHER_OPTION}
                onChange={() => update({ value: OTHER_OPTION })}
              />
              <span className="flex-1">{otherInput(() => ({ value: OTHER_OPTION }))}</span>
            </label>
          )}
          {single && (
            <button className="text-xs text-slate-500 underline" onClick={() => update({ value: "", otherText: "" })}>
              Clear selection
            </button>
          )}
        </div>
      );
      break;
    case "checkboxes": {
      const toggle = (v: string) => update({ value: multi.includes(v) ? multi.filter((x) => x !== v) : [...multi, v] });
      control = (
        <div className="space-y-1.5">
          {q.options.map((o) => (
            <label key={o.label} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-indigo-600"
                checked={multi.includes(o.label)}
                onChange={() => toggle(o.label)}
              />
              {o.label}
            </label>
          ))}
          {q.hasOther && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-3 h-4 w-4 accent-indigo-600"
                checked={multi.includes(OTHER_OPTION)}
                onChange={() => toggle(OTHER_OPTION)}
              />
              <span className="flex-1">{otherInput(() => ({ value: multi.includes(OTHER_OPTION) ? multi : [...multi, OTHER_OPTION] }))}</span>
            </label>
          )}
        </div>
      );
      break;
    }
  }

  return (
    <div className={`rounded-xl border bg-white p-4 shadow-sm transition dark:bg-slate-900 ${border}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium leading-snug">
          {q.title}
          {q.required && <span className="ml-1 text-rose-500">*</span>}
        </label>
        <div className="flex items-center gap-1.5">
          {badge && (
            <span title={answer.matchedBy} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
              {badge.text}
            </span>
          )}
          {needsInput && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              Needs input
            </span>
          )}
        </div>
      </div>
      {q.description && <p className="-mt-2 mb-3 whitespace-pre-line text-xs text-slate-500 dark:text-slate-400">{q.description}</p>}
      {control}
      {answer.matchedBy && filled && auto && answer.source !== "ai" && (
        <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">Matched by {answer.matchedBy}</p>
      )}
    </div>
  );
}
