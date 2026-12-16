# 0035. Translation runs on Cloudflare Workers AI, with Gemini as fallback

Date: 16 December 2026. Status: accepted (owner request).

## Decision

`services/ai-api` translates on Cloudflare Workers AI first, through the Worker's `AI` binding, using `@cf/meta/llama-4-scout-17b-16e-instruct` (`WORKERS_AI_MODEL`). Each request is split into chunks of 5 lines that run in parallel. A chunk goes to Gemini when Workers AI fails, times out (12 s) or returns malformed JSON. The Gemini fallback uses fast models with minimal thinking, in order (`GEMINI_TRANSLATION_MODELS`: `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`); a busy, timed-out or malformed answer hands over to the next model. OCR keeps `GEMINI_MODEL`. Lines whose Workers AI translation fails validation are retried through Gemini. AI OCR stays on Gemini.

Both providers share one prompt, schema and validation path (`src/translation.ts`): protected fragments, line IDs and target script are checked the same way whichever model answered.

## Why

- Gemini was failing in production. Workers AI runs in the same Cloudflare account as the Worker, needs no key, and has a free 10,000 neurons a day.
- Probe on 16 December 2026 (5 official-notice lines, both directions, through the binding):
  - Llama 4 Scout: correct both ways, including terms such as अवर सचिव; 3–5 s; 13 neurons.
  - Gemma 4 26B: correct, but 17–37 s because it reasons before answering.
  - gpt-oss-120b: wrong official terms in English → Hindi (कर्मचारी… for Personnel, अंडर सेक्रेटरी).
- One 40-line call on Llama 4 Scout took 31–45 s, which is longer than the apps' 35 s request timeout. The same 40 lines took 11 s as 4 parallel 10-line calls and 5.6 s as 8 parallel 5-line calls, for about 13% more neurons. Neither app needs a release.
- Second probe (same day): GLM 4.7 Flash (16–44 s), gpt-oss-20b and Granite 4.0 Micro got official terms wrong (उप सचिव, Ministry of Labour); Llama 3.3 70B fast returned empty results under the JSON schema. All Workers AI models share the daily neuron allowance, so a second free model would not help once it runs out.
- Gemini: `gemini-3.5-flash` returned 503 "high demand" during testing, and every Gemini model tried did so at least once, which matches the production failures. `gemini-3.5-flash-lite` at minimal thinking answered 5 lines in 1.7–6 s, against 9 s for `gemini-3.5-flash` at medium; `gemini-3.8-flash` took 45–55 s.
- About 100 neurons for a 40-line page means roughly 100 full pages a day fit in the free allowance. When that runs out, Workers AI errors and Gemini takes over.

## Rejected

- `@cf/ai4bharat/indictrans2-en-indic-1B`: English → Indic only, with no Hindi → English and no use of line context.
- Raising the client timeout: it needs a mobile release and makes users wait longer.
- Gemma 4 as primary: too slow for a full page.

## Consequences

- Privacy, terms, data-safety, about, FAQ and consent copy name Cloudflare Workers AI for translation, with Gemini as backup (English and Hindi).
- The response `model` field lists each model that answered, for example `@cf/meta/llama-4-scout-17b-16e-instruct, gemini-3.5-flash`.
- Translation quality was checked on 5 lines, not on a full corpus. Watch real pages after deploy.
