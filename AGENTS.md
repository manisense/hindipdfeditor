# AGENTS.md — Hindi PDF Editor

Read `design-system.md` and `mobile-app/hindi-pdf-editor-spec.md` first before touching any UI, web app, or mobile app code — `design-system.md` defines the unified brand design system, tokens, colors, and components, while the spec has the architecture, data models, and pipeline specs. This file governs _how_ to work, not _what_ to build. It is reloaded fresh at the start of every session — it has no memory of past sessions and will not learn new rules on its own. If a rule here needs to change permanently, edit this file directly; a verbal correction in one session will not persist to the next.

For the website, `web-app/MASTER.md` is the design record genjutsu reads: the owner-approved homepage thesis, its allowed patterns, the motion tokens, the accessibility contract and how to audit. Update it in the same commit as any homepage design change.

## Strict Design System & UI/UX Non-Negotiable Rules

All AI agents, subagents, and sessions must strictly and explicitly follow `design-system.md` across both `mobile-app` and `web-app`. These rules are binding, invariant, and non-negotiable:

1. **Strict Token Adherence (Single Source of Truth: `design-system.md`)**:
   - **Brand Primary**: `#1843DD` (Primary CTAs, links, active states, brand mark).
   - **Brand Primary Deep**: `#3226B8` (No longer used for buttons; primary buttons are solid `#1843DD`).
   - **Brand Primary Tint**: `#EEF2FF` (Selected/highlighted backgrounds).
   - **Category icon colours** (app: icon colour only, no tinted backgrounds; the tint is kept for the web):
     - Editing / core tools: `#1843DD` (web tint `#E8EDFF`)
     - Translation & privacy: `#16A34A` (web tint `#E6F7EC`)
     - Merge & split: `#7C3AED` (web tint `#F1EAFE`)
     - Compression & Sarkari tools: `#C2560A` in the app (`src/ui/tokens.ts`); the web keeps `#F0700F` (tint `#FFF1E4`)
     - OCR / detection: `#0D9488` (web tint `#E3F6F4`)
   - **Neutrals**:
     - `text.primary`: `#14161F` (High emphasis)
     - `text.secondary`: `#5B6472` (Body copy, descriptions)
     - `text.muted`: `#94A0B2` (Captions, meta)
     - `border.subtle`: `#E7E8F1` (Card borders, dividers)
     - `surface.white`: `#FFFFFF` (Cards, primary surface)
     - `surface.page`: `#FBFBFE` (Default page background)
     - `surface.cream`: `#FAF6EC` (Alternating section backgrounds)
   - **Semantic**: Success `#16A34A`, Warning/Negative `#EF6C4D`.

2. **Zero Emojis in UI**:
   - Never use raw emojis (e.g. 📄, ✂️, ✏️, 🗜️, 🌐, ℹ️, ➕, ☀️, 🌙, ⭐, etc.) as UI icons or glyphs anywhere in the app or web UI.
   - Always use vector icons: on mobile `src/ui/Icon.tsx` (MaterialIcons); on web Lucide/SVG.

3. **One Language Per Screen**:
   - One language per screen, chosen in Settings. Hindi screens render fully in Hindi in Noto Sans Devanagari; never stack English and Hindi on the same label.
   - Latin typeface: Inter / Manrope / Plus Jakarta Sans.
   - Devanagari typeface: Noto Sans Devanagari (Variable).

4. **Component Geometries & Radius**:
   - Buttons: Full pill (`borderRadius: 9999` / `full`). Height ~48dp.
   - Icons sit directly on the surface in their category colour; no tinted squares.
   - Cards: white, 14dp radius, `0 0 0 1px rgba(9,9,11,0.06)` ring + 1dp shadow.
   - Badges / tags: Full pill (`9999`).

5. **Spacing Scale**:
   - Strict spacing scale: `4 / 8 / 12 / 16 / 24 / 32 / 48 / 64` (dp/px).
   - No arbitrary margins/gaps or uncontrolled `space-between` vertical stretching that creates awkward gaps on tall screens.

6. **Home Screen Responsiveness**:
   - Mobile home screen must be clean, responsive, adaptable to varying screen sizes, and fixed (non-scrollable), utilizing vertical space intentionally without large dead gaps.
   - Phones stay in portrait through a runtime lock (`useOrientationPolicy.ts`). Screens whose shorter side is at least 600dp rotate freely, and the manifest declares no orientation (ADR 0012). Read sizes with `useWindowDimensions`, never a one-off `Dimensions.get('window')`.

7. **One Brand Color, Many Category Tints**:
   - Category accent colors must never compete with `brand.primary` (`#1843DD`) for primary action buttons. Accents label categories; `#1843DD` drives action.

## Non-negotiable architecture rules

- Never draw Devanagari text via `Canvas.drawText()`, `android.graphics.pdf.PdfDocument`, or `pdf-lib`'s string-based `drawText()`. In `mobile-app/`, all Devanagari rendering goes through the WebView/HTML/print pipeline described in the spec (Section 5). In `web-app/`, the default export renders browser-shaped PNGs (Plan A, web ADR 0009), and the owner-approved (27 November 2026) **web-only Plan B trial** (web ADR 0021) shapes Devanagari with `harfbuzzjs` (WASM), embeds a static `CIDFontType2` / `Identity-H` subset via `@cantoo/pdf-lib`, writes 2-byte glyph IDs (never strings), and emits `ToUnicode` + `/ActualText` behind an off-by-default switch with Plan A kept as fallback. If a task seems to call for string-based `drawText()` or mobile Plan B anyway, stop and flag it instead of implementing it.
- Do not switch `mobile-app/` from Plan A ("Render & Print") to Plan B (direct glyph injection) mid-build, and do not flip the web Plan B trial switch on by default without an explicit owner decision. Mobile Plan B (Phase 5) remains deferred.
- Any change to `mobile-app/src/lib/coordinateMath.ts`, `mobile-app/src/lib/htmlCompositor.ts`, or `mobile-app/src/lib/legacyFontDetector.ts` must be verified against an actual exported PDF or screenshot, not just read through — these are the modules where a subtle bug silently corrupts what the user sees without throwing an error.

## Code quality bar

- TypeScript strict mode on. No `any` without a one-line comment explaining why it's unavoidable.
- Every exported function in `mobile-app/src/lib` gets a docstring stating the unit of every numeric parameter (dp, pt, or px). This codebase has three coexisting coordinate systems (Section 7–8 of the spec); unit confusion is the single most likely bug class here, and it will not show up as a compile error.
- Favor loose coupling and high cohesion over what "tightly engineered" often gets mistaken for: modules should be swappable, not intertwined. Swapping `expo-print` for `react-native-html-to-pdf`, for instance, should require touching only `exportPdf.ts`. If a change to one file forces edits in three unrelated files, that's a coupling problem to fix, not a one-off exception.
- No dead code and no commented-out blocks left "just in case" — delete it, git history keeps it if it's ever needed again.
- Run the linter/formatter before considering any checklist item done, not as a separate cleanup pass at the end.
- Single-responsibility components and functions. If `PdfPageViewer.tsx` starts also handling export logic, split it.

## Security and safety checks (specific to this app, not generic boilerplate)

- **Escape all user-typed text before interpolating it into the HTML compositor.** `htmlCompositor.ts` builds an HTML string that gets rendered inside a WebView; unescaped text containing `<script>`, `<img onerror=...>`, or similar is a real injection surface even though this is a single-user local app — the WebView will execute it. Every `TextEdit.text` value must pass through an `escapeHtml()` step before it reaches the template.
- **Never overwrite or mutate the original source PDF.** Every export produces a new output file. Silent data loss on a user's real document is the worst failure mode this app has — worse than any crash, because the person may not notice until much later.
- **Font/encoding inspection fails closed.** If `legacyFontDetector.ts` throws or is inconclusive when reading embedded font names, treat the page as unknown-encoding and warn the user — never default to "assume Unicode, proceed." A page with a positively identified legacy font may enter explicit **raster-only Unicode replacement mode** after a warning and confirmation: the original page stays flattened and immutable, and every new edit uses a verified Unicode font. This does not decode, reinterpret, or download the legacy font, and unknown-encoding pages remain blocked without a bypass. On the web, positively identified KrutiDev-family pages are decoded with a pinned mapping (web ADR 0010), checked against OCR, and shown with a review notice; no other legacy encoding is decoded.
- **Validate before reporting success.** After export, confirm the output file is non-empty and re-openable (a basic parse-back check) before telling the user it worked. A silently corrupt export is worse than a visible error.
- **Vet new native dependencies before adding them.** Check current maintenance status and Expo SDK compatibility — the mobile native-module ecosystem's compatibility windows are short, and a package that worked six months ago may not build today. Don't add one without checking.

## Website, content and SEO rules (`web-app/`)

- **Preserve existing UI and UX during SEO work.** SEO authorization does not authorize a homepage redesign. Keep the existing layout, navigation, components and interactions unless the user explicitly requests that design change. The original homepage was restored on 1 October 2026 after an unwanted redesign.

- **Public claims must match the code.** Before a feature appears in page copy, FAQs, JSON-LD or `llms*.txt`, check it in the source.
  - The web export starts from the original file. Unedited pages are copied unchanged; on edited pages replaced text is removed (deleted from the content stream, or cleaned from scans) and new words are images, so new words are not searchable. Any edit invalidates a digital signature.
  - Legacy fonts: the web editor converts KrutiDev-family pages (KrutiDev, DevLys, or text that reads as KrutiDev keystrokes) to Unicode, checks each page against OCR and asks the user to review every line; other legacy encodings (Chanakya, Shivaji, Walkman-Chanakya, Agra, Amar, Shree-Lipi) and unknown fonts stay blocked. The Unicode ↔ KrutiDev converter (web ADR 0019) converts pasted text and .docx files both ways; it outputs text or .docx, never a KrutiDev PDF. Raster-only replacement mode is Android-only.
  - Compress PDF (web) has a quality slider and size targets (under 100, 200, 500 KB, 1 MB; web ADR 0038). A target is not a guarantee: when no readable copy fits, the tool says so and downloads nothing.
  - AI OCR and translation send data after consent, so the site is not "100% local".
  - Do not add "100%", "flawless" or unsourced claims about named competitors. Answer engines quote this text verbatim.
- **Never publish guidance to alter documents issued by an authority**, such as admit cards, mark sheets or land records. Point to the legitimate route instead: a correction window, an affidavit, or an application to the issuing office.
- **Public routing follows the shared manifest.** `web-app/tool-routes.json` owns `/tools/` entries; `/` and `/hi/` are genuine language equivalents. Root-level and Hindi tool URLs from ADR 0010 are compatibility redirects, preserving language and task parameters. `check-publish.mjs` and migration tests must pass. Do not invent translated SEO alternates for UI toggles. See web ADR 0005.
- **Articles are researched and hand-written.** The daily article bot's schedule stays off. Do not re-enable it or bulk-generate templated pages. When an article changes, bump its `dateModified` (the build copies it into the sitemap) and update the hub card, the home card if there is one, `llms.txt` and `scripts/seo-keyword-queue.json`.
- **Articles are credited to Manish** (Person `@id` `https://hindipdfeditor.com/about/#manish`, described on `/about/`). Keep the visible byline and the JSON-LD author in sync when adding articles.
- **The open file follows the visitor between tools** (web ADR 0042). A new tool passes `filesForNextTool` to `ToolShell` (its finished PDF, otherwise the opened files) and is covered by `canTakeFiles`.
- **Hindi pages use Hindi UI.** New tool strings go through `useTx(en, hi)` in `web-app/editor/src/lib/i18n.tsx`.

## Performance constraints

- Render background page images at 2–3× the page's point-dimensions, not arbitrarily higher — this is a deliberate memory/quality tradeoff, not a "more is better" setting.
- Exporting many pages in a single print call can be slow or memory-heavy on low-end Android hardware. Don't pre-optimize for this — only batch-export-and-merge (via `pdf-lib`'s `copyPages`) if a real device actually shows the problem.
- Keep heavy synchronous work (image processing, HTML string assembly for large documents) off the main JS thread where React Native makes that possible; don't let it block the UI during editing.

## Testing approach

Standard pyramid, mapped to this project:

- **Unit tests**: `coordinateMath.ts`'s three conversion functions are pure, have no native dependencies, and are the easiest place for an unnoticed sign/scale error to hide. There is no excuse for these being untested.
- **Visual/fixture-based checks**: maintain one fixed test-PDF fixture in the repo containing known conjuncts, matras, and a reph. Use the same fixture for every Phase 0/1/3 verification pass so results are comparable run to run, instead of eyeballing different ad hoc text each time.
- **Downloadable-font checks**: pin fonts to immutable official sources, validate file type and byte size before loading, and render a Devanagari fixture through at least two independent PDF rasterizers before adding a family to the user-facing catalog.
- Don't report "tests pass" or "this works" without having actually run them in the current session. If something can't be verified in this environment (e.g., needs a physical device), say so explicitly rather than assuming it's fine.

## Iteration process, per phase

1. Implement only the current phase's acceptance criteria from the spec — nothing from a later phase, even if it looks easy to bundle in while you're already in that file.
2. Check off that phase's checklist items one at a time, explicitly, before calling the phase done.
3. For any phase touching Devanagari rendering (0, 1, 3): export an actual test PDF using the fixture above and describe what it shows, or ask the user to check it. Don't mark shaping-related work done from reading code alone — this is exactly the kind of bug that looks correct in the source and wrong on screen.
4. If a phase reveals that an earlier assumption in the spec was wrong, stop and state exactly what changed and why — don't silently re-architect around it.
5. Small, reviewable commits per checklist item, not one large commit per phase.

## Documentation & change tracking

### Web SEO routing baseline

- The public marketing homepage is `/`, with its full Hindi equivalent at `/hi/`. Public PDF tasks use the shared `web-app/tool-routes.json` manifest.
- Build-time HTML and client metadata must agree on each canonical. Preserve old `/edit/?tool=` task intent and supported parameters through the Cloudflare Workers migration script with an ASSETS binding; never restore a root-to-editor redirect.
- Keep shared web colors and geometry derived from this file and `design-system.md` in `web-app/assets/brand-tokens.css`. Validate real responsive screenshots when changing public layouts.
- Web-only delivery records live in `web-app/CHANGELOG.md` and `web-app/docs/decisions/`; record cross-platform behavior changes in the mobile changelog as well.

Every real change gets recorded in more than just the diff — a future session (yours or Codex's) has no memory of this one, and "I'll remember why" doesn't survive a context reset. Three lightweight mechanisms, layered:

1. **Git + Conventional Commits.** Prefix every commit: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`. Costs nothing, and it's machine-parseable — a changelog can be generated from commit history later, and `git log --oneline` tells you what kind of change each commit was without opening it.
2. **`mobile-app/CHANGELOG.md`, Keep a Changelog format.** A running, human-readable log grouped by version or by phase (matching the spec's Phase 0–5 structure works well here — "Phase 1: viewer + tap-to-edit + Plan A export" as a heading, bullets underneath). This is what gets read in six months when it's forgotten what shipped when, without spelunking through `git log`.
3. **`mobile-app/docs/decisions/` — lightweight ADRs.** This is the actual fix for the "AGENTS.md has no memory" gap noted above. One short markdown file per real architectural call — `0001-render-and-print-over-glyph-injection.md`, `0002-expo-custom-dev-client.md`, `0009-unified-design-system-and-ui-tokens.md` — each just: what was decided, why, what was rejected and why. When a future session wonders "why aren't we just using pdf-lib directly," the answer already exists instead of getting re-litigated or re-discovered the hard way.

**The discipline that matters more than any of the three tools above:** update `mobile-app/hindi-pdf-editor-spec.md` and this file in the _same commit_ that changes the behavior they describe, not as a separate cleanup pass later. A spec that's stale by even one phase is worse than no spec, because it will be trusted.

## Skills

Codex separately supports reusable task-specific "Skills," distinct from this always-on instructions file — if you want a dedicated workflow (e.g., a repeatable "run the shaping-verification fixture" skill), check OpenAI's current Codex documentation for the exact format, since that mechanism evolves independently of AGENTS.md and isn't something this file can fully specify.

## Verifying this file loaded

Run `codex --ask-for-approval never "Summarize the current instructions."` from the repository root. The response should mention the rules above. If it doesn't: confirm this file is named exactly `AGENTS.md` (case-sensitive), sits at the repository root, and isn't empty.
