const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps Tab inside `box` and calls `onEscape` on Escape, listening on the document so it holds
 * wherever focus is. `inert` alone is not enough: Chrome < 102 and Safari < 15.5 ignore it (SPEC: browser targets).
 */
export function trapFocus(box: HTMLElement, onEscape: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return onEscape();
    if (e.key !== 'Tab') return;
    const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => !el.closest('[hidden]') && getComputedStyle(el).visibility !== 'hidden',
    );
    const first = all[0];
    const last = all[all.length - 1];
    const at = document.activeElement;
    const edge = e.shiftKey ? first : last;
    if (first && (at === edge || !box.contains(at))) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}
