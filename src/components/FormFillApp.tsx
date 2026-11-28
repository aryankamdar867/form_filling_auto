"use client";

import { useMemo, useState } from "react";
import { applyAiAnswers } from "@/lib/ai";
import { applyFallback, autoFill, isAnswered, summarize } from "@/lib/autofill";
import { buildPrefillUrl } from "@/lib/google-urls";
import { MAX_HISTORY, useHistory, useProfile } from "@/lib/storage";
import type { AiAnswerResponse, AnswerMap, HistoryEntry, ParsedForm, ParseFormResponse, Profile, SubmitFormResponse } from "@/lib/types";
import { HistoryList } from "./HistoryList";
import { ProfileDrawer } from "./ProfileDrawer";
import { QuestionField } from "./QuestionField";
import { ThemeToggle } from "./ThemeToggle";

type SubmitState =
  | { status: "idle" }
  | { status: "submitting" }
  | { status: "done"; ok: boolean; message: string; code?: string };

type AiState = { status: "idle" | "running" } | { status: "done" | "error"; message: string };

const isProfileEmpty = (p: Profile) =>
  ![p.fullName, p.firstName, p.lastName, p.email, p.phone, p.organization, p.rollNo].some((v) => v.trim()) &&
  p.customRules.length === 0 && !p.aboutMe.trim();

export function FormFillApp() {
  const [profile, setProfile] = useProfile();
  const [history, setHistory] = useHistory();
  const [profileOpen, setProfileOpen] = useState(false);

  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [parseError, setParseError] = useState<{ code: string; message: string } | null>(null);
  const [form, setForm] = useState<ParsedForm | null>(null);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [submit, setSubmit] = useState<SubmitState>({ status: "idle" });
  const [ai, setAi] = useState<AiState>({ status: "idle" });

  const summary = useMemo(() => (form ? summarize(form.questions, answers) : null), [form, answers]);
  const prefillUrl = useMemo(
    () => (form ? buildPrefillUrl(form.viewFormUrl, form.questions, answers) : ""),
    [form, answers],
  );

  const addHistory = (method: HistoryEntry["method"]) => {
    if (!form) return;
    const entry: HistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: form.title,
      url: form.viewFormUrl,
      submittedAt: new Date().toISOString(),
      method,
    };
    setHistory((h) => [entry, ...h].slice(0, MAX_HISTORY));
  };

  async function loadForm(target: string) {
    setLoading(true);
    setParseError(null);
    setSubmit({ status: "idle" });
    try {
      const res = await fetch("/api/parse-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: target }),
      });
      const data = (await res.json()) as ParseFormResponse;
      if (!data.ok) {
        setForm(null);
        setParseError(data.error);
        return;
      }
      setForm(data.form);
      setAi({ status: "idle" });
      if (profile.useAi) {
        // Profile first, then let the AI answer the rest, then the fallback default.
        const base = autoFill(data.form.questions, profile, { fallback: false });
        setAnswers(base);
        void fillWithAi(data.form, base, profile);
      } else {
        setAnswers(autoFill(data.form.questions, profile));
      }
    } catch {
      setForm(null);
      setParseError({ code: "NETWORK_ERROR", message: "Couldn't reach the FormFill server. Is it running?" });
    } finally {
      setLoading(false);
    }
  }

  async function fillWithAi(f: ParsedForm, current: AnswerMap, p: Profile) {
    const pending = f.questions.filter((q) => !isAnswered(current[q.entryId]));
    if (pending.length === 0) return;
    setAi({ status: "running" });
    try {
      const res = await fetch("/api/ai-answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formTitle: f.title,
          formDescription: f.description,
          questions: pending,
          context: {
            fullName: p.fullName || [p.firstName, p.lastName].filter(Boolean).join(" "),
            email: p.email,
            phone: p.phone,
            organization: p.organization,
            rollNo: p.rollNo,
            aboutMe: p.aboutMe,
          },
        }),
      });
      const data = (await res.json()) as AiAnswerResponse;
      if (!data.ok) {
        setAi({ status: "error", message: data.error.message });
        setAnswers((prev) => applyFallback(f.questions, prev, p));
        return;
      }
      const { filled } = applyAiAnswers(f.questions, current, data.answers);
      // Only fills questions that are still empty, so edits made while waiting are kept.
      setAnswers((prev) => applyFallback(f.questions, applyAiAnswers(f.questions, prev, data.answers).answers, p));
      const msg = `AI answered ${filled} question${filled === 1 ? "" : "s"} — please review them.`;
      setAi({ status: "done", message: data.note ? `${msg} ${data.note}` : msg });
    } catch {
      setAi({ status: "error", message: "Couldn't reach the AI service." });
      setAnswers((prev) => applyFallback(f.questions, prev, p));
    }
  }

  function reapplyProfile(p: Profile = profile) {
    if (!form) return;
    const fresh = autoFill(form.questions, p);
    // Keep anything the user edited by hand.
    setAnswers((prev) => {
      const next: AnswerMap = { ...fresh };
      for (const [k, a] of Object.entries(prev)) {
        if (a.source === "manual" || (a.source === "ai" && !isAnswered(fresh[k]))) next[k] = a;
      }
      return next;
    });
  }

  async function handleSubmit() {
    if (!form) return;
    setSubmit({ status: "submitting" });
    try {
      const res = await fetch("/api/submit-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formResponseUrl: form.formResponseUrl,
          answers,
          questions: form.questions.map(({ entryId, type }) => ({ entryId, type })),
          pageCount: form.pageCount,
          fbzx: form.fbzx,
        }),
      });
      const data = (await res.json()) as SubmitFormResponse;
      if (data.ok) {
        setSubmit({ status: "done", ok: true, message: data.message });
        addHistory("direct");
      } else {
        setSubmit({ status: "done", ok: false, message: data.error.message, code: data.error.code });
      }
    } catch {
      setSubmit({ status: "done", ok: false, message: "Network error while submitting. Try the pre-filled link instead." });
    }
  }

  const reset = () => {
    setForm(null);
    setAnswers({});
    setSubmit({ status: "idle" });
    setParseError(null);
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col px-4 pb-16">
      <header className="sticky top-0 z-30 -mx-4 mb-6 flex items-center justify-between border-b border-slate-200/70 bg-slate-50/80 px-4 py-3 backdrop-blur dark:border-slate-800/70 dark:bg-slate-950/80">
        <button onClick={reset} className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-sm text-white">F</span>
          FormFill
        </button>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <button className="btn btn-secondary" onClick={() => setProfileOpen(true)}>
            Profile
          </button>
        </div>
      </header>

      <form
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) loadForm(url.trim());
        }}
      >
        <label htmlFor="form-url" className="text-sm font-medium">
          Google Form link
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            id="form-url"
            className="input flex-1"
            placeholder="https://forms.gle/… or https://docs.google.com/forms/d/e/…/viewform"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoComplete="off"
            inputMode="url"
          />
          <button className="btn btn-primary" disabled={loading || !url.trim()}>
            {loading ? "Reading form…" : "Load & auto-fill"}
          </button>
        </div>
        {isProfileEmpty(profile) && (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Tip:{" "}
            <button type="button" className="text-indigo-600 underline dark:text-indigo-400" onClick={() => setProfileOpen(true)}>
              set up your profile
            </button>{" "}
            first so FormFill has something to fill in.
          </p>
        )}
      </form>

      {parseError && (
        <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
          <p className="font-semibold">
            {parseError.code === "LOGIN_REQUIRED" ? "Sign-in required" : "Couldn't load this form"}
          </p>
          <p className="mt-1">{parseError.message}</p>
          {parseError.code === "LOGIN_REQUIRED" && /^https?:\/\//.test(url.trim()) && (
            <a className="mt-2 inline-block underline" href={url.trim()} target="_blank" rel="noopener noreferrer">
              Open the form in a new tab ↗
            </a>
          )}
        </div>
      )}

      {form && summary && (
        <section className="mt-6 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h1 className="text-xl font-semibold">{form.title}</h1>
            {form.description && (
              <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-400">{form.description}</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                {summary.autoFilled} of {summary.total} fields auto-filled
                {" • "}
                {summary.requiredRemaining === 0 ? "all required answered" : `${summary.requiredRemaining} required remaining`}
              </span>
              <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => reapplyProfile()}>
                ↻ Re-apply profile
              </button>
              {summary.answered < summary.total && (
                <button
                  className="btn btn-ghost px-2 py-1 text-xs text-fuchsia-700 dark:text-fuchsia-300"
                  disabled={ai.status === "running"}
                  onClick={() => fillWithAi(form, answers, profile)}
                >
                  {ai.status === "running" ? "AI is answering…" : "✨ Fill remaining with AI"}
                </button>
              )}
            </div>
            {ai.status === "running" && (
              <p className="mt-3 animate-pulse text-xs text-fuchsia-700 dark:text-fuchsia-300">
                ✨ AI is answering the questions your profile didn&apos;t cover… (long forms can take up to a minute on the free tier)
              </p>
            )}
            {(ai.status === "done" || ai.status === "error") && (
              <p
                className={`mt-3 text-xs ${ai.status === "error" ? "text-rose-700 dark:text-rose-300" : "text-fuchsia-700 dark:text-fuchsia-300"}`}
              >
                {ai.status === "error" ? "AI: " : "✨ "}
                {ai.message}
              </p>
            )}
            {form.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-amber-700 dark:text-amber-300">
                {form.warnings.map((w) => (
                  <li key={w}>⚠ {w}</li>
                ))}
              </ul>
            )}
          </div>

          {form.questions.length === 0 && (
            <p className="text-sm text-slate-500">This form has no questions FormFill can fill.</p>
          )}

          {form.questions.map((q) => (
            <QuestionField
              key={q.entryId}
              question={q}
              answer={answers[q.entryId]}
              onChange={(a) => setAnswers((prev) => ({ ...prev, [q.entryId]: a }))}
            />
          ))}

          <div className="sticky bottom-4 z-20 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
            {submit.status === "done" && (
              <div
                role="status"
                className={`mb-3 rounded-lg px-3 py-2 text-sm ${
                  submit.ok
                    ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200"
                    : "bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200"
                }`}
              >
                {submit.ok ? "✓ " : "✕ "}
                {submit.message}
              </div>
            )}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {summary.requiredRemaining > 0
                  ? `Answer ${summary.requiredRemaining} more required question${summary.requiredRemaining === 1 ? "" : "s"} to submit directly.`
                  : "Ready to submit."}
              </p>
              <div className="flex gap-2">
                <a
                  className="btn btn-secondary"
                  href={prefillUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => addHistory("prefill")}
                  title="Open Google's own form with your answers pre-filled — works for sign-in or CAPTCHA forms"
                >
                  Open pre-filled form ↗
                </a>
                <button
                  className="btn btn-primary"
                  onClick={handleSubmit}
                  disabled={submit.status === "submitting" || summary.requiredRemaining > 0 || (submit.status === "done" && submit.ok)}
                >
                  {submit.status === "submitting" ? "Submitting…" : submit.status === "done" && submit.ok ? "Submitted" : "Submit"}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {!form && (
        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 text-sm font-semibold">Recent submissions</h2>
          <HistoryList
            history={history}
            onOpen={(u) => {
              setUrl(u);
              loadForm(u);
            }}
            onClear={() => setHistory([])}
          />
        </section>
      )}

      <ProfileDrawer
        open={profileOpen}
        profile={profile}
        onClose={() => setProfileOpen(false)}
        onSave={(p) => {
          setProfile(p);
          reapplyProfile(p);
        }}
      />
    </div>
  );
}
