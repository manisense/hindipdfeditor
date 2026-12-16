# 0035. Translation runs on Cloudflare Workers AI, with Gemini as fallback

Date: 16 December 2026. Status: accepted (owner request).

## Decision

`services/ai-api` translates on Cloudflare Workers AI first, through the Worker's `AI` binding, using `@cf/meta/llama-4-scout-17b-16e-instruct` (`WORKERS_AI_MODEL`). Each request is split into chunks of 10 lines that run in parallel. A chunk goes to Gemini when Workers AI fails, times out (20 s) or returns malformed JSON. Lines whose Workers AI translation fails validation are retried through Gemini. AI OCR stays on Gemini.

Both providers share one prompt, schema and validation path (`src/translation.ts`): protected fragments, line IDs and target script are checked the same way whichever model answered.

## Why

- Gemini was failing in production. Workers AI runs in the same Cloudflare account as the Worker, needs no key, and has a free 10,000 neurons a day.
- Probe on 16 December 2026 (5 official-notice lines, both directions, through the binding):
  - Llama 4 Scout: correct both ways, including terms such as अवर सचिव; 3–5 s; 13 neurons.
  - Gemma 4 26B: correct, but 17–37 s because it reasons before answering.
  - gpt-oss-120b: wrong official terms in English → Hindi (कर्मचारी… for Personnel, अंडर सेक्रेटरी).
- One 40-line call on Llama 4 Scout took 31–45 s, which is longer than the apps' 35 s request timeout. Ten-line chunks in parallel stay near 10 s, so neither app needs a release.
- About 100 neurons for a 40-line page means roughly 100 full pages a day fit in the free allowance. When that runs out, Workers AI errors and Gemini takes over.

## Rejected

- `@cf/ai4bharat/indictrans2-en-indic-1B`: English → Indic only, with no Hindi → English and no use of line context.
- Raising the client timeout: it needs a mobile release and makes users wait longer.
- Gemma 4 as primary: too slow for a full page.

## Consequences

- Privacy, terms, data-safety, about, FAQ and consent copy name Cloudflare Workers AI for translation, with Gemini as backup (English and Hindi).
- The response `model` field lists each model that answered, for example `@cf/meta/llama-4-scout-17b-16e-instruct, gemini-3.5-flash`.
- Translation quality was checked on 5 lines, not on a full corpus. Watch real pages after deploy.
