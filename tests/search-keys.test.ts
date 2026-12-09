import { describe, expect, test } from 'vitest';
import { arrowStep, opensSearch } from '../src/ui/searchKeys';

describe('arrowStep: the field is -1, results 0…n-1 (#210)', () => {
  test('Down from the field goes to the first result, then on down the list', () => {
    expect(arrowStep('ArrowDown', -1, 3)).toBe(0);
    expect(arrowStep('ArrowDown', 0, 3)).toBe(1);
  });

  test('Down stops at the last result', () => {
    expect(arrowStep('ArrowDown', 2, 3)).toBe(2);
  });

  test('Up goes back up the list and from the first result to the field', () => {
    expect(arrowStep('ArrowUp', 2, 3)).toBe(1);
    expect(arrowStep('ArrowUp', 0, 3)).toBe(-1);
    expect(arrowStep('ArrowUp', -1, 3)).toBe(-1);
  });

  test('with no results Down leaves the caret alone', () => {
    expect(arrowStep('ArrowDown', -1, 0)).toBeUndefined();
  });

  test('other keys are not ours', () => {
    for (const key of ['Enter', 'Tab', 'ArrowLeft', 'a']) expect(arrowStep(key, 0, 3)).toBeUndefined();
  });
});

describe('opensSearch: / opens search unless typing or in a dialog (#210)', () => {
  const matches = (selectors: string, open: string | null) => selectors.split(',').some((s) => s.trim() === open);
  const press = (key: string, tagName = 'BODY', inDialog = false, mods: Partial<KeyboardEvent> = {}, open: string | null = null, type = 'text') =>
    opensSearch({
      key,
      target: {
        tagName,
        type,
        closest: () => (inDialog ? {} : null),
        ownerDocument: { querySelector: (s: string) => (matches(s, open) ? {} : null) },
      },
      ...mods,
    } as unknown as KeyboardEvent);

  test('/ on the page opens search', () => {
    expect(press('/')).toBe(true);
    expect(press('/', 'A')).toBe(true);
    expect(press('/', 'BUTTON')).toBe(true);
  });

  test('/ typed in a field is text', () => {
    expect(press('/', 'INPUT')).toBe(false);
    expect(press('/', 'TEXTAREA')).toBe(false);
    expect(press('/', 'INPUT', false, {}, null, 'search')).toBe(false);
  });

  test('/ on a focused filter chip or radio still opens search', () => {
    expect(press('/', 'INPUT', false, {}, null, 'radio')).toBe(true);
    expect(press('/', 'INPUT', false, {}, null, 'checkbox')).toBe(true);
  });

  test('/ inside a dialog does nothing', () => {
    expect(press('/', 'BUTTON', true)).toBe(false);
  });

  test('/ on the page behind an open search does not open a second one', () => {
    expect(press('/', 'BODY', false, {}, '[aria-modal="true"]')).toBe(false);
  });

  test('/ on the page behind the open map sheet does nothing (#216)', () => {
    expect(press('/', 'BODY', false, {}, 'dialog[open]')).toBe(false);
  });

  test('other keys and modified slashes do nothing', () => {
    expect(press('s')).toBe(false);
    expect(press('/', 'BODY', false, { ctrlKey: true })).toBe(false);
    expect(press('/', 'BODY', false, { metaKey: true })).toBe(false);
    expect(press('/', 'BODY', false, { altKey: true })).toBe(false);
  });
});
