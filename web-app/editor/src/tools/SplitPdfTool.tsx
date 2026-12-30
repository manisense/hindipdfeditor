import { useTx } from "../lib/i18n";
import { trackToolEvent } from "../lib/analytics";
import { useState } from "react";

import { AppButton } from "../components/AppButton";
import { AppStatus } from "../components/AppStatus";
import { DropZone } from "../components/DropZone";
import { SelectedFileSummary } from "../components/SelectedFileSummary";
import { ToolShell } from "../components/ToolShell";
import { downloadPdfBytes, extractPdfPages, getPdfPageCount } from "@hindipdfeditor/pdf-engine/pdfOps";
import { pagesFromList, type PageList } from "../lib/pageList";
import { getTool } from "../lib/tools";
import { openFailureMessage, type Bilingual } from "../lib/userMessages";
import "./UtilityTool.css";

const tool = getTool("split")!;

/** What to fix in a page list that can't be used. */
function listProblem(problem: NonNullable<PageList["problem"]>, pageCount: number): Bilingual {
  switch (problem) {
    case "empty":
      return { en: "Type the pages you want to keep.", hi: "जो पेज रखने हैं, उनके नंबर लिखें।" };
    case "unreadable":
      return { en: "Use page numbers like 1-3, 5.", hi: "पेज नंबर ऐसे लिखें: 1-3, 5" };
    case "outside":
      return { en: `This PDF has pages 1 to ${pageCount}.`, hi: `इस पीडीएफ में 1 से ${pageCount} तक पेज हैं।` };
    case "backwards":
      return { en: "Write the smaller page first, like 2-5.", hi: "छोटा पेज नंबर पहले लिखें, जैसे 2-5" };
  }
}

export function SplitPdfTool() {
  const tx = useTx();
  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [list, setList] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Bilingual | null>(null);
  const [finished, setFinished] = useState<File | null>(null);

  const chosen = pagesFromList(list, pageCount);
  // An empty box is where everyone starts, so it is not shown as a mistake.
  const problem = chosen.problem && chosen.problem !== "empty" ? listProblem(chosen.problem, pageCount) : null;

  const step = finished ? 3 : file ? 2 : 1;

  const openFile = async (next: File) => {
    setError(null);
    setFinished(null);
    try {
      const count = await getPdfPageCount(next);
      trackToolEvent("pdf_open_success", "split");
      setFile(next);
      setPageCount(count);
      setList(count === 1 ? "1" : `1-${count}`);
    } catch (err) {
      setError(openFailureMessage(err));
    }
  };

  const runSplit = async () => {
    if (busy) return;
    if (!file || !chosen.pages) return;
    setBusy(true);
    setError(null);
    setFinished(null);
    try {
      const bytes = await extractPdfPages(file, chosen.pages);
      const base = file.name.replace(/\.pdf$/i, "") || "split";
      // Long lists would make a file name some systems refuse.
      const pagesPart = chosen.pages.length === 1 ? `p${chosen.pages[0]! + 1}` : `${chosen.pages.length}-pages`;
      const filename = `${base}-${pagesPart}.pdf`;
      downloadPdfBytes(bytes, filename);
      trackToolEvent("export_success", "split");
      setFinished(new File([bytes.slice()], filename, { type: "application/pdf" }));
    } catch (err) {
      trackToolEvent("export_failed", "split");
      setError(openFailureMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolShell
      tool={tool}
      compact={Boolean(file)}
      filesForNextTool={() => (finished ? [finished] : file ? [file] : [])}
      steps={[
        { label: tx("Select PDF", "पीडीएफ चुनें"), active: step === 1, done: step > 1 },
        { label: tx("Choose pages", "पेज चुनें"), active: step === 2, done: step > 2 },
        { label: tx("Download", "डाउनलोड"), active: step === 3, done: step === 3 },
      ]}
    >
      <div className="utility-tool">
        {!file ? (
          <DropZone
            sample
            accent={tool.accent}
            title={tx("Split a PDF", "पीडीएफ के पेज अलग करें")}
            subtitle={tx(
              "Pick a PDF, then choose which pages to keep.",
              "पीडीएफ चुनें, फिर तय करें कि कौन-से पेज रखने हैं।",
            )}
            buttonLabel={tx("Select PDF", "पीडीएफ चुनें")}
            onFiles={(files) => void openFile(files[0])}
          />
        ) : (
          <div className="utility-tool__panel">
            <SelectedFileSummary
              name={file.name}
              meta={tx(`${pageCount} page${pageCount === 1 ? "" : "s"}`, `${pageCount} पेज`)}
            />
            <div className="utility-tool__setting-card">
              <label className="utility-tool__field">
                {tx("Pages to keep", "रखने वाले पेज")}
                <input
                  value={list}
                  disabled={busy}
                  autoComplete="off"
                  aria-invalid={problem ? true : undefined}
                  aria-describedby="split-pages-help"
                  onChange={(event) => {
                    setList(event.target.value);
                    setFinished(null);
                  }}
                />
              </label>
              <p
                id="split-pages-help"
                aria-live="polite"
                className={problem ? "utility-tool__field-error" : "utility-tool__note"}
              >
                {problem
                  ? tx(problem.en, problem.hi)
                  : chosen.pages
                    ? tx(
                        `New PDF: ${chosen.pages.length} of ${pageCount} pages. Use commas and ranges, like 1-3, 5.`,
                        `नई पीडीएफ: ${pageCount} में से ${chosen.pages.length} पेज। कॉमा और रेंज लिखें, जैसे 1-3, 5`,
                      )
                    : tx("Use commas and ranges, like 1-3, 5.", "कॉमा और रेंज लिखें, जैसे 1-3, 5")}
              </p>
            </div>
            <div className="utility-tool__actions">
              <AppButton
                title={tx("Choose another", "दूसरी फाइल चुनें")}
                disabled={busy}
                variant="ghost"
                small
                onClick={() => {
                  setFile(null);
                  setFinished(null);
                  setError(null);
                }}
              />
              <AppButton
                title={busy ? tx("Splitting…", "पेज अलग हो रहे हैं…") : tx("Split & download", "अलग करें और डाउनलोड करें")}
                onClick={() => void runSplit()}
                disabled={busy || !chosen.pages}
              />
            </div>
          </div>
        )}
        {error && (
          <AppStatus tone="error" title={tx("Couldn’t split this PDF", "पीडीएफ के पेज अलग नहीं हो पाए")}>
            {tx(error.en, error.hi)}
          </AppStatus>
        )}
        {finished && (
          <AppStatus
            tone="success"
            title={tx("Split PDF ready", "नई पीडीएफ तैयार")}
          >
            {tx("Downloaded", "डाउनलोड हुई:")} {finished.name}
          </AppStatus>
        )}
      </div>
    </ToolShell>
  );
}
