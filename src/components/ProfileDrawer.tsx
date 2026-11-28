"use client";

import { useEffect, useState } from "react";
import type { CustomRule, Profile } from "@/lib/types";

const FIELDS: { key: keyof Omit<Profile, "customRules" | "fallback" | "aboutMe" | "useAi">; label: string; type?: string; placeholder: string }[] = [
  { key: "fullName", label: "Full name", placeholder: "Asha Verma" },
  { key: "firstName", label: "First name", placeholder: "Asha" },
  { key: "lastName", label: "Last name", placeholder: "Verma" },
  { key: "email", label: "Email", type: "email", placeholder: "asha@example.com" },
  { key: "phone", label: "Phone number", type: "tel", placeholder: "+91 98765 43210" },
  { key: "organization", label: "College / Company", placeholder: "ABC Institute of Technology" },
  { key: "rollNo", label: "Roll No / ID", placeholder: "21CS1042" },
];

const newId = () => Math.random().toString(36).slice(2, 10);

interface Props {
  open: boolean;
  profile: Profile;
  onSave: (p: Profile) => void;
  onClose: () => void;
}

export function ProfileDrawer({ open, profile, onSave, onClose }: Props) {
  // Edit a draft; commit on Save so half-typed values don't trigger re-fills.
  const [draft, setDraft] = useState<Profile>(profile);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setDraft(profile);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const setRule = (id: string, patch: Partial<CustomRule>) =>
    set("customRules", draft.customRules.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <div className={`fixed inset-0 z-40 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open} inert={!open}>
      <div
        className={`absolute inset-0 bg-slate-900/40 backdrop-blur-sm transition-opacity ${open ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Profile"
        className={`absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-white shadow-2xl transition-transform dark:bg-slate-900 ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-semibold">Your profile</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Stored only in this browser (localStorage).</p>
          </div>
          <button className="btn btn-ghost px-2" onClick={onClose} aria-label="Close profile">
            ✕
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <section className="grid grid-cols-2 gap-3">
            {FIELDS.map((f) => (
              <label key={f.key} className={f.key === "fullName" || f.key === "email" || f.key === "organization" ? "col-span-2" : ""}>
                <span className="label">{f.label}</span>
                <input
                  className="input"
                  type={f.type ?? "text"}
                  value={draft[f.key]}
                  placeholder={f.placeholder}
                  onChange={(e) => set(f.key, e.target.value)}
                />
              </label>
            ))}
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Custom rules</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  If a question contains the keyword, use the answer. Custom rules win over built-ins. For checkboxes,
                  separate multiple answers with commas.
                </p>
              </div>
            </div>
            <div className="space-y-2">
              {draft.customRules.length === 0 && (
                <p className="rounded-lg border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-700">
                  No rules yet — e.g. <code>city</code> → <code>Pune</code>
                </p>
              )}
              {draft.customRules.map((r) => (
                <div key={r.id} className="flex items-center gap-2">
                  <input
                    className="input"
                    placeholder="keyword"
                    aria-label="Keyword"
                    value={r.keyword}
                    onChange={(e) => setRule(r.id, { keyword: e.target.value })}
                  />
                  <span className="text-slate-400">→</span>
                  <input
                    className="input"
                    placeholder="answer"
                    aria-label="Answer"
                    value={r.answer}
                    onChange={(e) => setRule(r.id, { answer: e.target.value })}
                  />
                  <button
                    className="btn btn-ghost px-2 text-rose-600"
                    aria-label="Remove rule"
                    onClick={() => set("customRules", draft.customRules.filter((x) => x.id !== r.id))}
                  >
                    ✕
                  </button>
                </div>
              ))}
              <button
                className="btn btn-secondary w-full"
                onClick={() => set("customRules", [...draft.customRules, { id: newId(), keyword: "", answer: "" }])}
              >
                + Add rule
              </button>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">✨ AI answers</h3>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  className="accent-indigo-600"
                  checked={draft.useAi}
                  onChange={(e) => set("useAi", e.target.checked)}
                />
                Use AI for unmatched questions
              </label>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Questions your profile doesn&apos;t cover are answered by a free AI model — Groq, OpenRouter or Gemini (needs e.g. <code>GROQ_API_KEY</code>{" "}
              in <code>.env.local</code>). The questions and your profile details below are sent to that provider.
            </p>
            <label className="mt-2 block">
              <span className="label">About me (context for the AI)</span>
              <textarea
                className="input resize-y"
                rows={4}
                value={draft.aboutMe}
                placeholder="e.g. 3rd-year CS student in Pune, interested in AI and web dev, vegetarian, T-shirt size M, free on weekends."
                onChange={(e) => set("aboutMe", e.target.value)}
              />
            </label>
          </section>

          <section>
            <h3 className="text-sm font-semibold">Unmatched text fields</h3>
            <div className="mt-2 space-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="fallback"
                  className="accent-indigo-600"
                  checked={draft.fallback.mode === "blank"}
                  onChange={() => set("fallback", { ...draft.fallback, mode: "blank" })}
                />
                Leave blank
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="fallback"
                  className="accent-indigo-600"
                  checked={draft.fallback.mode === "default"}
                  onChange={() => set("fallback", { ...draft.fallback, mode: "default" })}
                />
                Fill with a default value
              </label>
              {draft.fallback.mode === "default" && (
                <div className="ml-6 space-y-2">
                  <input
                    className="input"
                    value={draft.fallback.value}
                    aria-label="Default value"
                    onChange={(e) => set("fallback", { ...draft.fallback, value: e.target.value })}
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                    <input
                      type="checkbox"
                      className="accent-indigo-600"
                      checked={draft.fallback.requiredOnly}
                      onChange={(e) => set("fallback", { ...draft.fallback, requiredOnly: e.target.checked })}
                    />
                    Only for required questions
                  </label>
                </div>
              )}
            </div>
          </section>
        </div>

        <footer className="flex gap-2 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
          <button className="btn btn-secondary flex-1" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary flex-1"
            onClick={() => {
              onSave({ ...draft, customRules: draft.customRules.filter((r) => r.keyword.trim() || r.answer.trim()) });
              onClose();
            }}
          >
            Save profile
          </button>
        </footer>
      </aside>
    </div>
  );
}
