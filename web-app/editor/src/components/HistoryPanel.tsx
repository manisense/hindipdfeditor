import { History, RotateCcw, X } from 'lucide-react';

import type { HistoryStep, StepKind } from '../lib/editHistory';
import { useTx } from '../lib/i18n';
import './HistoryPanel.css';

export type HistoryRow = {
  step: HistoryStep;
  /** When the change was made, in ms since the Unix epoch, if known. */
  at?: number;
  /** How many later changes reverting this one also undoes. */
  laterTaken: number;
};

type Props = {
  /** Changes, oldest first; shown newest first. */
  rows: readonly HistoryRow[];
  onShow: (step: HistoryStep) => void;
  onRevert: (step: HistoryStep) => void;
  onClose: () => void;
};

const LABELS: Record<StepKind, [string, string]> = {
  reverted: ['Reverted', 'वापस लिया'],
  editedLine: ['Edited line', 'लाइन बदली'],
  addedText: ['Added text', 'टेक्स्ट जोड़ा'],
  changedText: ['Changed text', 'टेक्स्ट बदला'],
  movedText: ['Moved or resized text', 'टेक्स्ट खिसकाया या आकार बदला'],
  deletedText: ['Deleted text', 'टेक्स्ट हटाया'],
  addedWhiteout: ['Whiteout', 'व्हाइटआउट'],
  addedHighlight: ['Highlight', 'हाइलाइट'],
  removedMark: ['Removed whiteout or highlight', 'व्हाइटआउट या हाइलाइट हटाया'],
  changedMark: ['Changed whiteout', 'व्हाइटआउट बदला'],
  addedImage: ['Added image', 'इमेज जोड़ी'],
  addedSignature: ['Added signature', 'हस्ताक्षर जोड़ा'],
  movedImage: ['Moved or resized image', 'इमेज खिसकाई या आकार बदला'],
  removedImage: ['Removed image', 'इमेज हटाई'],
};

/** Longest quoted text in a row, in characters. */
const QUOTE_CHARS = 40;

function quote(text: string): string {
  const flat = text.replace(/\s+/gu, ' ').trim();
  return flat.length > QUOTE_CHARS ? `${flat.slice(0, QUOTE_CHARS - 1)}…` : flat;
}

/** The changes made to the open PDF, newest first, each with a button that undoes only it. */
export function HistoryPanel({ rows, onShow, onRevert, onClose }: Props) {
  const tx = useTx();
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <section className="history-panel" aria-label={tx('Change history', 'बदलावों का इतिहास')}>
      <div className="history-panel__heading">
        <strong>
          <History size={16} aria-hidden="true" /> {tx('Changes', 'बदलाव')}
        </strong>
        <button type="button" className="history-panel__close" aria-label={tx('Close', 'बंद करें')} onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="history-panel__empty">{tx('No changes yet.', 'अभी कोई बदलाव नहीं।')}</p>
      ) : (
        <ol className="history-panel__list">
          {[...rows].reverse().map(({ step, at, laterTaken }) => {
            const [kindEn, kindHi] = LABELS[step.kind];
            const [ofEn, ofHi] = step.revertedKind ? LABELS[step.revertedKind] : ['', ''];
            const en = step.revertedKind ? `${kindEn}: ${ofEn.toLowerCase()}` : kindEn;
            const hi = step.revertedKind ? `${kindHi}: ${ofHi}` : kindHi;
            const quoted = quote(step.text);
            return (
              <li key={step.index} className="history-panel__row">
                <button type="button" className="history-panel__show" onClick={() => onShow(step)}>
                  <span className="history-panel__label">
                    {tx(en, hi)}
                    {quoted && <span className="history-panel__quote"> “{quoted}”</span>}
                  </span>
                  <span className="history-panel__meta">
                    {tx(`Page ${step.pageIndex + 1}`, `पेज ${step.pageIndex + 1}`)}
                    {at !== undefined && ` · ${time.format(at)}`}
                    {laterTaken > 0 &&
                      ` · ${tx(
                        laterTaken === 1 ? 'reverting also undoes 1 later change to it' : `reverting also undoes ${laterTaken} later changes to it`,
                        `वापस लेने पर इसके बाद के ${laterTaken} बदलाव भी हटेंगे`,
                      )}`}
                  </span>
                </button>
                <button
                  type="button"
                  className="history-panel__revert"
                  aria-label={tx(`Revert: ${en}`, `वापस लें: ${hi}`)}
                  onClick={() => onRevert(step)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  {tx('Revert', 'वापस लें')}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
