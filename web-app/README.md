# Hindi PDF Editor — website

Public site for `hindipdfeditor.com` plus the browser PDF tools: edit Hindi text, sign, fill forms, translate, merge, split, compress, and convert PDF to Word and Word to PDF. The tool list (routes, pages, sitemap, redirects) is `tool-routes.json`. The React app lives in `editor/`; static pages, articles and SEO files live at this level.

## Development

**Requirements:** Node 20+.

```bash
cd editor
npm install
npm run dev        # Vite dev server
npm test           # Vitest
npm run lint
npm run build      # typecheck, build, prerender, prepare dist/
```

From `web-app/`:

```bash
npm run check:publish   # verify the publish output
npm run test:routing    # migration Worker redirects
npm run test:content    # articles and content checks
npm run test:edit-quality  # no-op and one-word edit gate (needs a running preview, Playwright, Chrome)
npm run quality-index      # output quality on real PDFs against the baseline (benchmark/README.md)
```

The PDF engine (reading, OCR, export, conversions) lives in `../packages/pdf-engine` and is imported as
`@hindipdfeditor/pdf-engine/<module>`; `editor/src` holds the UI. `npm test` in `editor/` runs both
(web ADR 0028).

## Deployment

The site runs on the `hindipdfeditor` Cloudflare Worker. Deploy with `npm run deploy`, which uses the project-local Wrangler wrapper. See **[DEPLOYMENT.md](DEPLOYMENT.md)** and **[PRODUCTION_CHECKLIST.md](PRODUCTION_CHECKLIST.md)**.

## How editing works

Edits are never written into the original file; export builds a new PDF from it (ADR 0009). Unedited pages are copied unchanged, so their text stays selectable and their links and forms survive. On edited pages, replaced text is deleted from the page content (`contentStreamText.ts`), or cleaned from scans with a line-preserving eraser (`inkEraser.ts`), and new words are shaped by the browser in Noto Sans Devanagari and placed as images. New words are therefore not searchable. Pages typed in Kruti Dev or DevLys are converted to Unicode (`krutiDev.ts`) and checked against OCR; other legacy fonts and unknown fonts are blocked.

## PDF libraries

| Job                                                | Library           | License    |
| -------------------------------------------------- | ----------------- | ---------- |
| Page → image, embedded text, legacy-font detection | `pdfjs-dist`      | Apache-2.0 |
| Capture composed HTML page                         | `html2canvas`     | MIT        |
| Assemble exported PDF                              | `jspdf`           | MIT        |
| Merge, split, output parse-back                    | `@cantoo/pdf-lib` | MIT        |
| In-browser OCR                                     | `tesseract.js`    | Apache-2.0 |

Replacement fonts: Noto Sans/Serif Devanagari (OFL), Hind (OFL), Tinos and Arimo (Apache-2.0), Carlito and Caladea (OFL), pinned in `editor/public/fonts/replacement/manifest.json`.

Browser OCR uses Tesseract (tesseract.js, Apache-2.0) with its engine and language data served from this site; `npm run copy:assets` (run by `dev` and `build`) copies them from pinned npm packages, together with pdf.js character maps, standard font data, JPEG 2000/JBIG2 decoders and ICC profiles (served from `/edit/pdfjs/`).

AI OCR and translation are optional and send page data to the AI service only after the user consents.

## Docs

- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Decisions: [docs/decisions/](docs/decisions/)
- Design system: [design-system.md](design-system.md)
