/** Keeps the press point in `--x`/`--y` on the pressed control, so its state layer ripples out from there. */
export function trackPress(): () => void {
  const on = (e: PointerEvent) => {
    const el = (e.target as Element).closest<HTMLElement>('button, a:not(.nav-item), label');
    if (!el) return;
    const box = el.getBoundingClientRect();
    el.style.setProperty('--x', `${e.clientX - box.left}px`);
    el.style.setProperty('--y', `${e.clientY - box.top}px`);
  };
  addEventListener('pointerdown', on);
  return () => removeEventListener('pointerdown', on);
}
