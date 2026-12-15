import { Move } from 'lucide-react';
import { useRef } from 'react';

import { movedTextBox, resizedTextBox } from '../lib/textBoxGeometry';
import { useTx } from '../lib/i18n';
import './TextBoxFrame.css';

/** Where a text box is and how wide it wraps, in PDF pt (top-left origin). */
export type TextBoxPlacement = { xPt: number; yPt: number; widthPt?: number };

type Props = {
  placement: TextBoxPlacement;
  /** Rendered size of the text, in screen px (after any horizontal scale). */
  sizePx: { width: number; height: number };
  fontSizePt: number;
  viewWidthPx: number;
  pageWidthPt: number;
  pageHeightPt: number;
  /** The placement while a drag is under way. */
  onDraft: (placement: TextBoxPlacement | null) => void;
  /** A finished move or resize. */
  onCommit: (placement: TextBoxPlacement) => void;
};

type Box = { xPt: number; yPt: number; wPt: number; hPt: number };
type Gesture = {
  kind: 'move' | 'left' | 'right';
  startX: number;
  startY: number;
  /** The box and placement when the press began; drags are measured from them. */
  box: Box;
  placement: TextBoxPlacement;
  moved: boolean;
};

/** Frame padding around the text, in screen px. */
const FRAME_PAD_PX = 6;
/** Pointer travel below which a press does nothing, in screen px. */
const MOVE_SLOP_PX = 3;

/**
 * Handles around the text box being edited: drag an edge or the grip to move it, drag a side
 * handle to change the width it wraps at. The text keeps focus throughout.
 */
export function TextBoxFrame({
  placement,
  sizePx,
  fontSizePt,
  viewWidthPx,
  pageWidthPt,
  pageHeightPt,
  onDraft,
  onCommit,
}: Props) {
  const tx = useTx();
  const gestureRef = useRef<Gesture | null>(null);
  const draftRef = useRef<TextBoxPlacement | null>(null);
  const pxPerPt = viewWidthPx / pageWidthPt;
  const page = { widthPt: pageWidthPt, heightPt: pageHeightPt };
  const box: Box = { xPt: placement.xPt, yPt: placement.yPt, wPt: sizePx.width / pxPerPt, hPt: sizePx.height / pxPerPt };

  const begin = (kind: Gesture['kind']) => (event: React.PointerEvent) => {
    event.stopPropagation();
    gestureRef.current = { kind, startX: event.clientX, startY: event.clientY, box, placement, moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const drag = (event: React.PointerEvent) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(dx, dy) < MOVE_SLOP_PX) return;
    gesture.moved = true;
    const { box: start } = gesture;
    const next: TextBoxPlacement =
      gesture.kind === 'move'
        ? { ...gesture.placement, ...movedTextBox(start, dx / pxPerPt, dy / pxPerPt, page) }
        : {
            ...gesture.placement,
            ...resizedTextBox({ xPt: start.xPt, wPt: start.wPt, fontSizePt }, gesture.kind, dx / pxPerPt, page),
          };
    draftRef.current = next;
    onDraft(next);
  };

  const end = (event: React.PointerEvent) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    event.stopPropagation();
    gestureRef.current = null;
    const draft = draftRef.current;
    draftRef.current = null;
    onDraft(null);
    if (gesture.moved && draft) onCommit(draft);
  };

  /** Pointer handlers for one part of the frame; a press there must not take focus from the text. */
  const part = (kind: Gesture['kind']) => ({
    onPointerDown: begin(kind),
    onPointerMove: drag,
    onPointerUp: end,
    onPointerCancel: end,
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: (event: React.MouseEvent) => event.stopPropagation(),
  });

  const moveLabel = tx('Drag to move', 'खिसकाने के लिए खींचें');
  const widthLabel = tx('Drag to change the width', 'चौड़ाई बदलने के लिए खींचें');
  return (
    <div
      className="text-box-frame"
      style={{
        left: placement.xPt * pxPerPt - FRAME_PAD_PX,
        top: placement.yPt * pxPerPt - FRAME_PAD_PX,
        width: sizePx.width + 2 * FRAME_PAD_PX,
        height: sizePx.height + 2 * FRAME_PAD_PX,
      }}
    >
      {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
        <span key={side} className={`text-box-frame__edge text-box-frame__edge--${side}`} title={moveLabel} {...part('move')} />
      ))}
      <span className="text-box-frame__grip" role="button" aria-label={moveLabel} title={moveLabel} {...part('move')}>
        <Move size={14} aria-hidden="true" />
      </span>
      <span className="text-box-frame__handle text-box-frame__handle--left" aria-label={widthLabel} title={widthLabel} {...part('left')} />
      <span className="text-box-frame__handle text-box-frame__handle--right" aria-label={widthLabel} title={widthLabel} {...part('right')} />
    </div>
  );
}
