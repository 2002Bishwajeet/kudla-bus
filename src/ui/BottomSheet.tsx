// Modal bottom sheet over a full-screen stage (docs/SPEC.md → Screens and design: Map, Motion).
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { Close } from './icons';

/** --motion in base.css. */
const MOTION_MS = 200;
const TAP_PX = 10;
const DRAG_PX = 48;
const FLICK_PX_PER_MS = 0.11;

interface BottomSheetProps {
  title: ComponentChildren;
  /** Fills the screen behind the sheet. */
  behind: ComponentChildren;
  onClose: () => void;
  /** Shown when the sheet is expanded with its drag handle. */
  children: ComponentChildren;
}

export function BottomSheet({ title, behind, onClose, children }: BottomSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const drag = useRef({ id: 0, y: 0, at: 0, dy: 0, on: false });
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const d = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => {
      d.close();
      opener?.focus();
    };
  }, []);

  useEffect(() => {
    if (!closing) return;
    const id = setTimeout(onClose, MOTION_MS);
    return () => clearTimeout(id);
  }, [closing]);

  const close = () => setClosing(true);
  const follow = (dy: number | null) => {
    const s = sheet.current!.style;
    s.transition = dy === null ? '' : 'none';
    s.transform = dy === null ? '' : `translateY(${dy < 0 ? dy / 4 : dy}px)`;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (drag.current.on) return;
    drag.current = { id: e.pointerId, y: e.clientY, at: e.timeStamp, dy: 0, on: true };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d.on || e.pointerId !== d.id) return;
    d.dy = e.clientY - d.y;
    follow(d.dy);
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    if (!d.on || e.pointerId !== d.id) return;
    d.on = false;
    follow(null);
    const moved = Math.abs(d.dy);
    if (moved < TAP_PX || (moved < DRAG_PX && moved / (e.timeStamp - d.at) < FLICK_PX_PER_MS)) return;
    if (d.dy < 0) setExpanded(true);
    else if (expanded) setExpanded(false);
    else close();
  };
  // Keyboard-activated clicks have detail 0; the click that ends a drag must not toggle as well.
  const onHandleClick = (e: MouseEvent) => {
    if (e.detail === 0 || Math.abs(drag.current.dy) < TAP_PX) setExpanded(!expanded);
  };

  return (
    <dialog
      ref={dialog}
      class={closing ? 'sheet-dialog closing' : 'sheet-dialog'}
      aria-labelledby="sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div class="sheet-behind">{behind}</div>
      <section class="sheet" ref={sheet}>
        <button
          class="sheet-handle"
          type="button"
          aria-label={t('sheet.handle')}
          aria-expanded={expanded}
          onClick={onHandleClick}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        <div class="sheet-head">
          <h2 class="sheet-title" id="sheet-title">
            {title}
          </h2>
          <button class="icon-btn" type="button" aria-label={t('action.close')} onClick={close}>
            <Close />
          </button>
        </div>
        {expanded && <div class="sheet-body">{children}</div>}
      </section>
    </dialog>
  );
}
