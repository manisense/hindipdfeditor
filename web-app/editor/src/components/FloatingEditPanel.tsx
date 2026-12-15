import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { floatingPanelPosition } from '../lib/floatingPanelPosition';
import './FloatingEditPanel.css';

type Props = {
  /** `data-edit-id` of the text field the panel belongs to. */
  editId: string;
  children: ReactNode;
};

/** Gap kept between the panel and the edited line, and from the window edges, in CSS px. */
const GAP_PX = 8;

/**
 * Holds the formatting toolbar and spelling suggestions of the line being edited, floating just
 * above it (below it when the sticky header leaves no room). It is fixed to the window, so opening
 * and closing it never moves the page: a page that moved between pointer-down and click sent the
 * click to the wrong line.
 */
export function FloatingEditPanel({ editId, children }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    let frame = 0;
    const place = () => {
      const panel = panelRef.current;
      const anchor = document.querySelector<HTMLElement>(`[data-edit-id="${CSS.escape(editId)}"]`);
      if (panel && anchor) {
        const header = document.querySelector('.tool-shell__nav-wrap')?.getBoundingClientRect().bottom ?? 0;
        const { left, top } = floatingPanelPosition(
          anchor.getBoundingClientRect(),
          { width: panel.offsetWidth, height: panel.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
          header,
          GAP_PX,
        );
        panel.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
        panel.style.visibility = 'visible';
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [editId]);

  return createPortal(
    <div ref={panelRef} className="floating-edit-panel" style={{ visibility: 'hidden' }}>
      {children}
    </div>,
    document.body,
  );
}
