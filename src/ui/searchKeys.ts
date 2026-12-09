/** Where an arrow key moves focus in search: -1 is the field, 0…count-1 the result rows; undefined leaves the key alone. */
export function arrowStep(key: string, at: number, count: number): number | undefined {
  if (key === 'ArrowDown') return count ? Math.min(at + 1, count - 1) : undefined;
  if (key === 'ArrowUp') return Math.max(at - 1, -1);
  return undefined;
}

const TYPED_INTO = /^(TEXTAREA|SELECT)$/;
const NOT_TEXT = /^(radio|checkbox|button|submit|reset|range|color|file|image)$/;
const takesText = (el: HTMLElement) =>
  TYPED_INTO.test(el.tagName) || (el.tagName === 'INPUT' && !NOT_TEXT.test((el as HTMLInputElement).type));

/** Whether a key press is the `/` shortcut for search: not typed into a text field, not inside a dialog, none modal open. */
export function opensSearch({ key, ctrlKey, metaKey, altKey, target }: KeyboardEvent): boolean {
  const el = target as HTMLElement;
  return (
    key === '/' &&
    !ctrlKey &&
    !metaKey &&
    !altKey &&
    !takesText(el) &&
    !el.closest('[role="dialog"], dialog') &&
    !el.ownerDocument.querySelector('[aria-modal="true"], dialog[open]')
  );
}
