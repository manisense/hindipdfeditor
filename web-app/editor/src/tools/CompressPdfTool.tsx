import { useTx } from "../lib/i18n";
import { trackToolEvent } from "../lib/analytics";
import { useState } from "react";

import { AppButton } from "../components/AppButton";
import { AppStatus } from "../components/AppStatus";
import { ChoiceChips } from "../components/ChoiceChips";
import { DropZone } from "../components/DropZone";
import { SelectedFileSummary } from "../components/SelectedFileSummary";
import { ToolShell } from "../components/ToolShell";
import { compressPdfFile, compressPdfToSize, downloadPdfBytes } from "@hindipdfeditor/pdf-engine/pdfOps";
import { getTool } from "../lib/tools";
import { openFailureMessage, type Bilingual } from "../lib/userMessages";
import "./UtilityTool.css";

const tool = getTool("compress")!;

/** What to aim for: a picture quality, or a largest size in KB. */
type Goal = "quality" | "100" | "200" | "500" | "1024";

/** Bytes in a KB, as application portals count them. */
const KB = 1024;

type Result =
  | {
      kind: "smaller";
      file: File;
      originalBytes: number;
      compressedBytes: number;
      pageCount: number;
      keepsText: boolean;
    }
  /** Nothing was downloaded, because the copy would not have been smaller. */
  | { kind: "no-gain"; originalBytes: number; compressedBytes: number }
  | { kind: "already-fits"; originalBytes: number }
  | { kind: "too-big"; smallestBytes: number };

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function CompressPdfTool() {
  const tx = useTx();
  const [file, setFile] = useState<File | null>(null);
  const [goal, setGoal] = useState<Goal>("quality");
  const [quality, setQuality] = useState(0.72);
  const [progress, setProgress] = useState<{ page: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Bilingual | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const step = result?.kind === "smaller" ? 3 : file ? 2 : 1;

  const runCompress = async () => {
    if (busy) return;
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    const originalBytes = file.size;
    const onPage = (page: number, total: number) => setProgress({ page, total });
    try {
      let made: { bytes: Uint8Array; pageCount: number; keepsText: boolean };
      if (goal === "quality") {
        made = await compressPdfFile(file, quality, onPage);
        trackToolEvent("pdf_open_success", "compress");
        if (made.bytes.length >= originalBytes) {
          setResult({ kind: "no-gain", originalBytes, compressedBytes: made.bytes.length });
          return;
        }
      } else {
        const sized = await compressPdfToSize(file, Number(goal) * KB, onPage);
        trackToolEvent("pdf_open_success", "compress");
        if (sized.status === "already-fits") {
          setResult({ kind: "already-fits", originalBytes });
          return;
        }
        if (sized.status === "too-big") {
          setResult({ kind: "too-big", smallestBytes: sized.smallestBytes });
          return;
        }
        made = sized;
      }
      const base = file.name.replace(/\.pdf$/i, "") || "compressed";
      const filename = `${base}-compressed.pdf`;
      downloadPdfBytes(made.bytes, filename);
      trackToolEvent("export_success", "compress");
      setResult({
        kind: "smaller",
        file: new File([made.bytes.slice()], filename, { type: "application/pdf" }),
        originalBytes,
        compressedBytes: made.bytes.length,
        pageCount: made.pageCount,
        keepsText: made.keepsText,
      });
    } catch (err) {
      trackToolEvent("export_failed", "compress");
      setError(openFailureMessage(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <ToolShell
      tool={tool}
      compact={Boolean(file)}
      filesForNextTool={() => (result?.kind === "smaller" ? [result.file] : file ? [file] : [])}
      steps={[
        { label: tx("Select PDF", "पीडीएफ चुनें"), active: step === 1, done: step > 1 },
        { label: tx("Compress", "साइज कम करें"), active: step === 2, done: step > 2 },
        { label: tx("Download", "डाउनलोड"), active: step === 3, done: step === 3 },
      ]}
    >
      <div className="utility-tool">
        {!file ? (
          <DropZone
            sample
            accent={tool.accent}
            title={tx("Compress a PDF", "पीडीएफ का साइज कम करें")}
            subtitle={tx(
              "Pages are re-encoded as JPEG in your browser. Text becomes image-based.",
              "पेज आपके ब्राउज़र में JPEG इमेज के रूप में दोबारा बनते हैं। टेक्स्ट इमेज बन जाता है।",
            )}
            buttonLabel={tx("Select PDF", "पीडीएफ चुनें")}
            onFiles={(files) => {
              setFile(files[0]);
              setResult(null);
              setError(null);
            }}
          />
        ) : (
          <div className="utility-tool__panel">
            <SelectedFileSummary
              name={file.name}
              meta={formatBytes(file.size)}
            />
            <div className="utility-tool__setting-card">
              <ChoiceChips
                id="compress-goal"
                label={tx("Make it smaller by", "छोटा कैसे करें")}
                value={goal}
                disabled={busy}
                options={[
                  ["quality", tx("Image quality", "इमेज क्वालिटी")],
                  ["100", tx("Under 100 KB", "100 KB से कम")],
                  ["200", tx("Under 200 KB", "200 KB से कम")],
                  ["500", tx("Under 500 KB", "500 KB से कम")],
                  ["1024", tx("Under 1 MB", "1 MB से कम")],
                ]}
                onChange={(next) => {
                  setGoal(next);
                  setResult(null);
                }}
              />
              {goal === "quality" && (
                <>
                  <div className="utility-tool__setting-heading">
                    <div>
                      <strong>{tx("Image quality", "इमेज क्वालिटी")}</strong>
                      <span>
                        {tx(
                          "Balance clarity and file size",
                          "साफ अक्षर और फाइल साइज में संतुलन",
                        )}
                      </span>
                    </div>
                    <output>{Math.round(quality * 100)}%</output>
                  </div>
                  <label className="utility-tool__slider">
                    <span className="utility-tool__sr-only">
                      {tx("Compression quality", "कंप्रेशन क्वालिटी")}
                    </span>
                    <input
                      type="range"
                      disabled={busy}
                      min={0.4}
                      max={0.92}
                      step={0.02}
                      value={quality}
                      onChange={(e) => {
                        setQuality(Number(e.target.value));
                        setResult(null);
                      }}
                    />
                  </label>
                  <div className="utility-tool__range-labels" aria-hidden="true">
                    <span>{tx("Smaller file", "छोटी फाइल")}</span>
                    <span>{tx("Sharper pages", "साफ पेज")}</span>
                  </div>
                </>
              )}
              <p className="utility-tool__note">
                {goal === "quality"
                  ? tx(
                      "Pages become images, so text can’t be selected in the new file. If repacking the file alone makes it smaller, text is kept.",
                      "पेज इमेज बन जाते हैं, इसलिए नई फाइल में टेक्स्ट सेलेक्ट नहीं होगा। अगर सिर्फ दोबारा पैक करने से फाइल ज्यादा छोटी बने, तो टेक्स्ट बना रहता है।",
                    )
                  : tx(
                      "We keep the sharpest version that fits. If repacking the file is not enough, pages become images and text can’t be selected.",
                      "जो सबसे साफ कॉपी इस साइज में आए, वही बनती है। अगर फाइल दोबारा पैक करना काफी न हो, तो पेज इमेज बनते हैं और टेक्स्ट सेलेक्ट नहीं होता।",
                    )}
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
                  setResult(null);
                  setError(null);
                }}
              />
              <AppButton
                title={busy
                  ? progress
                    ? tx(`Page ${progress.page} of ${progress.total}…`, `पेज ${progress.page} / ${progress.total}…`)
                    : tx("Compressing…", "साइज कम हो रहा है…")
                  : tx("Compress & download", "साइज कम करें और डाउनलोड करें")}
                onClick={() => void runCompress()}
                disabled={busy}
              />
            </div>
          </div>
        )}
        {error && (
          <AppStatus tone="error" title={tx("Compression failed", "साइज कम नहीं हो पाया")}>
            {tx(error.en, error.hi)}
          </AppStatus>
        )}
        {result?.kind === "smaller" && (
          <AppStatus tone="success" title={tx("Your smaller PDF is ready", "छोटी पीडीएफ तैयार है")}>
            {tx("Downloaded", "डाउनलोड हुई:")} {result.file.name} ·{" "}
            {tx(`${result.pageCount} page${result.pageCount === 1 ? "" : "s"}`, `${result.pageCount} पेज`)} ·{" "}
            {formatBytes(result.originalBytes)} → {formatBytes(result.compressedBytes)}.{" "}
            {result.keepsText
              ? tx("Text can still be selected.", "टेक्स्ट अब भी सेलेक्ट होता है।")
              : tx("Check that small text is clear before you upload it.", "अपलोड से पहले देख लें कि छोटे अक्षर साफ हैं।")}
          </AppStatus>
        )}
        {result?.kind === "no-gain" && (
          <AppStatus tone="warning" title={tx("This PDF is already compact", "यह पीडीएफ पहले से छोटी है")}>
            {tx(
              `At this quality the copy would be ${formatBytes(result.compressedBytes)}, not smaller than your ${formatBytes(result.originalBytes)} file, so nothing was downloaded. Lower the quality or pick a size above.`,
              `इस क्वालिटी पर कॉपी ${formatBytes(result.compressedBytes)} की बनती, जो आपकी ${formatBytes(result.originalBytes)} की फाइल से छोटी नहीं है, इसलिए कुछ डाउनलोड नहीं हुआ। क्वालिटी घटाएं या ऊपर से साइज चुनें।`,
            )}
          </AppStatus>
        )}
        {result?.kind === "already-fits" && (
          <AppStatus tone="info" title={tx("Your PDF already fits", "आपकी पीडीएफ पहले से इस साइज में है")}>
            {tx(
              `It is ${formatBytes(result.originalBytes)}. Upload the original; it is sharper than any compressed copy.`,
              `यह ${formatBytes(result.originalBytes)} की है। मूल फाइल ही अपलोड करें, वह कंप्रेस की हुई कॉपी से ज्यादा साफ है।`,
            )}
          </AppStatus>
        )}
        {result?.kind === "too-big" && (
          <AppStatus tone="warning" title={tx("This PDF can’t get that small", "यह पीडीएफ इतनी छोटी नहीं हो सकती")}>
            {tx(
              `The smallest readable copy is ${formatBytes(result.smallestBytes)}, so nothing was downloaded. Pick a larger size, or use Split PDF to upload fewer pages.`,
              `पढ़ने लायक सबसे छोटी कॉपी ${formatBytes(result.smallestBytes)} की है, इसलिए कुछ डाउनलोड नहीं हुआ। बड़ा साइज चुनें, या पेज अलग करें टूल से कम पेज अपलोड करें।`,
            )}
          </AppStatus>
        )}
      </div>
    </ToolShell>
  );
}
