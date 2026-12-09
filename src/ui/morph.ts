const MORPH = 'data-morph';

export function clearMorph(): void {
  document.querySelector(`[${MORPH}]`)?.removeAttribute(MORPH);
}

/** Marks what a tapped link grows from, a route plate or the card it opens, but only for a navigation that changes the hash in this tab. */
export function trackMorph(): () => void {
  const on = (e: MouseEvent) => {
    const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#/"]');
    if (!link || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (link.hash === location.hash) return;
    const plate = link.matches('[href^="#/route/"]') && link.querySelector('.plate');
    const from = plate || (link.matches('.card-link') && link.closest('.card'));
    if (!from) return;
    clearMorph();
    from.setAttribute(MORPH, plate ? 'plate' : 'card');
  };
  addEventListener('click', on);
  return () => removeEventListener('click', on);
}
