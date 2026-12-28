# Review Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix every problem found in the 28 December 2026 review of the web app, the Android app and the shared AI API, most harmful first.

**Architecture:** Small, independent fixes inside existing modules. No new runtime dependencies. The AI API gains one D1 table and one counter method; everything else reuses what is there.

**Tech Stack:** TypeScript, React 19 + Vite + Vitest (web, engine, API), Expo SDK 56 + Jest (mobile), Cloudflare Workers + D1 (API), GitHub Actions.

**Spec:** The review findings, restated in "Findings covered" below.

## Global Constraints

- Never draw Devanagari through `Canvas.drawText()`, `PdfDocument` or pdf-lib string `drawText()`. (Latin test text in tests is fine.)
- Never overwrite or mutate the source PDF.
- Font inspection fails closed: unknown means blocked, not allowed.
- TypeScript strict; no `any` without a one-line reason. Exported functions in `mobile-app/src/lib` state units.
- No emojis in UI. One language per screen: web strings through `tx(en, hi)`, mobile through `tx(en, hi)`.
- Primary buttons are solid `#1843DD`. Spacing only from 4/8/12/16/24/32/48/64.
- Behaviour changes update `mobile-app/CHANGELOG.md` or `web-app/CHANGELOG.md` in the same commit. Cross-platform changes update both.
- Commits use `feat:`, `fix:`, `docs:`, `test:`, `chore:`, `ci:` and end with the attribution line from the session.
- Do not commit `pdfs-for-testing/`.
- On this Mac, mobile tests need `--watchman=false`.

## Findings covered

| # | Finding | Task |
|---|---|---|
| B1 | Merge/Split blank out owner-locked PDFs and report success | 1 (web), 2 (mobile) |
| B1a | Two more engine readers copy locked data undecoded (form labels, page content) | 1 |
| B2 | Privacy policy denies the broad storage access the app asks for | 3 |
| B3 | AI limits can be bypassed; no cap on spend | 4, 5 |
| B3a | A refused AI request still uses up a document and pages of the daily limit | 5 |
| B4 | Mobile misses spaced/hyphenated legacy fonts, Shree-Lipi and unnamed fonts | 7 |
| I1 | Undo drops detected text | 8 |
| I3 | Lines land on the wrong page after inserting a blank page | 8 |
| I4 | Fast double tap makes two replacements | 9 |
| I2 | Stars get lost | 10 |
| I5 | Mobile Translate has no page limit | 11 |
| I5a | Translate and Compress leave page images in the phone's cache | 11 |
| I6 | Phone web editor hides the PDF | 12 |
| I7, I8 | Web Translate rejects scans; direction is locked | 13 |
| I9 | AI fallback can outlast the apps' 35 s timeout | 6 |
| I10 | No tests run on pull requests | 15 |
| M1, M2 | Formatting failures; vulnerable dev packages | 14 |
| M3 | Two decision records numbered 0033 | 16 |

## What was tried before writing this version

The plan's code was run in a scratch copy of the repository on 28 December 2026. Nothing in the repository changed. In that copy:

- The new tests for Tasks 1, 2, 5, 7, 8, 10 and the page-image half of 11 were run against today's code and failed. With the changes, 292 mobile tests, 48 API tests and every web and engine test passed, as did type checks and lint, and Prettier passed for the whole mobile app.
- The website was built with Tasks 1, 12 and 13 in place. `browser-smoke.cjs` and all 29 `edit-quality-gate.mjs` cases passed in Chrome.
- Not tried: a phone or emulator, live AI calls, the release steps, the GitHub workflow, and `npm audit fix`. The screen changes in Tasks 8, 9 and 11 were type-checked and linted but not used on a device.

## Order, branches and releases

One branch and pull request per phase, merged in this order. Start each branch from `main` after the previous merge, since every phase adds to the same changelog heading. Merging to `main` deploys the website.

| Phase | Tasks | Branch | Ships through |
|---|---|---|---|
| A. Lost pages and privacy text | 1-3 | `fix/locked-pdfs-and-privacy` | Website deploy; mobile build |
| B. AI cost caps | 4-6 | `fix/ai-usage-caps` | D1 migration, **then** API deploy |
| C. Mobile editor safety | 7-11 | `fix/mobile-editor-safety` | Mobile build (JS only) |
| D. Web usability | 12, 13 | `fix/web-phone-editor-translate` | Website deploy |
| E. Guard rails | 14-16 | `chore/review-guard-rails` | Nothing user-facing |

Task 17 is the closing check and runs after each phase as well as at the end.

## Decisions for the owner

Each has a default, so work can start without waiting.

1. **Storage permission (Task 3).** Default: keep `MANAGE_EXTERNAL_STORAGE` because the Files tab depends on it, correct the policy, and file Google Play's all-files-access declaration. Alternative: remove the permission; the Files tab then lists only files opened through the picker.
2. **Daily AI ceiling (Task 5).** Default: 60,000,000 characters a day for all users together. Change one variable, `AI_DAILY_UNITS_GLOBAL`, once you know what a normal day costs.
3. **GitHub Actions billing (Task 15).** The November audit recorded a billing lock on Actions. Checks on pull requests need it cleared.

---

## Phase A: lost pages and privacy text

### Task 1: Web Merge and Split keep the pages of locked PDFs

**Files:**
- Create: `packages/pdf-engine/src/pdfOps.test.ts`
- Create: `packages/pdf-engine/src/pdfPageContents.test.ts`
- Modify: `packages/pdf-engine/src/pdfOps.ts:29-80,140-145`
- Modify: `packages/pdf-engine/src/pdfFormRead.ts:139`, `packages/pdf-engine/src/pdfPageContents.ts:53`
- Modify: `web-app/editor/src/lib/userMessages.ts:18`
- Test: `web-app/editor/src/lib/userMessages.test.ts`

**Interfaces:**
- Produces: `loadSourcePdf(bytes: Uint8Array): Promise<PDFDocument>` (module-private in `pdfOps.ts`).

Background: pdf-lib with `ignoreEncryption: true` copies the still-encrypted page data, so pages come out blank. With `password: ''` it decrypts owner-locked files, loads plain files unchanged, and throws `NEEDS PASSWORD` for files that need a password to open. All three were checked in a script.

- [ ] **Step 1: Write the failing test**

```ts
// packages/pdf-engine/src/pdfOps.test.ts
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { mergePdfFiles, splitPdfFile } from "./pdfOps";
import { pageContents } from "./pdfPageContents";

async function pdfFile(
  text: string,
  lock?: { ownerPassword: string; userPassword: string },
): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 300]).drawText(text, { x: 20, y: 100, font });
  if (lock) doc.encrypt(lock);
  const bytes = await doc.save({ useObjectStreams: false });
  return new File([bytes.slice().buffer], `${text}.pdf`, { type: "application/pdf" });
}

/** `text` as pdf-lib writes it in a page's content stream. */
const drawn = (text: string) =>
  [...text].map((char) => char.charCodeAt(0).toString(16).toUpperCase()).join("");

const OWNER_LOCK = { ownerPassword: "owner", userPassword: "" };

describe("locked PDFs", () => {
  it("merge keeps the pages of an owner-locked PDF", async () => {
    const merged = await mergePdfFiles([await pdfFile("LOCKED", OWNER_LOCK), await pdfFile("OPEN")]);
    expect(await pageContents(merged, 0)).toContain(drawn("LOCKED"));
    expect(await pageContents(merged, 1)).toContain(drawn("OPEN"));
  });

  it("split keeps the pages of an owner-locked PDF", async () => {
    const split = await splitPdfFile(await pdfFile("LOCKED", OWNER_LOCK), 1, 1);
    expect(await pageContents(split, 0)).toContain(drawn("LOCKED"));
  });

  it("merge refuses a PDF that needs a password to open", async () => {
    const secret = await pdfFile("SECRET", { ownerPassword: "owner", userPassword: "user" });
    await expect(mergePdfFiles([secret, await pdfFile("OPEN")])).rejects.toThrow(/password/i);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `cd web-app/editor && npx vitest run ../../packages/pdf-engine/src/pdfOps.test.ts`
Expected: 3 FAIL. The locked page data cannot be read ("Unknown compression method in flate stream"), and the password case resolves instead of rejecting.

The test reads pages with `pageContents`, not pdf.js text: importing `pdfOps.ts` points the pdf.js worker at an `http:` address that Node cannot load.

- [ ] **Step 3: Implement**

In `packages/pdf-engine/src/pdfOps.ts`, add:

```ts
/**
 * Loads a source PDF for copying. The empty password opens files that are only locked against
 * changes (common for government notices); without it their pages are copied still encrypted and
 * come out blank. Throws when the file needs a password to open.
 */
async function loadSourcePdf(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { password: "" });
}
```

Replace the three `PDFDocument.load(await fileToBytes(file), { ignoreEncryption: true })` calls (merge, split, `getPdfPageCount`) with `loadSourcePdf(await fileToBytes(file))`.

- [ ] **Step 4: Show the password message for this error**

Add to `web-app/editor/src/lib/userMessages.test.ts`:

```ts
it("explains pdf-lib's password error", () => {
  expect(openFailureMessage(new Error("NEEDS PASSWORD")).en).toContain("password-protected");
});
```

In `userMessages.ts:18` change the pattern:

```ts
if (errorName(error) === 'PasswordException' || /encrypt|password/i.test(text)) {
```

- [ ] **Step 5: Fix the two readers with the same mistake**

`pdfPageContents.ts` hands encrypted bytes to the text reader, and `pdfFormRead.ts` reads scrambled field labels. Write the failing test:

```ts
// packages/pdf-engine/src/pdfPageContents.test.ts
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { expect, it } from "vitest";

import { pageContents } from "./pdfPageContents";

it("decrypts the content of an owner-locked page", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 300]).drawText("LOCKED", { x: 20, y: 100, font });
  doc.encrypt({ ownerPassword: "owner", userPassword: "" });
  const bytes = await doc.save({ useObjectStreams: false });
  expect(await pageContents(bytes, 0)).toContain("Tj");
});
```

Run it (`npx vitest run ../../packages/pdf-engine/src/pdfPageContents.test.ts`) and see it fail, then replace `ignoreEncryption: true` with `password: ""` in both files. Afterwards `grep -rn "ignoreEncryption" packages/pdf-engine/src` should list only `outputDocument.ts`, which already passes the password.

- [ ] **Step 6: Run the tests**

Run: `cd web-app/editor && npx vitest run && npx tsc --noEmit && npm run lint`
Expected: PASS, no lint or type errors.

- [ ] **Step 7: Changelog and commit**

Add under a new heading in `web-app/CHANGELOG.md`:

```markdown
## Fixes from the December review

### Fixed
- Merge PDF and Split PDF keep the pages of PDFs that are locked against changes. Before, those pages came out blank and the tool still said the file was ready. A PDF that needs a password to open now gives the password message.
```

```bash
git add packages/pdf-engine/src web-app/editor/src/lib/userMessages.ts web-app/editor/src/lib/userMessages.test.ts web-app/CHANGELOG.md
git commit -m "fix(web): keep pages of owner-locked PDFs in Merge and Split"
```

### Task 2: Mobile Merge and Split keep the pages of locked PDFs

**Files:**
- Modify: `mobile-app/src/lib/pdfOps.ts:64,88,130`
- Test: `mobile-app/src/lib/pdfOps.test.ts`

- [ ] **Step 1: Write the failing test**

Extend the pdf-lib import in `pdfOps.test.ts` to
`import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, StandardFonts } from '@cantoo/pdf-lib';`
and add:

```ts
async function lockedPdfBase64(userPassword = ''): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 300]).drawText('LOCKED', { x: 20, y: 100, font });
  doc.encrypt({ ownerPassword: 'owner', userPassword });
  return Buffer.from(await doc.save({ useObjectStreams: false })).toString('base64');
}

/** True when page 1 of the PDF last written by the code under test still draws text. */
async function writtenPageDrawsText(): Promise<boolean> {
  const calls = mockWriteAsStringAsync.mock.calls;
  const doc = await PDFDocument.load(calls[calls.length - 1][1] as string);
  const contents = doc.getPage(0).node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents];
  return streams.some(
    (stream) =>
      stream instanceof PDFRawStream &&
      Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1').includes('Tj'),
  );
}

describe('owner-locked PDFs', () => {
  it('merge keeps their pages', async () => {
    mockReadAsStringAsync.mockResolvedValue(await lockedPdfBase64());
    await mergePdfFiles(['file:///a.pdf', 'file:///b.pdf']);
    expect(await writtenPageDrawsText()).toBe(true);
  });

  it('extract and split keep their pages', async () => {
    mockReadAsStringAsync.mockResolvedValue(await lockedPdfBase64());
    await extractPdfPages('file:///a.pdf', [0]);
    expect(await writtenPageDrawsText()).toBe(true);
    await splitPdfFile('file:///a.pdf', 1, 1);
    expect(await writtenPageDrawsText()).toBe(true);
  });

  it('refuses a PDF that needs a password to open', async () => {
    mockReadAsStringAsync.mockResolvedValue(await lockedPdfBase64('user'));
    await expect(mergePdfFiles(['file:///a.pdf', 'file:///b.pdf'])).rejects.toThrow(/password/i);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `cd mobile-app && npx jest --watchman=false src/lib/pdfOps.test.ts`
Expected: FAIL, `writtenPageDrawsText()` is `false`.

- [ ] **Step 3: Implement**

Add to `mobile-app/src/lib/pdfOps.ts` and use it for all three loads:

```ts
/**
 * Loads a base64 source PDF for copying. The empty password opens files that are only locked
 * against changes; without it their pages are copied still encrypted and come out blank.
 * Throws when the file needs a password to open.
 */
async function loadSourcePdf(base64: string): Promise<PDFDocument> {
  return PDFDocument.load(base64, { password: '' });
}
```

The tools' existing error text already says the file may be locked, so no copy changes.

- [ ] **Step 4: Run the tests**

Run: `cd mobile-app && npx jest --watchman=false src/lib/pdfOps.test.ts && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Changelog and commit**

Add an `[Unreleased] — Fixes from the December review` section with a `### Fixed` bullet matching Task 1's to `mobile-app/CHANGELOG.md`.

```bash
git add mobile-app/src/lib/pdfOps.ts mobile-app/src/lib/pdfOps.test.ts mobile-app/CHANGELOG.md
git commit -m "fix(mobile): keep pages of owner-locked PDFs in Merge and Split"
```

### Task 3: The privacy policy states the storage access the app asks for

**Files:**
- Modify: `web-app/privacy/index.html:84,190-217`, `web-app/hi/privacy/index.html` ("अनुमतियाँ और डेटा हटाना")
- Modify: `mobile-app/docs/PRIVACY_POLICY.md:3,40-47`
- Modify: `mobile-app/app.config.ts:44-45`
- Modify: `mobile-app/docs/PLAY_STORE.md` (App content declarations)

This uses decision 1's default. If the owner picks the alternative, stop: that removes the Files tab's device scan and needs its own plan.

- [ ] **Step 1: Correct the web policy**

Replace the Vibrate row (the permission is blocked in `app.config.ts`) and the closing paragraph with:

```html
              <tr>
                <td>All files access (Android 11 and later) or storage access (older Android)</td>
                <td>
                  Optional. Lets the Files tab list the PDFs on your phone. The
                  app asks only when you tap Allow access, and the list stays on
                  your phone.
                </td>
              </tr>
```

```html
        <p>
          You can refuse storage access and still open PDFs one at a time with
          Android's system document picker. You can turn the access off at any
          time in Android settings.
        </p>
```

Set "Last updated" to the date of the change.

In the Hindi page, add this paragraph right after the "अनुमतियाँ और डेटा हटाना" heading and update both dates on the page ("अंतिम अपडेट" at the top, "अपडेट की गई है" at the end):

```html
        <p>
          आप चाहें तो ऐप को सभी फाइलों की अनुमति (पुराने Android में स्टोरेज की
          अनुमति) दे सकते हैं, ताकि "फ़ाइलें" टैब आपके फोन की PDF दिखा सके। ऐप यह
          अनुमति तभी माँगता है जब आप "अनुमति दें" दबाते हैं, और यह सूची
          आपके फोन में ही रहती है। अनुमति दिए बिना भी आप एक-एक करके PDF खोल सकते
          हैं, और इसे Android सेटिंग में कभी भी बंद कर सकते हैं।
        </p>
```

- [ ] **Step 2: Make the same change in `mobile-app/docs/PRIVACY_POLICY.md`**

```markdown
| Permission | Why |
| --- | --- |
| **Internet** | Optional AI OCR/Translate and user-requested downloads |
| **All files access** (Android 11+) or **storage access** (older Android) | Optional. Lets the Files tab list the PDFs on your phone. Asked for only when you tap Allow access; the list stays on your phone |

You can refuse storage access and still open PDFs one at a time with Android's system document picker. You can turn the access off at any time in Android settings.
```

- [ ] **Step 3: Correct the comment in `app.config.ts:44-45`**

```ts
    // MANAGE_EXTERNAL_STORAGE backs the Files tab's list of the phone's PDFs and is asked for only
    // on "Allow access". It needs Google Play's all-files-access declaration (docs/PLAY_STORE.md).
    // Opening one PDF uses the system picker and needs no permission.
```

- [ ] **Step 4: Add the Play step to `PLAY_STORE.md`**

```markdown
- [ ] **All files access** — complete the permission declaration for `MANAGE_EXTERNAL_STORAGE`. Core feature: the Files tab lists, searches and opens the PDFs on the phone. If Google refuses it, remove the permission and the device scan before release.
```

- [ ] **Step 5: Check that no page still denies it, then commit**

Run: `grep -rniE "broad storage|not.{0,12}request.{0,20}storage" web-app/privacy web-app/data-safety web-app/hi web-app/llms*.txt web-app/editor/src mobile-app/docs mobile-app/src; node web-app/scripts/check-content.mjs`
Expected: grep prints nothing; content checks pass.

```bash
git add web-app/privacy/index.html web-app/hi/privacy/index.html mobile-app/docs/PRIVACY_POLICY.md mobile-app/docs/PLAY_STORE.md mobile-app/app.config.ts
git commit -m "docs: state the Android app's storage access in the privacy policy"
```

**Owner step:** submit the declaration in Play Console.

---

## Phase B: AI cost caps

### Task 4: The API refuses oversized translation requests

**Files:**
- Modify: `packages/translation-contract/src/index.ts` (`AI_LIMITS`, `optionalString`, `requiredString`, `parseTranslationRequest`)
- Modify: `services/ai-api/src/index.ts` (translate route)
- Test: `services/ai-api/test/index.test.ts`

**Interfaces:**
- Produces: `AI_LIMITS.maxContextCharacters = 1_000`, `AI_LIMITS.maxIdCharacters = 200`, `AI_LIMITS.maxTranslationRequestBytes = 1_000_000`.

The website sends at most 400 code points of context a side (800 UTF-16 units), so 1,000 never affects it.

- [ ] **Step 1: Write the failing test**

```ts
it("refuses oversized context and ids", () => {
  const base = {
    version: AI_API_VERSION,
    requestId: "request-1",
    jobId: "job-1",
    direction: "hi-en",
  };
  const line = { id: "1", page: 0, text: "नमस्ते" };
  const tooLong = "x".repeat(1_001);
  for (const field of ["contextBefore", "contextAfter", "block"]) {
    expect(() =>
      parseTranslationRequest({ ...base, lines: [{ ...line, [field]: tooLong }] }),
    ).toThrow(field);
  }
  expect(() =>
    parseTranslationRequest({ ...base, jobId: "j".repeat(201), lines: [line] }),
  ).toThrow("jobId");
  expect(
    parseTranslationRequest({ ...base, lines: [{ ...line, contextBefore: "x".repeat(1_000) }] }).lines,
  ).toHaveLength(1);
});
```

Import `parseTranslationRequest` from the contract in the test file.

- [ ] **Step 2: Run it and see it fail**

Run: `cd services/ai-api && npx vitest run test/index.test.ts`
Expected: FAIL, nothing thrown.

- [ ] **Step 3: Implement**

Add the three limits to `AI_LIMITS`. Add to the contract:

```ts
function assertLength(value: string, key: string, maxCharacters: number): string {
  if (value.length > maxCharacters)
    throw new Error(`${key} exceeds the ${maxCharacters} character limit`);
  return value;
}
```

In `parseTranslationRequest`, wrap `requestId`, `jobId` and each line `id` with `assertLength(..., AI_LIMITS.maxIdCharacters)`. Replace the three optional spreads with:

```ts
    const context: Partial<Pick<TranslationLine, "block" | "contextBefore" | "contextAfter">> = {};
    for (const key of ["block", "contextBefore", "contextAfter"] as const) {
      const field = optionalString(entry, key);
      if (field !== undefined)
        context[key] = assertLength(field, key, AI_LIMITS.maxContextCharacters);
    }
    return { id, page: entry.page as number, text, ...context };
```

In `services/ai-api/src/index.ts`, before `readJson` in the translate route:

```ts
      if (
        Number(request.headers.get("Content-Length") ?? 0) >
        AI_LIMITS.maxTranslationRequestBytes
      ) {
        throw new ApiError(
          "PAYLOAD_TOO_LARGE",
          "The translation request exceeds the allowed size.",
          413,
        );
      }
```

- [ ] **Step 4: Run the tests of everything that uses the contract**

Run in parallel: `cd services/ai-api && npm test && npm run typecheck`; `cd web-app/editor && npx vitest run ../../packages/pdf-engine/src/translationContext.test.ts && npx tsc --noEmit`; `cd mobile-app && npx jest --watchman=false src/lib/translationContract.test.ts src/lib/aiApiClient.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/translation-contract/src/index.ts services/ai-api/src/index.ts services/ai-api/test/index.test.ts
git commit -m "fix(ai-api): cap context, id and request size for translation"
```

### Task 5: Daily AI usage is capped per user, per network and in total

**Files:**
- Create: `services/ai-api/migrations/0004_daily_usage_caps.sql`
- Create: `services/ai-api/src/usage.ts`
- Create: `services/ai-api/test/usage.test.ts`
- Create: `web-app/docs/decisions/0036-daily-ai-usage-caps.md`
- Modify: `services/ai-api/src/quota.ts`, `src/session.ts` (export `hmac`, `toBase64Url`), `src/index.ts`, `src/env.ts`, `wrangler.jsonc`, `README.md`
- Modify: `web-app/privacy/index.html`, `mobile-app/docs/PRIVACY_POLICY.md`, `mobile-app/docs/DATA_SAFETY.md`

**Interfaces:**
- Produces: `type UsageLimit = { scope: string; maxUnits: number }`; `QuotaStore.charge(limits: UsageLimit[], usageDay: string, units: number): Promise<void>`; `translationUnits(lines: TranslationLine[]): number`; `OCR_UNITS = 10_000`; `usageLimits(request, env, actorId, usageDay): Promise<UsageLimit[]>`.

One unit is one character sent. A user with 50 dense pages, with context and AI OCR, needs about 1.1 million units. Invented client IDs still hit the network cap, and changing networks still hits the total, so the daily bill has a ceiling. The price: five networks at their cap use up the total, and AI then stops for everyone until midnight UTC. That is the safer failure, and the reason the total is one setting. Mobile carriers put many people behind one address, so the network cap is ten users' worth.

- [ ] **Step 1: Write the migration**

```sql
-- Characters sent to AI models per day, per scope: one user, one network, or everyone.
CREATE TABLE IF NOT EXISTS quota_usage (
  scope TEXT NOT NULL,
  usage_day TEXT NOT NULL,
  units INTEGER NOT NULL,
  PRIMARY KEY (scope, usage_day)
);
```

- [ ] **Step 2: Write the failing tests**

```ts
// services/ai-api/test/usage.test.ts
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import type { Env } from "../src/env";
import { D1QuotaStore, MemoryQuotaStore, type QuotaStore } from "../src/quota";
import { networkKey, translationUnits, usageLimits } from "../src/usage";

const MIGRATIONS = new URL("../migrations/", import.meta.url);

/** The parts of D1 that `D1QuotaStore` uses, over a real SQLite database with every migration. */
function sqliteD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort())
    db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  const prepare = (sql: string, values: (string | number)[] = []) => ({
    bind: (...next: (string | number)[]) => prepare(sql, next),
    first: async () => db.prepare(sql).get(...values) ?? null,
    runNow: () => db.prepare(sql).run(...values),
  });
  return {
    prepare,
    // D1 runs a batch as one transaction: one failure undoes all of it.
    batch: async (statements: ReturnType<typeof prepare>[]) => {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.runNow());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

const DAY = "2026-12-28";
const env = {
  SESSION_SIGNING_SECRET: "0123456789abcdef0123456789abcdef",
  AI_DAILY_UNITS_GLOBAL: "5000",
} as Env;
const from = (ip: string) =>
  new Request("https://api.hindipdfeditor.com/v1/translate", {
    headers: { "CF-Connecting-IP": ip },
  });

describe.each<[string, () => QuotaStore]>([
  ["memory", () => new MemoryQuotaStore()],
  ["d1", () => new D1QuotaStore(sqliteD1())],
])("daily usage cap (%s)", (_name, create) => {
  it("allows usage up to the cap and refuses more", async () => {
    const store = create();
    const limits = [{ scope: "actor:a", maxUnits: 100 }];
    await store.charge(limits, DAY, 60);
    await store.charge(limits, DAY, 40);
    await expect(store.charge(limits, DAY, 1)).rejects.toMatchObject({ code: "QUOTA_EXHAUSTED" });
    await expect(store.charge(limits, "2026-12-29", 1)).resolves.toBeUndefined();
  });

  it("refuses a first call over the cap", async () => {
    await expect(
      create().charge([{ scope: "actor:a", maxUnits: 100 }], DAY, 101),
    ).rejects.toMatchObject({ code: "QUOTA_EXHAUSTED" });
  });

  it("reports the shared cap as an outage, not the user's limit", async () => {
    await expect(
      create().charge([{ scope: "global", maxUnits: 1 }], DAY, 2),
    ).rejects.toMatchObject({ code: "FEATURE_DISABLED", retryable: false });
  });
});

describe("usage limits", () => {
  it("gives invented client ids on one network the same network scope", async () => {
    const [, first, all] = await usageLimits(from("203.0.113.7"), env, "actor-1", DAY);
    const [, second] = await usageLimits(from("203.0.113.7"), env, "actor-2", DAY);
    expect(second!.scope).toBe(first!.scope);
    expect(first!.scope).not.toContain("203.0.113.7");
    expect(all).toEqual({ scope: "global", maxUnits: 5000 });
  });

  it("treats an IPv6 /64 as one network", () => {
    expect(networkKey("2401:4900:1c2a:5::1")).toBe(networkKey("2401:4900:1c2a:5:ffff:1:2:3"));
    expect(networkKey("2401:4900:1c2a:5::1")).not.toBe(networkKey("2401:4900:1c2a:6::1"));
  });

  it("counts context as well as text", () => {
    expect(
      translationUnits([{ id: "1", page: 0, text: "abc", contextBefore: "de", contextAfter: "f" }]),
    ).toBe(6);
  });
});

it("a refused request uses none of the daily pages or documents", async () => {
  const store = new D1QuotaStore(sqliteD1());
  const pages = (count: number) => Array.from({ length: count }, (_, index) => index);
  await store.reserve("a", DAY, "job-1", pages(48));
  await expect(store.reserve("a", DAY, "job-2", pages(4))).rejects.toMatchObject({
    code: "QUOTA_EXHAUSTED",
  });
  await expect(store.reserve("a", DAY, "job-1", [0])).resolves.toEqual({ documents: 1, pages: 48 });
});
```

Add to `test/index.test.ts`, so a route that forgets to charge is caught:

```ts
it("refuses AI calls once the shared daily cap is used, before calling a model", async () => {
  const env = { ...environment(), AI_DAILY_UNITS_GLOBAL: "3" };
  const { token } = await createSession("android-installation-123456", "android", SECRET, NOW);
  const fetchImpl = vi.fn<typeof fetch>();
  const authorization = { Authorization: `Bearer ${token}` };
  const base = { version: AI_API_VERSION, requestId: "request-1", jobId: "job-1" };
  for (const [path, body] of [
    ["/v1/translate", { ...base, direction: "hi-en", lines: [{ id: "1", page: 0, text: "नमस्ते" }] }],
    [
      "/v1/ocr",
      { ...base, page: 0, consent: true, imageBase64: "AAAA", mimeType: "image/png", imagePxWidth: 1, imagePxHeight: 1 },
    ],
  ] as const) {
    const response = await handleRequest(request(path, body, authorization), env, undefined, {
      fetchImpl,
      now: () => NOW,
      quotaStore: new MemoryQuotaStore(),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "FEATURE_DISABLED" } });
  }
  expect(fetchImpl).not.toHaveBeenCalled();
});
```

The installed `@types/node` (18, pulled in by another package) does not know `node:sqlite`, so run `npm install --save-dev @types/node@22`. Tests need Node 22.13 or newer.

- [ ] **Step 3: Run them and see them fail**

Run: `cd services/ai-api && npx vitest run test/usage.test.ts`
Expected: FAIL, `../src/usage` not found.

- [ ] **Step 4: Implement `src/usage.ts`**

```ts
import type { TranslationLine } from "@hindipdfeditor/translation-contract";

import type { Env } from "./env";
import type { UsageLimit } from "./quota";
import { hmac, toBase64Url } from "./session";

/** Units (characters) charged for one page image sent to AI OCR. */
export const OCR_UNITS = 10_000;
/** About 50 dense pages with context and AI OCR: the most the page limit allows one user. */
const ACTOR_UNITS_PER_DAY = 1_200_000;
/** Mobile carriers share one address between many people, so this is ten users' worth. */
const NETWORK_UNITS_PER_DAY = 12_000_000;
const DEFAULT_GLOBAL_UNITS_PER_DAY = 60_000_000;

/** Characters a translation request sends to the model, context included. */
export function translationUnits(lines: readonly TranslationLine[]): number {
  return lines.reduce(
    (total, line) =>
      total +
      line.text.length +
      (line.block?.length ?? 0) +
      (line.contextBefore?.length ?? 0) +
      (line.contextAfter?.length ?? 0),
    0,
  );
}

/** The IPv4 address, or the /64 network of an IPv6 address: one subscriber holds a whole /64. */
export function networkKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const left = head.split(":").filter(Boolean);
  const right = (tail ?? "").split(":").filter(Boolean);
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill("0"), ...right]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/u, ""))
    .join(":");
}

/** The caps one call counts against. The network is stored only as a keyed hash that changes daily. */
export async function usageLimits(
  request: Request,
  env: Env,
  actorId: string,
  usageDay: string,
): Promise<UsageLimit[]> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const network = toBase64Url(
    await hmac(`network.${usageDay}.${networkKey(ip)}`, env.SESSION_SIGNING_SECRET),
  );
  return [
    { scope: `actor:${actorId}`, maxUnits: ACTOR_UNITS_PER_DAY },
    { scope: `network:${network}`, maxUnits: NETWORK_UNITS_PER_DAY },
    {
      scope: "global",
      maxUnits: Number(env.AI_DAILY_UNITS_GLOBAL) || DEFAULT_GLOBAL_UNITS_PER_DAY,
    },
  ];
}
```

- [ ] **Step 5: Implement `charge` in `src/quota.ts`**

```ts
export type UsageLimit = { scope: string; maxUnits: number };

function usageError(scope: string): ApiError {
  return scope === "global"
    ? new ApiError("FEATURE_DISABLED", "AI features have reached today's limit. Try again tomorrow.", 503)
    : new ApiError("QUOTA_EXHAUSTED", "The free daily AI limit has been reached.", 429);
}
```

Add to the `QuotaStore` interface:

```ts
  /** Adds `units` to each scope's daily total, refusing the call when one would pass its cap. */
  charge(limits: UsageLimit[], usageDay: string, units: number): Promise<void>;
```

In `D1QuotaStore`:

```ts
  async charge(limits: UsageLimit[], usageDay: string, units: number): Promise<void> {
    for (const { scope, maxUnits } of limits) {
      // One statement, so parallel calls cannot pass the cap together. No row back means refused.
      const row = await this.db
        .prepare(
          "INSERT INTO quota_usage (scope, usage_day, units) SELECT ?1, ?2, ?3 WHERE ?3 <= ?4 " +
            "ON CONFLICT (scope, usage_day) DO UPDATE SET units = units + excluded.units " +
            "WHERE units + excluded.units <= ?4 RETURNING units",
        )
        .bind(scope, usageDay, units, maxUnits)
        .first();
      if (!row) throw usageError(scope);
    }
  }
```

In `MemoryQuotaStore`:

```ts
  private readonly usage = new Map<string, number>();

  async charge(limits: UsageLimit[], usageDay: string, units: number): Promise<void> {
    for (const { scope, maxUnits } of limits) {
      const key = `${usageDay}:${scope}`;
      const total = (this.usage.get(key) ?? 0) + units;
      if (total > maxUnits) throw usageError(scope);
      this.usage.set(key, total);
    }
  }
```

Make `D1QuotaStore.reserve` all-or-nothing. D1 runs a batch as one transaction, and the triggers from migrations 0002 and 0003 already refuse anything over the limit, so the manual clean-up after the counts goes away:

```ts
    await this.db
      .batch([
        this.db
          .prepare("INSERT OR IGNORE INTO quota_jobs (actor_id, usage_day, job_id) VALUES (?, ?, ?)")
          .bind(actorId, usageDay, jobId),
        ...[...new Set(pages)].map((page) =>
          this.db
            .prepare(
              "INSERT OR IGNORE INTO quota_pages (actor_id, usage_day, job_id, page_number) VALUES (?, ?, ?, ?)",
            )
            .bind(actorId, usageDay, jobId, page),
        ),
      ])
      .catch(asQuotaError);
```

Keep the two `SELECT COUNT(*)` queries and return `{ documents, pages }` from them. Delete the `newPages`/`newJob` tracking, the clean-up `if` block, and the now unused `changes` helper.

Add to the batch in `deleteExpiredQuotaRows`:

```ts
    db.prepare("DELETE FROM quota_usage WHERE usage_day < date('now', '-8 days')"),
```

- [ ] **Step 6: Charge both routes in `src/index.ts`**

After each `quotaStore.reserve(...)`:

```ts
      await quotaStore.charge(
        await usageLimits(request, env, session.actorId, usageDay(now)),
        usageDay(now),
        translationUnits(translationRequest.lines), // OCR_UNITS in the OCR route
      );
```

Add `AI_DAILY_UNITS_GLOBAL?: string;` to `Env` and `"AI_DAILY_UNITS_GLOBAL": "60000000",` to `vars` in `wrangler.jsonc`. Export `hmac` and `toBase64Url` from `session.ts`.

- [ ] **Step 7: Run everything**

Run: `cd services/ai-api && npm run check`
Expected: tests, types and the dry-run deploy pass.

- [ ] **Step 8: Record the decision and the data kept**

`web-app/docs/decisions/0036-daily-ai-usage-caps.md`: decision (three caps in characters), why (Android sessions need no proof of a real app; one page could be sent without end), rejected for now (Play Integrity: needs a native build and Play Console setup; a tight per-address cap: carriers share addresses).

Add to `web-app/privacy/index.html`, `PRIVACY_POLICY.md` and `DATA_SAFETY.md` (and the same in Hindi to `web-app/hi/privacy/index.html`): "To stop misuse, the AI service counts characters per day against an anonymous app ID and a scrambled form of your network address that changes daily. These counts are deleted after about 8 days."

- [ ] **Step 9: Commit, then release in this order**

```bash
git add services/ai-api web-app/hi/privacy/index.html web-app/docs/decisions/0036-daily-ai-usage-caps.md web-app/privacy/index.html mobile-app/docs/PRIVACY_POLICY.md mobile-app/docs/DATA_SAFETY.md
git commit -m "feat(ai-api): cap daily AI usage per user, network and in total"
```

**Owner step, before the deploy:** the project token has no D1 permission, so apply the migration in the Cloudflare dashboard. Open D1, `hindipdfeditor-ai`, Console, and run the `CREATE TABLE` statement from `0004_daily_usage_caps.sql`. (Or add Account, D1, Edit to the token and use `d1 migrations apply`.)

Then, from `services/ai-api` with the project wrapper (the global wrangler is the wrong account):

```bash
node ../../web-app/scripts/wrangler-project.mjs deploy -c "$PWD/wrangler.jsonc"
curl -s https://api.hindipdfeditor.com/v1/capabilities
```

The migration must come first; without the table every AI call fails. Then translate one page on the live site and one in the app.

### Task 6: The AI fallback answers before the apps give up

**Files:**
- Modify: `services/ai-api/src/gemini.ts` (`translateWithGemini`)
- Test: `services/ai-api/test/gemini.test.ts`

The budget: Workers AI 12 s, then two Gemini models. At 15 s each that is 42 s; at 9 s it is 30 s, inside the apps' 35 s.

**Interfaces:**
- Produces: `geminiTimeoutMs(lineCount: number): number`, exported from `gemini.ts`.

- [ ] **Step 1: Write the failing test**

```ts
it("keeps the slowest fallback inside the apps' 35 s timeout", () => {
  const workersAi = 12_000;
  expect(workersAi + 2 * geminiTimeoutMs(5)).toBeLessThanOrEqual(31_000);
  // Without Workers AI the whole request goes to Gemini, which gets longer for its 40 lines.
  expect(2 * geminiTimeoutMs(40)).toBeLessThanOrEqual(31_000);
  expect(geminiTimeoutMs(40)).toBeGreaterThan(geminiTimeoutMs(5));
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `cd services/ai-api && npx vitest run test/gemini.test.ts`
Expected: FAIL, `geminiTimeoutMs` is not exported.

- [ ] **Step 3: Implement**

```ts
/**
 * Time allowed per Gemini try, in ms, for `lineCount` lines. A chunk of up to 5 lines may follow a
 * 12 s Workers AI timeout and be tried on two models, which must fit the apps' 35 s timeout.
 */
export function geminiTimeoutMs(lineCount: number): number {
  return lineCount <= 5 ? 9_000 : 15_000;
}
```

Pass `timeoutMs: geminiTimeoutMs(request.lines.length)` in `translateWithGemini` and update its "15 s per try" comment.

- [ ] **Step 4: Run and commit**

Run: `cd services/ai-api && npm run check`
Expected: PASS.

```bash
git add services/ai-api/src/gemini.ts services/ai-api/test/gemini.test.ts
git commit -m "fix(ai-api): fit the Gemini fallback inside the apps' timeout"
```

---

## Phase C: mobile editor safety

### Task 7: Mobile detects every legacy font the website does

**Files:**
- Modify: `mobile-app/src/lib/legacyFontDetector.ts:15-37,64-82,99-114`
- Test: `mobile-app/src/lib/legacyFontDetector.test.ts`

**Interfaces:**
- Consumes: `UNKNOWN_ENCODING_FONT_NAME` from `./legacyEditingPolicy`.
- Produces: `getPageFontNames(page, doc): { names: string[]; unnamed: boolean }`. It has no other callers.

A page with a nameless font is blocked on its own; other pages stay editable. The repo's fixtures and `pdfs-for-testing` were scanned: every font without a `BaseFont` has a descriptor name, so none becomes blocked.

- [ ] **Step 1: Write the failing tests**

Add to `legacyExamples`: `'Kruti Dev 010'`, `'ABCDEF+Kruti-Dev-010'`, `'Kruti_Dev_010'`, `'Walkman Chanakya 905'`, `'SHREE-DEV7-0714E'`, `'Shree Lipi'`. Then:

```ts
it('blocks only the page whose font has no readable name', async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText('one', { x: 50, y: 50, font });
  doc.addPage();
  const reloaded = await PDFDocument.load(await doc.save());
  const fonts = reloaded.getPages()[0].node.Resources()!.lookupMaybe(PDFName.of('Font'), PDFDict)!;
  reloaded.context.lookup(fonts.entries()[0][1], PDFDict).delete(PDFName.of('BaseFont'));

  const warnings = await detectLegacyFonts(await reloaded.save());
  expect(warnings).toEqual([{ page: 0, fontName: UNKNOWN_ENCODING_FONT_NAME }]);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd mobile-app && npx jest --watchman=false src/lib/legacyFontDetector.test.ts`
Expected: FAIL on the six names and the unnamed font.

- [ ] **Step 3: Implement**

```ts
const LEGACY_FONT_NAME_PREFIXES = [
  'KrutiDev',
  'Shivaji',
  'Chanakya',
  'DevLys',
  'Walkman-Chanakya',
  'Agra',
  'Amar',
  'ShreeDev',
  'ShreeLipi',
];

/** PDF font subsetting prepends a 6-uppercase-letter tag + `+`, e.g. `ABCDEF+KrutiDev010`. */
const SUBSET_TAG_PATTERN = /^[A-Z]{6}\+/;

/** A font name compared without case, spaces, hyphens or underscores ("Kruti Dev 010"). */
const compactName = (name: string) =>
  name
    .replace(SUBSET_TAG_PATTERN, '')
    .replace(/[\s_-]+/g, '')
    .toLowerCase();

export function isLegacyDevanagariFontName(fontName: string): boolean {
  const name = compactName(fontName);
  return LEGACY_FONT_NAME_PREFIXES.some((prefix) => name.startsWith(compactName(prefix)));
}
```

`getPageFontNames` returns `{ names: [...names], unnamed }`, setting `unnamed = true` when `readFontName` gives nothing, and `{ names: [], unnamed: false }` when there is no font dictionary. In `detectLegacyFonts`:

```ts
    const { names, unnamed } = getPageFontNames(page, doc);
    if (unnamed) warnings.push({ page: pageIndex, fontName: UNKNOWN_ENCODING_FONT_NAME });
    for (const fontName of names) {
```

- [ ] **Step 4: Run the tests**

Run: `cd mobile-app && npx jest --watchman=false src/lib/legacyFontDetector.test.ts src/lib/legacyEditingPolicy.test.ts && npm run typecheck && npm run lint`
Expected: PASS, including "finds no legacy fonts in the real Unicode fixture".

- [ ] **Step 5: Check on a real screen**

AGENTS.md requires more than reading for this module. On an emulator or phone, open `mobile-app/fixtures/legacy-krutidev-fixture.pdf` (warning appears) and `devanagari-fixture.pdf` (no warning), and keep both screenshots for the pull request. If neither is available, write "not verified on a device" in the changelog entry.

- [ ] **Step 6: Changelog and commit**

```bash
git add mobile-app/src/lib/legacyFontDetector.ts mobile-app/src/lib/legacyFontDetector.test.ts mobile-app/CHANGELOG.md
git commit -m "fix(mobile): detect spaced, hyphenated and unnamed legacy fonts"
```

### Task 8: Detected text and font permission stay with their page

**Files:**
- Modify: `mobile-app/src/state/editStore.ts` (`undo`, `redo`, `revertToCheckpoint`)
- Modify: `mobile-app/src/tools/EditPdfTool.tsx:243-263,273-277,961-969`
- Test: `mobile-app/src/state/editStore.test.ts`

A page's `backgroundImageUri` is unique and never changes, so it identifies the page when indexes shift. While planning, the same index problem showed up in the old-font confirmation: inserting a blank page moves the "allowed" mark to a different page. This task fixes that too.

- [ ] **Step 1: Write the failing test**

```ts
it('undo and redo keep OCR lines found since, on the right page, after a page is inserted', () => {
  const store = makeStore();
  store.getState().loadDocument(makeDocument());
  const line = { id: 'l', text: 'नया', xPt: 0, yPt: 0, wPt: 5, hPt: 5 };
  store.getState().checkpoint();
  store.getState().insertPage(1, {
    widthPt: 595,
    heightPt: 842,
    backgroundImageUri: 'file:///fake/blank.jpg',
    imagePxWidth: 1190,
    imagePxHeight: 1684,
    edits: [],
    ocrLines: [],
    isBlank: true,
  });
  store.getState().setOcrLines(2, [line]);

  store.getState().undo();
  expect(store.getState().document!.pages.map((p) => p.ocrLines.length)).toEqual([0, 1]);
  store.getState().redo();
  expect(store.getState().document!.pages.map((p) => p.ocrLines.length)).toEqual([0, 0, 1]);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `cd mobile-app && npx jest --watchman=false src/state/editStore.test.ts`
Expected: FAIL, `[0, 0]` after undo.

- [ ] **Step 3: Implement in the store**

```ts
/**
 * `target` with the OCR lines `current` has found for pages that had none. OCR results are not
 * edits, so undo and redo keep them; lines already in the snapshot win. Pages are matched by their
 * render file, since inserting a page shifts indexes.
 */
function keepOcrLines(target: DocumentState, current: DocumentState): DocumentState {
  const found = new Map(current.pages.map((page) => [page.backgroundImageUri, page.ocrLines]));
  const pages = target.pages.map((page) => {
    const ocrLines = found.get(page.backgroundImageUri);
    return page.ocrLines.length > 0 || !ocrLines?.length ? page : { ...page, ocrLines };
  });
  return pages.some((page, index) => page !== target.pages[index]) ? { ...target, pages } : target;
}
```

In `undo`: `document: keepOcrLines(history[history.length - 1], document)`. In `redo`: `document: keepOcrLines(future[future.length - 1], document)`. In `revertToCheckpoint`, replace the `samePages` block with `set({ document: keepOcrLines(history[history.length - 1], document), history: history.slice(0, -1) })`.

- [ ] **Step 4: Match pages by render file in the editor**

In `mobile-app/src/tools/EditPdfTool.tsx`. OCR results go to the page they came from, and the old-font choices are kept per page, not per index:

```diff
@@
   );
 
-  const [legacyBypassPages, setLegacyBypassPages] = useState<Set<number>>(new Set());
+  const pageKey = page?.backgroundImageUri ?? '';
+  const [legacyBypassPages, setLegacyBypassPages] = useState<Set<string>>(new Set());
   const policy = useMemo(
-    () => legacyEditingPolicy(currentPageLegacyFontNames, legacyBypassPages.has(currentPageIndex)),
-    [currentPageLegacyFontNames, legacyBypassPages, currentPageIndex],
+    () => legacyEditingPolicy(currentPageLegacyFontNames, legacyBypassPages.has(pageKey)),
+    [currentPageLegacyFontNames, legacyBypassPages, pageKey],
   );
   const editingBlocked = policy.editingBlocked;
-  const [legacySheetDismissedPages, setLegacySheetDismissedPages] = useState<Set<number>>(
+  const [legacySheetDismissedPages, setLegacySheetDismissedPages] = useState<Set<string>>(
     new Set(),
   );
@@
     (currentPageLegacyFontNames.length > 0 &&
       editingBlocked &&
-      !legacySheetDismissedPages.has(currentPageIndex));
+      !legacySheetDismissedPages.has(pageKey));
   const replacementModeOn = policy.knownLegacyFontNames.length > 0 && !editingBlocked;
   const reopenLegacySheet = () =>
     setLegacySheetDismissedPages((prev) => {
       const next = new Set(prev);
-      next.delete(currentPageIndex);
+      next.delete(pageKey);
       return next;
     });
@@
     await detectTextLines(pageState)
       .then((lines) => {
-        if (useEditStore.getState().document?.sourceUri !== doc.sourceUri) return;
-        setOcrLines(pageIndex, lines);
+        const live = useEditStore.getState().document;
+        if (live?.sourceUri !== doc.sourceUri) return;
+        // A blank page inserted meanwhile shifts indexes; the render file still names the page.
+        const index = live.pages.findIndex(
+          (p) => p.backgroundImageUri === pageState.backgroundImageUri,
+        );
+        if (index < 0) return;
+        setOcrLines(index, lines);
         setOcrStatusByPage((s) => ({ ...s, [pageIndex]: 'done' }));
       })
@@
         onClose={() => {
           setLegacySheetReopened(false);
-          setLegacySheetDismissedPages((prev) => new Set(prev).add(currentPageIndex));
+          setLegacySheetDismissedPages((prev) => new Set(prev).add(pageKey));
         }}
         fontNames={policy.knownLegacyFontNames}
@@
             ? () => {
                 setLegacySheetReopened(false);
-                setLegacyBypassPages((prev) => new Set(prev).add(currentPageIndex));
+                setLegacyBypassPages((prev) => new Set(prev).add(pageKey));
                 snackbar.show(
                   tx(
```

- [ ] **Step 5: Run and commit**

Run: `cd mobile-app && npx jest --watchman=false src/state src/screens/editor && npm run typecheck && npm run lint`
Expected: PASS, including the existing `revertToCheckpoint` and `redo` tests.

```bash
git add mobile-app/src/state/editStore.ts mobile-app/src/state/editStore.test.ts mobile-app/src/tools/EditPdfTool.tsx mobile-app/CHANGELOG.md
git commit -m "fix(mobile): keep detected text and old-font choices with their page"
```

### Task 9: A fast double tap makes one replacement

**Files:**
- Create: `mobile-app/src/lib/singleFlight.ts`, `mobile-app/src/lib/singleFlight.test.ts`
- Modify: `mobile-app/src/tools/EditPdfTool.tsx:410,501,621` (tap, drawn box, blank page)

**Interfaces:**
- Produces: `createSingleFlight(): (task: () => Promise<void>) => Promise<void>`.

- [ ] **Step 1: Write the failing test**

```ts
import { createSingleFlight } from './singleFlight';

test('ignores a call made while one is running, and accepts one after', async () => {
  const run = createSingleFlight();
  let finish = () => {};
  const task = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  const first = run(task);
  await run(task);
  expect(task).toHaveBeenCalledTimes(1);
  finish();
  await first;
  const second = run(task);
  finish();
  await second;
  expect(task).toHaveBeenCalledTimes(2);
});

test('accepts calls again after a failure', async () => {
  const run = createSingleFlight();
  await expect(run(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
  const next = jest.fn(async () => undefined);
  await run(next);
  expect(next).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `cd mobile-app && npx jest --watchman=false src/lib/singleFlight.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
/** Runs one async task at a time; a call made while one is running is ignored. */
export function createSingleFlight(): (task: () => Promise<void>) => Promise<void> {
  let running = false;
  return async (task) => {
    if (running) return;
    running = true;
    try {
      await task();
    } finally {
      running = false;
    }
  };
}
```

In `EditPdfTool.tsx`, run taps, drawn boxes and blank-page inserts one at a time. The undo checkpoint moves to after the waits, so an Undo pressed meanwhile cannot leave a half-finished step, and nothing is added if the page closed or moved:

```diff
@@
 import { findOcrTargetAt, findTextEditAt } from '../lib/ocrHitTest';
 import { getPageCount, renderPage, sampleAverageColor, sampleTextColor } from '../lib/pdfToImages';
+import { createSingleFlight } from '../lib/singleFlight';
 import {
   fontSizeForOcrLine,
@@
   };
 
-  const handleTap = async (xPt: number, yPt: number) => {
+  /** True when the page this handler started on closed or moved while it waited. */
+  const pageChanged = () =>
+    useEditStore.getState().document?.pages[currentPageIndex]?.backgroundImageUri !== pageKey;
+
+  const placeAtTap = async (xPt: number, yPt: number) => {
     if (!page) return;
     if (editingBlocked) {
@@
       const ocrLine = findOcrTargetAt(page.ocrLines, xPt, yPt);
       if (ocrLine) {
-        checkpoint();
         const geom = textBoxGeometry(page.widthPt, ocrLine.xPt, ocrLine.wPt);
         const mask = ocrMaskRect(page.widthPt, page.heightPt, ocrLine);
@@
         ).catch(() => '#15172c');
 
+        if (pageChanged()) return;
+        checkpoint();
         const maskEdit = addMaskEdit(currentPageIndex, { ...mask, color: sampledColor });
 
@@
   };
 
-  const handleMaskDrawn = async (drawn: DrawnMaskRect) => {
+  const placeDrawnMask = async (drawn: DrawnMaskRect) => {
     if (!page) return;
     if (editingBlocked) {
@@
       return;
     }
-    checkpoint();
 
     const { x: xPx, y: yPx } = ptToImagePx(drawn.xPt, drawn.yPt, page.imagePxWidth, page.widthPt);
@@
     ).catch(() => '#ffffff');
 
+    if (pageChanged()) return;
+    checkpoint();
     const maskEdit = addMaskEdit(currentPageIndex, {
       xPt: drawn.xPt,
@@
   };
 
-  const handleInsertBlank = async () => {
+  const insertBlankPage = async () => {
     if (!document) return;
-    setFirstEditMade(true);
-    checkpoint();
     const widthPt = page?.widthPt ?? 595;
     const heightPt = page?.heightPt ?? 842;
     const blank = await createBlankPage(widthPt, heightPt, RASTER_SCALE);
+    if (pageChanged()) return;
+    setFirstEditMade(true);
+    checkpoint();
     insertPage(currentPageIndex + 1, {
       widthPt: blank.widthPt,
@@
   };
 
+  const [runPlacement] = useState(createSingleFlight);
+  const handleTap = (xPt: number, yPt: number) => void runPlacement(() => placeAtTap(xPt, yPt));
+  const handleMaskDrawn = (drawn: DrawnMaskRect) => void runPlacement(() => placeDrawnMask(drawn));
+  const handleInsertBlank = () => void runPlacement(insertBlankPage);
+
   /** Removes a line's text box and the cover it was paired with. */
   const removeLine = (edit: TextEdit) => {
@@
           onPress={() => {
             setMenuVisible(false);
-            void handleInsertBlank();
+            handleInsertBlank();
           }}
         />
```

- [ ] **Step 4: Run and commit**

Run: `cd mobile-app && npx jest --watchman=false src/lib/singleFlight.test.ts && npm run typecheck && npm run lint`
Expected: PASS. On a device, double-tap a detected line quickly: one box, and one Undo restores the page.

```bash
git add mobile-app/src/lib/singleFlight.ts mobile-app/src/lib/singleFlight.test.ts mobile-app/src/tools/EditPdfTool.tsx mobile-app/CHANGELOG.md
git commit -m "fix(mobile): ignore taps while a replacement is being placed"
```

### Task 10: Starred files stay starred

**Files:**
- Modify: `mobile-app/src/state/recentFilesStore.ts:73-90`
- Test: `mobile-app/src/state/recentFilesStore.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
test('stars survive reopening the file and many newer files', async () => {
  mockWriteAsStringAsync.mockResolvedValue(undefined);
  const file = (name: string, starred: boolean) => ({
    name,
    uri: `file:///storage/${name}`,
    sizeBytes: 1,
    pageCount: 1,
    category: 'all' as const,
    starred,
  });
  const { addFile } = useRecentFilesStore.getState();
  await addFile(file('kept.pdf', true));
  await addFile(file('kept.pdf', false)); // the editor adds the file again on open
  for (let i = 0; i < 35; i++) await addFile(file(`n${i}.pdf`, false));

  const { files } = useRecentFilesStore.getState();
  expect(files.find((f) => f.name === 'kept.pdf')?.starred).toBe(true);
  expect(files.filter((f) => !f.starred)).toHaveLength(30);
});

test('a different file with the same name does not replace a starred one', async () => {
  mockWriteAsStringAsync.mockResolvedValue(undefined);
  const bill = (folder: string, starred: boolean) => ({
    name: 'bill.pdf',
    uri: `file:///storage/${folder}/bill.pdf`,
    sizeBytes: 1,
    pageCount: 1,
    category: 'all' as const,
    starred,
  });
  const { addFile } = useRecentFilesStore.getState();
  await addFile(bill('home', true));
  await addFile(bill('office', false));

  const bills = useRecentFilesStore.getState().files.filter((f) => f.name === 'bill.pdf');
  expect(bills.map((f) => [f.uri, f.starred])).toEqual([
    ['file:///storage/office/bill.pdf', false],
    ['file:///storage/home/bill.pdf', true],
  ]);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `cd mobile-app && npx jest --watchman=false src/state/recentFilesStore.test.ts`
Expected: 2 FAIL, `kept.pdf` and the starred `bill.pdf` are missing.

- [ ] **Step 3: Implement**

```ts
/** Most unstarred files kept in the list; starred ones are kept until unstarred. */
const MAX_RECENT_FILES = 30;
```

```ts
    const current = get().files;
    const file: RecentFile = {
      ...newFile,
      // Opening a file adds it again without a star; only toggleStar may remove one.
      starred: newFile.starred || current.some((f) => f.uri === newFile.uri && f.starred),
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: today,
      openedAt: Date.now(),
    };
    // A picked file gets a new cache URI each time, so an older entry with its name is replaced,
    // unless it is starred: that one may be a different file.
    const others = current.filter(
      (f) => f.uri !== newFile.uri && (f.starred || f.name !== newFile.name),
    );
    let unstarred = 0;
    const updated = [file, ...others].filter((f) => f.starred || ++unstarred <= MAX_RECENT_FILES);
```

- [ ] **Step 4: Run and commit**

Run: `cd mobile-app && npx jest --watchman=false src/state/recentFilesStore.test.ts && npm run typecheck && npm run lint`
Expected: PASS.

```bash
git add mobile-app/src/state/recentFilesStore.ts mobile-app/src/state/recentFilesStore.test.ts mobile-app/CHANGELOG.md
git commit -m "fix(mobile): keep stars when files are reopened or the list is full"
```

### Task 11: Mobile Translate refuses files that are too long, and tools clear their page images

**Files:**
- Modify: `mobile-app/src/lib/translateFailure.ts`
- Modify: `mobile-app/src/tools/TranslatePdfTool.tsx` (`failureMessage`, `runTranslation`)
- Modify: `mobile-app/src/lib/pdfOps.ts:163-177` (`compressPdfFile`)
- Test: `mobile-app/src/lib/translateFailure.test.ts`, `mobile-app/src/lib/pdfOps.test.ts`

Uses the website's limit, `AI_LIMITS.maxDocumentPages` (40). A smaller file can still stop partway when the day's 50 pages are already partly used; the existing daily-limit message covers that.

- [ ] **Step 1: Write the failing test**

```ts
it('refuses documents over the page limit', () => {
  expect(() => assertTranslatablePageCount(AI_LIMITS.maxDocumentPages)).not.toThrow();
  let error: unknown;
  try {
    assertTranslatablePageCount(AI_LIMITS.maxDocumentPages + 1);
  } catch (e) {
    error = e;
  }
  expect(classifyTranslateFailure(error)).toBe('too-long');
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `cd mobile-app && npx jest --watchman=false src/lib/translateFailure.test.ts`
Expected: FAIL, `assertTranslatablePageCount` is not exported.

- [ ] **Step 3: Implement**

In `translateFailure.ts`, import `AI_LIMITS` from the contract (the test imports it too), add `'too-long'` to `TranslateFailure`, and:

```ts
/** Thrown when a document has more pages than one translation allows. */
export class DocumentTooLongError extends Error {
  constructor() {
    super('The document has too many pages to translate.');
    this.name = 'DocumentTooLongError';
  }
}

/** Throws when `pageCount` (pages) is over the limit for one translated document. */
export function assertTranslatablePageCount(pageCount: number): void {
  if (pageCount > AI_LIMITS.maxDocumentPages) throw new DocumentTooLongError();
}
```

Add `if (error instanceof DocumentTooLongError) return 'too-long';` to `classifyTranslateFailure`. In the tool, change the contract import to `import { AI_LIMITS, type TranslationDirection }`, call `assertTranslatablePageCount(total);` as the first line of the `try` in `runTranslation`, leave out Try again for `'too-long'`, and add the message:

```ts
    case 'too-long':
      return tx(
        `Translate works on PDFs of up to ${AI_LIMITS.maxDocumentPages} pages. Use the Split tool to take out the pages you need.`,
        `अनुवाद ${AI_LIMITS.maxDocumentPages} पृष्ठों तक की PDF पर काम करता है। "अलग करें" टूल से ज़रूरी पृष्ठ निकालें।`,
      );
```

- [ ] **Step 4: Write the failing test for leftover page images**

In `pdfOps.test.ts`, add `const mockDeleteAsync = jest.fn().mockResolvedValue(undefined);` and `deleteAsync: (...args: unknown[]) => mockDeleteAsync(...args),` to the file-system mock, then add to the first `compressPdfFile` test:

```ts
      expect(mockDeleteAsync).toHaveBeenCalledWith('file:///cache/rendered-page.jpg', {
        idempotent: true,
      });
```

Run: `cd mobile-app && npx jest --watchman=false src/lib/pdfOps.test.ts`
Expected: FAIL, `deleteAsync` was not called.

- [ ] **Step 5: Delete the images once used**

In `compressPdfFile`, replace the `jpegBase64` line:

```ts
    const jpegBase64 = await readBase64(image.uri).finally(() =>
      FileSystem.deleteAsync(image.uri, { idempotent: true }).catch(() => undefined),
    );
```

In `runTranslation`, keep only the image the recent list shows:

```diff
@@
     const total = selectedDoc.pageCount;
     setProgress({ step: 'reading', page: 1, total });
+    const pages: PageState[] = [];
+    let thumbnailUri: string | undefined;
     try {
+      assertTranslatablePageCount(total);
       // 1. Rasterize pages
-      const pages: PageState[] = [];
       for (let i = 0; i < total; i++) {
         throwIfCancelled();
@@
         return;
       }
+      thumbnailUri = pages[0]?.backgroundImageUri;
       await addRecentFile({
         name: output.name,
         hindiName: `${base}_अनुवादित.pdf`,
         uri: output.uri,
-        thumbnailUri: pages[0]?.backgroundImageUri,
+        thumbnailUri,
         sizeBytes: output.sizeBytes,
         pageCount: output.pageCount,
@@
         body: failureMessage(failure, direction, tx),
         onRetry:
-          failure === 'quota' || failure === 'no-text' ? undefined : () => void runTranslation(),
+          failure === 'quota' || failure === 'no-text' || failure === 'too-long'
+            ? undefined
+            : () => void runTranslation(),
       });
     } finally {
+      for (const { backgroundImageUri } of pages) {
+        if (backgroundImageUri !== thumbnailUri) {
+          FileSystem.deleteAsync(backgroundImageUri, { idempotent: true }).catch(() => undefined);
+        }
+      }
       if (runIdRef.current === runId) setProgress(null);
     }
```

- [ ] **Step 6: Run and commit**

Run: `cd mobile-app && npx jest --watchman=false src/lib/translateFailure.test.ts src/lib/pdfOps.test.ts && npm run typecheck && npm run lint`
Expected: PASS.

```bash
git add mobile-app/src/lib/translateFailure.ts mobile-app/src/lib/translateFailure.test.ts mobile-app/src/lib/pdfOps.ts mobile-app/src/lib/pdfOps.test.ts mobile-app/src/tools/TranslatePdfTool.tsx mobile-app/CHANGELOG.md
git commit -m "fix(mobile): refuse long translations early and clear page images"
```

---

## Phase D: web usability

Invoke `ui-craft` and read `design-system.md` before Tasks 12 and 13.

### Task 12: On a phone, the PDF is visible as soon as it opens

**Files:**
- Modify: `web-app/editor/src/tools/EditPdfTool.css` (the 760px and 430px blocks)
- Test: `web-app/scripts/browser-smoke.cjs`

Today at 390x844 the page starts 836px down. The document row and the two button groups become single rows that swipe, as the tool switcher above them already does. No control is removed or renamed.

- [ ] **Step 1: Write the failing check**

Before the `hindi-editor-loaded.png` screenshot in `browser-smoke.cjs`:

```js
  const pageTop = await page.evaluate(
    () => document.querySelector(".pdf-page-viewer").getBoundingClientRect().top + window.scrollY,
  );
  if (pageTop > 560) throw new Error("PDF starts too far down on a phone: " + Math.round(pageTop));
```

- [ ] **Step 2: Build, serve and see it fail**

```bash
cd web-app/editor && npm run build
cd .. && ./node_modules/.bin/wrangler dev --config wrangler.toml --port 8788 --ip 127.0.0.1   # in the background
NODE_PATH=/Users/manish/paithra/app/node_modules node scripts/browser-smoke.cjs
```

Expected: `PDF starts too far down on a phone`.

- [ ] **Step 3: Implement**

The first version of this step was tried and left the page at 572px, because the document row also wraps. This one was measured at 526px at 320, 360 and 390px in English, and at 544, 526 and 484px in Hindi:

```diff
@@
   }
 
-  .app__toolbar-row--ai,
-  .app__toolbar-row--modes {
-    display: grid;
-    grid-template-columns: repeat(2, minmax(0, 1fr));
+  .app__toolbar-row {
+    min-width: 0;
   }
 
+  .app__toolbar-row--ai,
   .app__toolbar-row--modes {
-    grid-template-columns: repeat(3, minmax(0, 1fr));
+    flex-wrap: nowrap;
+    -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 32px), transparent);
+    mask-image: linear-gradient(to right, #000 calc(100% - 32px), transparent);
+    overflow-x: auto;
+    padding-right: 32px;
+    scrollbar-width: none;
   }
 
   .app__toolbar-row--ai .app-button,
   .app__toolbar-row--modes .app-button {
-    padding-inline: 8px;
-    width: 100%;
+    flex: none;
+    min-height: 44px;
   }
 
@@
 
 @media (max-width: 430px) {
+  /* The file name on its own line, then page, undo, redo, preview and history on one that swipes. */
   .app__toolbar-row--document {
-    align-items: stretch;
+    display: grid;
+    grid-auto-flow: column;
+    grid-template-rows: auto auto;
+    justify-content: start;
+    overflow-x: auto;
+    scrollbar-width: none;
   }
 
-  .app__filename {
-    flex-basis: 100%;
-    order: -1;
+  .app__toolbar-row--document > * {
+    grid-row: 2;
+    white-space: nowrap;
   }
 
+  .app__toolbar-row--document > .app__filename {
+    grid-column: 1 / span 5;
+    grid-row: 1;
+    justify-self: start;
+    left: 0;
+    position: sticky;
+  }
+
   .app__filename span {
     max-width: 74vw;
   }
 
-  .app__toolbar-row--modes {
-    grid-template-columns: 1fr;
-  }
-
   .app__loading-card {
     padding: 18px;
```

- [ ] **Step 4: Check by eye and by script**

Rebuild and rerun the smoke test, then every `edit-quality-gate.mjs` case. Screenshot the editor at 320, 390 and 768px in English and Hindi. Also open a multi-page PDF, whose page buttons make the first row longer. Confirm the next button is visibly cut off at the edge, that Tab scrolls each button into view, and that Highlight and Whiteout still work by touch.
Expected: `BROWSER_ERRORS []` and a page top of 560 or less.

- [ ] **Step 5: Changelog and commit**

```bash
git add web-app/editor/src/tools/EditPdfTool.css web-app/scripts/browser-smoke.cjs web-app/CHANGELOG.md
git commit -m "fix(web): show the PDF without scrolling when it opens on a phone"
```

### Task 13: People can choose the translation direction, and translate scans

**Files:**
- Modify: `web-app/editor/src/tools/TranslatePdfTool.tsx:395-430,515-535`
- Modify: `web-app/editor/src/tools/EditPdfTool.tsx:2405-2460`
- Modify: `web-app/editor/src/components/ChoiceChips.tsx` (allow no choice yet)
- Modify: `web-app/editor/src/tools/UtilityTool.css` (remove the unused `.utility-tool__direction` rules)
- Test: `web-app/scripts/browser-smoke.cjs`

**Interfaces:**
- Changes: `ChoiceChips` prop `value: T` becomes `value: T | null`. Existing callers are unaffected.

`buildTranslatedDocument` already reads pages with no text layer, first in the browser and then with AI if needed. Only the missing direction blocks them.

- [ ] **Step 1: Write the failing checks**

`browser-smoke.cjs:220` waits for the "Auto-detected" text this task removes. Replace that wait:

```js
  await page
    .getByRole("radio", { name: "English to Hindi", exact: true, checked: true })
    .waitFor({ timeout: 60000 });
```

Then add after the consent screenshot:

```js
  const fixture = (name) => path.join(__dirname, "../../mobile-app/fixtures", name);
  const direction = (name) => page.getByRole("radio", { name, exact: true });
  for (const [file, detected] of [
    ["translation-bilingual-fixture.pdf", "English to Hindi"],
    ["scanned-calendar-fixture.pdf", null],
  ]) {
    await page.goto(baseUrl + "/tools/translate-hindi-pdf/", { waitUntil: "networkidle" });
    await page.locator("input[type=file]").setInputFiles(fixture(file));
    await direction("Hindi to English").waitFor();
    if (detected && (await direction(detected).getAttribute("aria-checked")) !== "true")
      throw new Error("Direction not detected for " + file);
    await direction("Hindi to English").click();
    if ((await direction("Hindi to English").getAttribute("aria-checked")) !== "true")
      throw new Error("Direction cannot be chosen for " + file);
  }
```

Run the smoke test as in Task 12. Expected: FAIL, no such radio.

- [ ] **Step 2: Implement in Translate**

Remove the `<legend>` (the chips carry the same label) and replace the `fieldset` contents after the "Detecting" status with:

```tsx
                  <>
                    <ChoiceChips
                      id="translate-direction"
                      label={tx("Translation direction", "अनुवाद की दिशा")}
                      value={direction}
                      options={[
                        ["hi-en", tx("Hindi to English", "हिंदी से अंग्रेज़ी")],
                        ["en-hi", tx("English to Hindi", "अंग्रेज़ी से हिंदी")],
                      ]}
                      onChange={setDirection}
                    />
                    {!direction && (
                      <p className="utility-tool__note">
                        {tx(
                          "The language could not be detected, which is normal for a scan. Choose the direction to continue.",
                          "भाषा अपने आप नहीं पहचानी गई। स्कैन में ऐसा होता है। आगे बढ़ने के लिए दिशा चुनें।",
                        )}
                      </p>
                    )}
                  </>
```

Remove the `if (!detected) setError(...)` block in `selectFile`. Change `ChoiceChips`'s `value` type to `T | null`. Add `.utility-tool__choice + .utility-tool__note { margin-top: 8px; }` to `UtilityTool.css`; without it the note touches the chips. Delete the `.utility-tool__direction` rules if `grep -rn "utility-tool__direction" web-app/editor/src` shows no other use.

- [ ] **Step 3: Offer the same choice in the editor's Translate popup**

Always show the "This page" and "Whole PDF" buttons, with `disabled={!detectedDirection}`. Replace the "Detected: ..." and "No clear ..." paragraphs with `ChoiceChips` (`id="editor-translate-direction"`, same options, `value={detectedDirection}`, `onChange={setDetectedDirection}`), keeping the paragraph about which AI services receive the text. Rename the state to `translationDirection`, since it is no longer only detected.

- [ ] **Step 4: Run and check**

Run: `cd web-app/editor && npx vitest run && npx tsc --noEmit && npm run lint`, then rebuild and rerun the smoke test.
Expected: PASS. Then, with the live AI service, translate `scanned-calendar-fixture.pdf` once and look at the result.

- [ ] **Step 5: Changelog and commit**

```bash
git add web-app/editor/src/tools/TranslatePdfTool.tsx web-app/editor/src/tools/EditPdfTool.tsx web-app/editor/src/components/ChoiceChips.tsx web-app/editor/src/tools/UtilityTool.css web-app/scripts/browser-smoke.cjs web-app/CHANGELOG.md
git commit -m "feat(web): choose the translation direction, and translate scans"
```

---

## Phase E: guard rails

### Task 14: Formatting passes and dev packages are patched

**Files:**
- Create: `mobile-app/.prettierignore`
- Modify: `mobile-app/docs/DATA_SAFETY.md`, `mobile-app/package-lock.json`, `services/ai-api/package-lock.json`

- [ ] **Step 1: Fix formatting**

`fixtures/tender-form-fixture.html` is the source of a PDF fixture, so reformatting it could change the fixture. Ignore it:

```
# Sources of PDF fixtures: whitespace changes would change the PDFs.
fixtures/*.html
```

Run: `cd mobile-app && npx prettier --write docs/DATA_SAFETY.md && npx prettier --check .`
Expected: "All matched files use Prettier code style!" Without a `.prettierignore`, Prettier also reads `.gitignore`; confirm `android/` and `dist/` are still skipped.

- [ ] **Step 2: Patch packages without breaking changes**

```bash
(cd services/ai-api && npm audit fix && npm run check)
(cd mobile-app && npm audit fix && npx expo install --check && npm run typecheck && npx jest --watchman=false)
```

Never use `--force`: it would install Expo 52. Then confirm EAS's npm accepts the lock file: `cd mobile-app && npx npm@10 ci --dry-run`.

- [ ] **Step 3: Record what is left and commit**

Write the remaining `npm audit` count in `mobile-app/CHANGELOG.md`. The earlier entry says the rest needs Expo SDK 57; that upgrade changes native code and needs its own plan.

```bash
git add mobile-app/.prettierignore mobile-app/docs/DATA_SAFETY.md mobile-app/package-lock.json mobile-app/CHANGELOG.md services/ai-api/package-lock.json
git commit -m "chore: fix formatting and patch dev dependencies"
```

### Task 15: Pull requests run the checks

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: Write the workflow**

```yaml
name: Checks

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: checks-${{ github.ref }}
  cancel-in-progress: true

jobs:
  mobile:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    defaults: { run: { working-directory: mobile-app } }
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with: { node-version: 22, cache: npm, cache-dependency-path: mobile-app/package-lock.json }
      - run: npm ci
      - run: npm run check

  web:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    defaults: { run: { working-directory: web-app/editor } }
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with: { node-version: 22, cache: npm, cache-dependency-path: web-app/editor/package-lock.json }
      - run: npm ci
      - run: npm run lint
      - run: npm test
      - run: npm run build
      - run: node --test ../scripts/*.test.mjs
      - run: node ../scripts/check-content.mjs
      - run: node ../scripts/check-publish.mjs

  ai-api:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    defaults: { run: { working-directory: services/ai-api } }
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with: { node-version: 22, cache: npm, cache-dependency-path: services/ai-api/package-lock.json }
      - run: npm ci
      - run: npm run check
```

- [ ] **Step 2: Commit, push the branch and watch the run**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: run lint, types, tests and builds on pull requests"
gh pr checks --watch
```

Expected: three green jobs. If the jobs do not start because of billing, tell the owner; the file is still correct. **Owner step:** once green, make the three jobs required for `main`.

### Task 16: Each decision record has its own number

**Files:**
- Rename: `web-app/docs/decisions/0033-drop-unreadable-ocr-lines-on-scans.md` to `0037-drop-unreadable-ocr-lines-on-scans.md` (0036 is the usage caps record from Task 5)

The other 0033 keeps its number because `edit-quality-gate.mjs:1091` cites it.

- [ ] **Step 1: Rename, fix the title, check and commit**

```bash
cd web-app/docs/decisions
git mv 0033-drop-unreadable-ocr-lines-on-scans.md 0037-drop-unreadable-ocr-lines-on-scans.md
sed -i '' '1s/0033/0037/' 0037-drop-unreadable-ocr-lines-on-scans.md
ls | cut -c1-4 | sort | uniq -d
git commit -am "docs(web): give the unreadable OCR lines record its own number"
```

Expected: `uniq -d` prints nothing.

### Task 17: Closing check (after every phase, and at the end)

- [ ] Mobile: `cd mobile-app && npm run lint && npm run typecheck && npx prettier --check . && npx jest --watchman=false`
- [ ] Web: `cd web-app/editor && npm run lint && npx vitest run && npm run build`
- [ ] API: `cd services/ai-api && npm run check`
- [ ] Site scripts: `node --test web-app/scripts/*.test.mjs && node web-app/scripts/check-content.mjs && node web-app/scripts/check-publish.mjs`
- [ ] Browser, against a fresh build: `browser-smoke.cjs`, then every `edit-quality-gate.mjs` case. Run the gate as two lanes at once, one case per process with `GATE_ONLY=<case>` (about two minutes; more lanes can run this Mac out of memory).
- [ ] Run the mobile, web and API lines above at the same time too; they do not depend on each other.
- [ ] Original failure, on the live site after Phase A: merge an owner-locked PDF with a normal one and see both pages.
- [ ] Android, before a store release: run the "Android smoke test and release" workflow, then on a phone check locked-PDF merge, the old-font warning, undo after detection, double tap, stars, and a 41-page Translate. Anything not checked is written down as not checked.

## Not in this plan

- **Play Integrity for Android AI sessions.** Stronger than the caps in Task 5, but needs a native build and Play Console setup. Decide after a few weeks of usage numbers.
- **Expo SDK 57.** Clears the remaining audit findings and the known Hermes memory problem; a separate native upgrade.
- **Editing owner-locked PDFs on Android.** Found while planning: the font check cannot open them, so the editor blocks every page. That is safe, but the website can edit them.
