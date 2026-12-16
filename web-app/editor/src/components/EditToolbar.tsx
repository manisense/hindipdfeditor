import { AppButton } from './AppButton';
import { Check, Copy, Trash2 } from 'lucide-react';
import type { DevanagariFontFamily } from '@hindipdfeditor/pdf-engine/fontAsset';
import { useTx } from '../lib/i18n';
import './EditToolbar.css';

export const TEXT_COLOR_PRESETS = [
  { label: 'Black', labelHi: 'काला', value: '#15172c' },
  { label: 'Blue', labelHi: 'नीला', value: '#1843dd' },
  { label: 'Red', labelHi: 'लाल', value: '#c6303e' },
  { label: 'Green', labelHi: 'हरा', value: '#01873e' },
] as const;

type Props = {
  fontSizePt: number;
  fontFamily: DevanagariFontFamily;
  color: string;
  fontWeight: 'normal' | 'bold';
  onFontSizeChange: (fontSizePt: number) => void;
  onFontFamilyChange: (fontFamily: DevanagariFontFamily) => void;
  onColorChange: (color: string) => void;
  onFontWeightChange: (fontWeight: 'normal' | 'bold') => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onDone: () => void;
  /** Whether English letters typed in the text are converted to Hindi. */
  romanTyping: boolean;
  onRomanTypingChange: (on: boolean) => void;
};

const MIN_FONT_SIZE_PT = 6;
const MAX_FONT_SIZE_PT = 72;

export function EditToolbar({
  fontSizePt,
  fontFamily,
  color,
  fontWeight,
  onFontSizeChange,
  onFontFamilyChange,
  onColorChange,
  onFontWeightChange,
  onDelete,
  onDuplicate,
  onDone,
  romanTyping,
  onRomanTypingChange,
}: Props) {
  const tx = useTx();
  return (
    <div
      className="edit-toolbar"
      onMouseDown={(event) => {
        // Keep focus in the text being edited: a button taking focus blurs the text, which closes
        // this toolbar before the click lands. Inputs (colour, size) still take focus.
        if ((event.target as HTMLElement).closest('button')) event.preventDefault();
      }}
    >
      <div className="edit-toolbar__row">
        <div className="edit-toolbar__group" aria-label={tx('Typeface', 'फॉन्ट')}>
          <button
            type="button"
            className={`edit-toolbar__chip ${fontFamily === 'NotoSansDevanagari' ? 'active' : ''}`}
            onClick={() => onFontFamilyChange('NotoSansDevanagari')}
          >
            {tx('Sans', 'सैंस')}
          </button>
          <button
            type="button"
            className={`edit-toolbar__chip ${fontFamily === 'NotoSerifDevanagari' ? 'active' : ''}`}
            onClick={() => onFontFamilyChange('NotoSerifDevanagari')}
          >
            {tx('Serif', 'सेरिफ')}
          </button>
          <button
            type="button"
            aria-label={tx('Toggle bold', 'बोल्ड चालू/बंद')}
            className={`edit-toolbar__chip edit-toolbar__chip--bold ${fontWeight === 'bold' ? 'active' : ''}`}
            onClick={() => onFontWeightChange(fontWeight === 'bold' ? 'normal' : 'bold')}
          >
            B
          </button>
          <button
            type="button"
            aria-pressed={romanTyping}
            title={tx('Type Hindi with English letters: mera naam → मेरा नाम', 'अंग्रेज़ी अक्षरों से हिंदी लिखें: mera naam → मेरा नाम')}
            className={`edit-toolbar__chip ${romanTyping ? 'active' : ''}`}
            onClick={() => onRomanTypingChange(!romanTyping)}
          >
            {tx('Hindi typing', 'हिंदी टाइपिंग')}
          </button>
        </div>
        <div className="edit-toolbar__group edit-toolbar__group--size" aria-label={tx('Font size', 'फॉन्ट साइज')}>
          <AppButton
            title="A−"
            small
            variant="secondary"
            disabled={fontSizePt <= MIN_FONT_SIZE_PT}
            onClick={() => onFontSizeChange(Math.max(MIN_FONT_SIZE_PT, fontSizePt - 1))}
          />
          <span className="edit-toolbar__size">{Math.round(fontSizePt)}pt</span>
          <AppButton
            title="A+"
            small
            variant="secondary"
            disabled={fontSizePt >= MAX_FONT_SIZE_PT}
            onClick={() => onFontSizeChange(Math.min(MAX_FONT_SIZE_PT, fontSizePt + 1))}
          />
        </div>
        <div className="edit-toolbar__group edit-toolbar__group--colors" aria-label={tx('Text color', 'टेक्स्ट का रंग')}>
          {TEXT_COLOR_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              aria-label={tx(preset.label, preset.labelHi)}
              className={`edit-toolbar__swatch ${color.toLowerCase() === preset.value ? 'active' : ''}`}
              style={{ backgroundColor: preset.value }}
              onClick={() => onColorChange(preset.value)}
            />
          ))}
        </div>
      </div>
      <div className="edit-toolbar__actions">
        <button
          type="button"
          className="edit-toolbar__icon"
          aria-label={tx('Duplicate', 'कॉपी बनाएं')}
          title={tx('Duplicate', 'कॉपी बनाएं')}
          onClick={onDuplicate}
        >
          <Copy size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="edit-toolbar__icon edit-toolbar__icon--danger"
          aria-label={tx('Delete', 'हटाएं')}
          title={tx('Delete', 'हटाएं')}
          onClick={onDelete}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
        <AppButton
          title={tx('Done', 'हो गया')}
          icon={<Check size={15} aria-hidden="true" />}
          small
          onClick={onDone}
        />
      </div>
    </div>
  );
}
