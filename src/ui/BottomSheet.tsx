import type { ComponentChildren, Ref, RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { Close } from './icons';

const MOTION_MS = 200;
const TAP_PX = 10;
const DRAG_PX = 48;
const FLICK_PX_PER_MS = 0.11;

interface SheetHandleProps {
  sheet: RefObject<HTMLElement | null>;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  onDismiss?: () => void;
}

function SheetHandle({ sheet, expanded, onExpand, onDismiss }: SheetHandleProps) {
  const drag = useRef({ id: 0, y: 0, at: 0, dy: 0, on: false });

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
    if (d.dy < 0) onExpand(true);
    else if (expanded) onExpand(false);
    else onDismiss?.();
  };
  const onClick = (e: MouseEvent) => {
    if (e.detail === 0 || Math.abs(drag.current.dy) < TAP_PX) onExpand(!expanded);
  };

  return (
    <button
      class="sheet-handle"
      type="button"
      aria-label={t('sheet.handle')}
      aria-expanded={expanded}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    />
  );
}

interface StandardSheetProps {
  labelledBy: string;
  /** Always shown; `children` join it when the sheet is pulled up. */
  peek: ComponentChildren;
  children: ComponentChildren;
  open?: boolean;
}

/** Stays on screen beside the content behind it, with no scrim (M3 standard bottom sheet). */
export function StandardSheet({ labelledBy, peek, children, open = false }: StandardSheetProps) {
  const sheet = useRef<HTMLElement>(null);
  const [pulled, setPulled] = useState(false);
  const expanded = open || pulled;
  useEffect(() => {
    if (expanded) sheet.current!.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'center' });
  }, [expanded]);
  return (
    <section class="sheet sheet-standard" ref={sheet} aria-labelledby={labelledBy}>
      {!open && <SheetHandle sheet={sheet} expanded={pulled} onExpand={setPulled} />}
      {peek}
      {expanded && children}
    </section>
  );
}

/** A modal dialog's ref: shown on mount with focus on its `.sheet-title`, closed on unmount, giving focus back to what opened it. */
export function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    d.showModal();
    // showModal() focuses the close button, which WebKit rings even after a tap (issue 287).
    d.querySelector<HTMLElement>('.sheet-title')!.focus({ preventScroll: true });
    return () => {
      d.close();
      opener?.focus();
    };
  }, []);
  return dialog;
}

export const SheetHead = ({ id, title, onClose }: { id: string; title: ComponentChildren; onClose: () => void }) => (
  <div class="sheet-head">
    <h2 class="sheet-title" id={id} tabIndex={-1}>
      {title}
    </h2>
    <button class="icon-btn" type="button" aria-label={t('action.close')} onClick={onClose}>
      <Close />
    </button>
  </div>
);

interface SheetPanelProps {
  id: string;
  title: ComponentChildren;
  onClose: () => void;
  bodyRef?: Ref<HTMLDivElement>;
  children: ComponentChildren;
}

/** A modal sheet's scrim, which closes it, and the sheet itself, for a `.modal-sheet` dialog. */
export const SheetPanel = ({ id, title, onClose, bodyRef, children }: SheetPanelProps) => (
  <>
    <div class="sheet-behind" onClick={onClose} />
    <section class="sheet">
      <SheetHead id={id} title={title} onClose={onClose} />
      <div class="sheet-body" ref={bodyRef} tabIndex={-1}>
        {children}
      </div>
    </section>
  </>
);

export function ModalSheet({ onClose, ...panel }: Omit<SheetPanelProps, 'bodyRef'>) {
  const dialog = useModal();
  return (
    <dialog
      ref={dialog}
      class="sheet-dialog modal-sheet"
      aria-labelledby={panel.id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <SheetPanel {...panel} onClose={onClose} />
    </dialog>
  );
}

interface BottomSheetProps {
  title: ComponentChildren;
  behind: ComponentChildren;
  onClose: () => void;
  children: ComponentChildren;
}

export function BottomSheet({ title, behind, onClose, children }: BottomSheetProps) {
  const dialog = useModal();
  const sheet = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (!closing) return;
    const id = setTimeout(onClose, MOTION_MS);
    return () => clearTimeout(id);
  }, [closing]);

  const close = () => setClosing(true);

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
        <SheetHandle sheet={sheet} expanded={expanded} onExpand={setExpanded} onDismiss={close} />
        <SheetHead id="sheet-title" title={title} onClose={close} />
        {expanded && <div class="sheet-body">{children}</div>}
      </section>
    </dialog>
  );
}
