const MORPH = 'data-morph';

export function clearMorph(): void {
  document.querySelector(`[${MORPH}]`)?.removeAttribute(MORPH);
}

export function trackMorph(): () => void {
  const on = (e: MouseEvent) => {
    const plate = (e.target as Element).closest('a[href^="#/route/"]')?.querySelector('.plate');
    if (!plate) return;
    clearMorph();
    plate.setAttribute(MORPH, '');
  };
  addEventListener('click', on);
  return () => removeEventListener('click', on);
}
