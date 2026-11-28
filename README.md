# FormFill

Paste a Google Form link → FormFill reads its questions, auto-fills answers from your saved profile, lets you review and edit everything, then submits the form for you (or opens Google's own pre-filled form).

Built with Next.js (App Router), TypeScript and Tailwind CSS v4.

## Setup

Requires Node.js 20.9+.

```bash
npm install
npm run dev        # http://localhost:3000
```

### AI answers (optional, free)

Questions your profile can't match (e.g. "Why do you want to join?", "T-shirt size", a rating) can be answered by an AI model. Pick **one** free provider, put its key in `.env.local` (copy `.env.example`), and restart `npm run dev`:

| Provider | Free tier | Get a key | `.env.local` |
| --- | --- | --- | --- |
| **Groq** (recommended) | Free, no card, very fast; gpt-oss / Qwen models | <https://console.groq.com/keys> | `GROQ_API_KEY=...` |
| OpenRouter | Free `:free` models, no card; lower daily limits | <https://openrouter.ai/keys> | `OPENROUTER_API_KEY=...` |
| Google Gemini | Free tier via AI Studio | <https://aistudio.google.com/apikey> | `GEMINI_API_KEY=...` |

If several keys are set, FormFill uses Groq → OpenRouter → Gemini unless you set `AI_PROVIDER=groq|openrouter|gemini`. `AI_MODEL` overrides the default model (`openai/gpt-oss-120b` on Groq, `meta-llama/llama-3.3-70b-instruct:free` on OpenRouter, `gemini-2.5-flash` on Gemini) . If a provider retires the default model, FormFill automatically switches to a current one from that provider (on Groq and OpenRouter).

Order of filling: profile & custom rules → AI for anything still empty → your fallback default. AI answers get a purple **✨ AI** badge; review them before submitting. Add an *About me* paragraph in the Profile drawer to give the AI better context, or turn AI off there. You can also click **✨ Fill remaining with AI** on the review screen.

Privacy: the questions plus your profile details (name, email, phone, college, roll no, *About me*) are sent to the provider you choose. Free tiers may log or use that data, so don't put anything in *About me* you wouldn't want shared. Keys stay on the server and are never sent to the browser. If you hit a free-tier rate limit you'll see a message; wait a minute and retry.

Other scripts:

| Command          | What it does                         |
| ---------------- | ------------------------------------ |
| `npm run build`  | Production build (type-checks)       |
| `npm start`      | Serve the production build           |
| `npm run lint`   | ESLint (next/core-web-vitals + TS)   |
| `npm test`       | Vitest unit tests                    |

## How it works

1. **Profile** (top-right *Profile* button) — name, first/last name, email, phone, college/company, roll no/ID, plus custom `keyword → answer` rules and a fallback for unmatched text fields. Everything is saved in your browser's `localStorage`; nothing is stored on the server.
2. **`POST /api/parse-form`** `{ url }` — the server follows redirects (so `forms.gle/...` works), only ever to Google hosts, fetches the viewform HTML, extracts the `FB_PUBLIC_LOAD_DATA_` JSON and returns a typed `ParsedForm` (title, description, `formResponse` URL, ordered questions with `entry.<id>`, type, required flag, options). Errors come back as `{ ok: false, error: { code, message } }` with codes such as `LOGIN_REQUIRED`, `FORM_CLOSED`, `FORM_NOT_FOUND`, `PAYLOAD_NOT_FOUND`, `NOT_GOOGLE_FORM`, `NETWORK_ERROR`.
3. **Auto-fill** — case-insensitive, whole-word keyword matching on the question title. The most specific keyword wins (so *"Name of your college"* fills your college, not your name), with exclusions for look-alikes (*"Father's name"*, *"Team name"*). Custom rules always beat built-ins. Choice answers are matched to the form's options case-insensitively; for checkboxes, separate values with commas, and values that aren't options go into "Other" when the form has one.
4. **Review** — every question gets a fitting input. Green = auto-filled, amber = required and still empty. A badge shows e.g. *"6 of 8 fields auto-filled • 2 required remaining"*.
5. **Submit**
   - **Submit** → `POST /api/submit-form` sends an `application/x-www-form-urlencoded` POST to the form's `formResponse` endpoint (checkboxes repeat the `entry.<id>` key; dates/times are split into `_year/_month/_day/_hour/_minute`; `pageHistory` is included for multi-section forms).
   - **Open pre-filled form ↗** → opens Google's native `viewform?usp=pp_url&entry.…=…` link in a new tab so you can check and submit yourself.
   - Submissions are added to a local history list (title, URL, time).

Supported question types: short answer, paragraph, multiple choice, checkboxes, dropdown, linear scale / rating, date (with optional time), time, and multiple-choice / checkbox grids (one row per question). File-upload questions need sign-in and are skipped with a warning.

## Public vs. login-restricted forms

FormFill's server talks to Google **anonymously**: it does not have, and never asks for, your Google account.

- **Public forms** (anyone with the link, no sign-in) work end to end: parse, auto-fill, and direct submit.
- **Sign-in-required forms** — restricted to an organization (e.g. *only users in yourcollege.edu*), collecting *verified* email addresses, limiting to one response per person, or containing file uploads — redirect anonymous visitors to the Google sign-in page. FormFill can't read or submit those; you'll get a `LOGIN_REQUIRED` error. Open the form in your own signed-in browser instead.
- If a form loads but direct submission fails (CAPTCHA, validation rules, or Google changing behaviour), use **Open pre-filled form** — your answers are carried over and you submit in Google's own UI.

Google doesn't document `FB_PUBLIC_LOAD_DATA_` or the `formResponse` endpoint, so either may change. Only submit forms you're actually meant to fill in, and check your answers on the review screen first.

## Project layout

```
src/
  app/
    api/parse-form/route.ts    # fetch + parse a form
    api/submit-form/route.ts   # POST answers to formResponse
    api/ai-answers/route.ts    # AI answers for unmatched questions
    layout.tsx, page.tsx, globals.css
  components/                  # FormFillApp, QuestionField, ProfileDrawer, HistoryList, ThemeToggle
  lib/
    types.ts                   # ParsedForm / FormQuestion / Profile / API types
    parser.ts                  # FB_PUBLIC_LOAD_DATA_ extraction + parsing
    autofill.ts                # keyword matcher, auto-fill, summary
    ai.ts                      # AI prompt + validating model answers
    server/ai-providers.ts     # Groq / OpenRouter / Gemini clients
    google-urls.ts             # URL allow-listing, submission body, pre-fill link
    storage.ts                 # localStorage hooks (profile, history)
    server/fetch-form.ts       # redirect-safe fetch to Google hosts
tests/                         # Vitest: parser + matcher with realistic payloads
```
