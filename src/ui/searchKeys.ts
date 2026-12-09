/** Where an arrow key moves focus in search: -1 is the field, 0…count-1 the result rows; undefined leaves the key alone. */
export function arrowStep(key: string, at: number, count: number): number | undefined {
  if (key === 'ArrowDown') return count ? Math.min(at + 1, count - 1) : undefined;
  if (key === 'ArrowUp') return Math.max(at - 1, -1);
  return undefined;
}

/** Whether a key press is the `/` shortcut for search: not typed into a field, not inside a dialog, none modal open. */
export function opensSearch({ key, ctrlKey, metaKey, altKey, target }: KeyboardEvent): boolean {
  const el = target as HTMLElement;
  return (
    key === '/' &&
    !ctrlKey &&
    !metaKey &&
    !altKey &&
    !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) &&
    !el.closest('[role="dialog"], dialog') &&
    !el.ownerDocument.querySelector('[aria-modal="true"]')
  );
}
