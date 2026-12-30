import { useEffect, useRef, useState } from "react";

import { AppButton } from "../components/AppButton";
import { AppStatus } from "../components/AppStatus";
import { DropZone } from "../components/DropZone";
import { SelectedFileSummary } from "../components/SelectedFileSummary";
import { ToolShell } from "../components/ToolShell";
import { trackToolEvent } from "../lib/analytics";
import { printWordDocument, renderWordDocument, sectionsToPdf } from "@hindipdfeditor/pdf-engine/convertWordToPdf";
import { useTx } from "../lib/i18n";
import { holdScreenAwake } from "../lib/wakeLock";
import { downloadPdfBytes } from "@hindipdfeditor/pdf-engine/pdfOps";
import { getTool } from "../lib/tools";
import "./UtilityTool.css";
import "./WordToPdfTool.css";

const tool = getTool("word-to-pdf")!;

/** Largest Word file accepted, in bytes. */
const MAX_BYTES = 50 * 1024 * 1024;
/**
 * Longest document made into an image PDF, in pages. Each page is a ~0.5 MB picture held in
 * memory until the file is saved: 2,000 pages crashed the tab. Longer documents use Save as PDF,
 * which prints real text and handles them.
 */
const IMAGE_PDF_MAX_PAGES = 300;

/**
 * Word to PDF: lays the .docx out in the page with docx-preview, shows it, and makes a PDF of
 * page images, or prints it to "Save as PDF" for selectable text.
 */
export function WordToPdfTool() {
  const tx = useTx();
  const [file, setFile] = useState<File | null>(null);
  const [sections, setSections] = useState<HTMLElement[]>([]);
  const [rendering, setRendering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<File | null>(null);
  const [printed, setPrinted] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  // Read the current language without restarting the layout effect on every render.
  const txRef = useRef(tx);
  txRef.current = tx;
  const step = result ? 3 : file ? 2 : 1;
  const tooLongForImages = sections.length > IMAGE_PDF_MAX_PAGES;

  useEffect(() => {
    const host = hostRef.current;
    if (!file || !host) return;
    let cancelled = false;
    setRendering(true);
    setError(null);
    renderWordDocument(file, host)
      .then((rendered) => {
        if (cancelled) return;
        setSections(rendered);
        trackToolEvent("pdf_open_success", "word-to-pdf");
      })
      .catch((err: unknown) => {
        console.error("Word file could not be read", err);
        if (!cancelled) setError(txRef.current("This Word file could not be read. Save it as .docx in Word and try again.", "यह वर्ड फाइल पढ़ी नहीं जा सकी। उसे वर्ड में .docx के रूप में सेव करके फिर कोशिश करें।"));
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const makePdf = async () => {
    if (!file || busy || sections.length === 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    const release = await holdScreenAwake();
    try {
      const bytes = await sectionsToPdf(sections, (done, total) => setProgress({ done, total }));
      const filename = `${file.name.replace(/\.docx$/i, "") || "document"}.pdf`;
      downloadPdfBytes(bytes, filename);
      setResult(new File([bytes.slice()], filename, { type: "application/pdf" }));
      trackToolEvent("export_success", "word-to-pdf");
    } catch (err) {
      console.error("Word to PDF failed", err);
      trackToolEvent("export_failed", "word-to-pdf");
      setError(tx("The PDF could not be made. Try “Save as PDF (selectable text)” instead.", "पीडीएफ नहीं बन सकी। इसकी जगह “पीडीएफ सेव करें (सेलेक्ट होने वाला टेक्स्ट)” आज़माएं।"));
    } finally {
      release();
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <ToolShell
      tool={tool}
      compact={Boolean(file)}
      filesForNextTool={() => (result ? [result] : file ? [file] : [])}
      steps={[
        { label: tx("Select Word file", "वर्ड फाइल चुनें"), active: step === 1, done: step > 1 },
        { label: tx("Check", "जाँचें"), active: step === 2, done: step > 2 },
        { label: tx("Download", "डाउनलोड"), active: step === 3, done: step === 3 },
      ]}
    >
      <div className="utility-tool word-to-pdf">
        {!file ? (
          <DropZone
            kind="docx"
            accent={tool.accent}
            title={tx("Word to PDF", "वर्ड से पीडीएफ")}
            subtitle={tx(
              "Turn a Word (.docx) file with Hindi or English text into a PDF. Your file stays on this device.",
              "हिंदी या अंग्रेज़ी टेक्स्ट वाली वर्ड (.docx) फाइल को पीडीएफ में बदलें। फाइल इसी डिवाइस पर रहती है।",
            )}
            buttonLabel={tx("Select Word file", "वर्ड फाइल चुनें")}
            onFiles={(files) => {
              if (files[0].size > MAX_BYTES) {
                setError(tx("Choose a Word file under 50 MB.", "50 MB से छोटी वर्ड फाइल चुनें।"));
                return;
              }
              setSections([]);
              setResult(null);
              setFile(files[0]);
            }}
          />
        ) : (
          <div className="utility-tool__panel">
            <SelectedFileSummary
              name={file.name}
              label={tx("Selected Word file", "चुनी गई वर्ड फाइल")}
              meta={sections.length ? tx(`${sections.length} ${sections.length === 1 ? "page" : "pages"} laid out`, `${sections.length} पेज तैयार`) : undefined}
            />
            <div className="utility-tool__setting-card">
              <strong>{tx("Two ways to save", "सेव करने के दो तरीके")}</strong>
              <p className="utility-tool__note">
                <b>{tx("Save as PDF (recommended):", "पीडीएफ के रूप में सेव करें (सुझाया गया):")}</b>{" "}
                {tx(
                  "real text you can select, search and copy, in Hindi too. Your browser's print window opens; choose “Save as PDF” as the destination.",
                  "असली टेक्स्ट, जिसे हिंदी में भी सेलेक्ट, खोज और कॉपी कर सकते हैं। ब्राउज़र की प्रिंट विंडो खुलेगी; वहाँ डेस्टिनेशन में “Save as PDF” चुनें।",
                )}
              </p>
              <p className="utility-tool__note">
                <b>{tx("Image PDF:", "इमेज पीडीएफ:")}</b>{" "}
                {tooLongForImages
                  ? tx(
                      `for documents up to ${IMAGE_PDF_MAX_PAGES} pages. This one is longer, so use Save as PDF.`,
                      `${IMAGE_PDF_MAX_PAGES} पेज तक के दस्तावेज़ों के लिए। यह उससे लंबा है, इसलिए पीडीएफ के रूप में सेव करें।`,
                    )
                  : tx(
                      "downloads straight away and looks exactly like the preview, but each page is a picture, so its text cannot be selected or searched.",
                      "तुरंत डाउनलोड होती है और प्रीव्यू जैसी ही दिखती है, पर हर पेज एक तस्वीर होता है, इसलिए उसका टेक्स्ट सेलेक्ट या खोजा नहीं जा सकता।",
                    )}
              </p>
            </div>
            {printed && (
              <AppStatus tone="info" title={tx("Print window opened", "प्रिंट विंडो खुली")}>
                {tx(
                  "Set the destination to “Save as PDF” and press Save. On a phone, use Share or Save to Files from the print screen.",
                  "डेस्टिनेशन में “Save as PDF” चुनें और Save दबाएं। फोन पर प्रिंट स्क्रीन से Share या Save to Files चुनें।",
                )}
              </AppStatus>
            )}
            {(rendering || progress) && (
              <AppStatus busy title={rendering ? tx("Reading the Word file…", "वर्ड फाइल पढ़ रहे हैं…") : tx("Making the PDF…", "पीडीएफ बन रही है…")}>
                {progress ? tx(`Page ${progress.done} of ${progress.total}`, `पेज ${progress.done} / ${progress.total}`) : tx("Laying out pages", "पेज तैयार हो रहे हैं")}
              </AppStatus>
            )}
            <div className="utility-tool__actions">
              <AppButton
                title={tx("Choose another", "दूसरी फाइल चुनें")}
                variant="ghost"
                small
                disabled={busy}
                onClick={() => {
                  setFile(null);
                  setSections([]);
                  setResult(null);
                  setError(null);
                  setPrinted(false);
                }}
              />
              <AppButton
                title={busy ? tx("Making PDF…", "पीडीएफ बन रही है…") : tx("Download image PDF", "इमेज पीडीएफ डाउनलोड करें")}
                variant="secondary"
                disabled={busy || rendering || sections.length === 0 || tooLongForImages}
                onClick={() => void makePdf()}
              />
              <AppButton
                title={tx("Save as PDF (selectable text)", "पीडीएफ सेव करें (सेलेक्ट होने वाला टेक्स्ट)")}
                disabled={busy || rendering || sections.length === 0}
                onClick={() => {
                  setPrinted(true);
                  void printWordDocument(file).catch(() => {
                    setPrinted(false);
                    setError(tx("The print window could not open.", "प्रिंट विंडो नहीं खुल सकी।"));
                  });
                }}
              />
            </div>
          </div>
        )}
        {error && (
          <AppStatus tone="error" title={tx("Something went wrong", "कुछ गड़बड़ हुई")}>
            {error}
          </AppStatus>
        )}
        {result && (
          <AppStatus tone="success" title={tx("Your PDF is ready", "आपकी पीडीएफ तैयार है")}>
            {tx(`Downloaded ${result.name}`, `${result.name} डाउनलोड हुई`)}
          </AppStatus>
        )}
        <div
          ref={hostRef}
          className="word-to-pdf__preview"
          hidden={!file}
          aria-label={tx("Preview of the Word file", "वर्ड फाइल का प्रीव्यू")}
        />
      </div>
    </ToolShell>
  );
}
