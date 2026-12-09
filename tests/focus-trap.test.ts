import { afterEach, describe, expect, test, vi } from 'vitest';
import { trapFocus } from '../src/ui/focusTrap';

interface Fake {
  hidden: boolean;
  invisible: boolean;
  focus: () => void;
  closest: () => Fake | null;
}

function setup() {
  const listeners = new Set<(e: KeyboardEvent) => void>();
  const doc = {
    activeElement: null as unknown,
    addEventListener: (_: string, f: (e: KeyboardEvent) => void) => listeners.add(f),
    removeEventListener: (_: string, f: (e: KeyboardEvent) => void) => listeners.delete(f),
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('getComputedStyle', (el: Fake) => ({ visibility: el.invisible ? 'hidden' : 'visible' }));
  const make = (): Fake => {
    const el: Fake = { hidden: false, invisible: false, focus: () => (doc.activeElement = el), closest: () => (el.hidden ? el : null) };
    return el;
  };
  const back = make();
  const input = make();
  const clear = make();
  const outside = make();
  const inside = [back, input, clear];
  const box = {
    querySelectorAll: () => inside,
    contains: (el: unknown) => inside.includes(el as Fake),
  } as unknown as HTMLElement;
  const press = (key: string, shiftKey = false) => {
    const e = { key, shiftKey, preventDefault: vi.fn() };
    listeners.forEach((f) => f(e as unknown as KeyboardEvent));
    return e;
  };
  return { doc, back, input, clear, outside, box, press, listeners };
}

afterEach(() => vi.unstubAllGlobals());

describe('trapFocus', () => {
  test('Tab from the last element wraps to the first', () => {
    const { box, press, clear, back, doc } = setup();
    trapFocus(box, () => {});
    clear.focus();
    expect(press('Tab').preventDefault).toHaveBeenCalled();
    expect(doc.activeElement).toBe(back);
  });

  test('Shift+Tab from the first element wraps to the last', () => {
    const { box, press, clear, back, doc } = setup();
    trapFocus(box, () => {});
    back.focus();
    expect(press('Tab', true).preventDefault).toHaveBeenCalled();
    expect(doc.activeElement).toBe(clear);
  });

  test('Tab between inner elements is left to the browser', () => {
    const { box, press, input, doc } = setup();
    trapFocus(box, () => {});
    input.focus();
    expect(press('Tab').preventDefault).not.toHaveBeenCalled();
    expect(press('Tab', true).preventDefault).not.toHaveBeenCalled();
    expect(doc.activeElement).toBe(input);
  });

  test('focus that escaped the box is pulled back in', () => {
    const { box, press, outside, back, doc } = setup();
    trapFocus(box, () => {});
    outside.focus();
    press('Tab');
    expect(doc.activeElement).toBe(back);
  });

  test('elements in a hidden part of the box are skipped', () => {
    const { box, press, back, input, clear, doc } = setup();
    trapFocus(box, () => {});
    back.hidden = true;
    clear.focus();
    press('Tab');
    expect(doc.activeElement).toBe(input);
    expect(press('Tab', true).preventDefault).toHaveBeenCalled();
    expect(doc.activeElement).toBe(clear);
  });

  test('a visibility: hidden control, like the clear button with no text, is skipped (#268)', () => {
    const { box, press, back, input, clear, doc } = setup();
    trapFocus(box, () => {});
    clear.invisible = true;
    back.focus();
    expect(press('Tab', true).preventDefault).toHaveBeenCalled();
    expect(doc.activeElement).toBe(input);
    expect(press('Tab').preventDefault).toHaveBeenCalled();
    expect(doc.activeElement).toBe(back);
  });

  test('Escape closes wherever focus is, and cleanup stops listening', () => {
    const { box, press, outside, listeners } = setup();
    const onEscape = vi.fn();
    const untrap = trapFocus(box, onEscape);
    outside.focus();
    press('Escape');
    expect(onEscape).toHaveBeenCalledOnce();
    untrap();
    expect(listeners.size).toBe(0);
    press('Escape');
    expect(onEscape).toHaveBeenCalledOnce();
  });
});
