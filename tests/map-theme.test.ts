import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onThemeChange, theme } from '../src/map/theme';

let chosen: string | null;
let systemDark: boolean;
const media = new Set<() => void>();
const observers: { cb: () => void; on: boolean; filter?: string[] }[] = [];

beforeEach(() => {
  chosen = null;
  systemDark = false;
  media.clear();
  observers.length = 0;
  vi.stubGlobal('document', { documentElement: { getAttribute: () => chosen } });
  vi.stubGlobal('matchMedia', () => ({
    matches: systemDark,
    addEventListener: (_: string, cb: () => void) => media.add(cb),
    removeEventListener: (_: string, cb: () => void) => media.delete(cb),
  }));
  vi.stubGlobal(
    'MutationObserver',
    class {
      entry: (typeof observers)[number];
      constructor(cb: () => void) {
        this.entry = { cb, on: false };
        observers.push(this.entry);
      }
      observe(_: unknown, options: { attributeFilter: string[] }) {
        this.entry.on = true;
        this.entry.filter = options.attributeFilter;
      }
      disconnect() {
        this.entry.on = false;
      }
    },
  );
});

describe('theme', () => {
  it('follows the system colour scheme when none is chosen', () => {
    expect(theme()).toBe('light');
    systemDark = true;
    expect(theme()).toBe('dark');
  });

  it('prefers the theme chosen in Settings', () => {
    systemDark = true;
    chosen = 'light';
    expect(theme()).toBe('light');
  });
});

describe('onThemeChange', () => {
  it('calls back on a system scheme change and on a chosen theme change, until unsubscribed', () => {
    const cb = vi.fn();
    const off = onThemeChange(cb);
    media.forEach((m) => m());
    observers[0].cb();
    expect(cb).toHaveBeenCalledTimes(2);
    expect(observers[0]).toMatchObject({ on: true, filter: ['data-theme'] });

    off();
    expect(media.size).toBe(0);
    expect(observers[0].on).toBe(false);
  });
});
