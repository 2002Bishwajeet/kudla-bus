import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`tokens.css has no ${selector} block`);
  const body = css.slice(start, css.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const [, name, hex] of body.matchAll(/--md-sys-color-([a-z-]+): (#[0-9a-f]{6});/g)) out[name] = hex;
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = [
  'surface',
  'surface-dim',
  'surface-bright',
  'surface-container-lowest',
  'surface-container-low',
  'surface-container',
  'surface-container-high',
  'surface-container-highest',
];

function textPairs(c: Record<string, string>): [string, string][] {
  const pairs: [string, string][] = [];
  // on-X on X (on-X-fixed-variant sits on X-fixed); on-surface* is covered by SURFACES below.
  for (const name of Object.keys(c)) {
    if (!name.startsWith('on-') || name.startsWith('on-surface')) continue;
    pairs.push([name, name.slice(3).replace(/-variant$/, '')]);
  }
  pairs.push(['inverse-on-surface', 'inverse-surface']);
  for (const s of SURFACES) pairs.push(['on-surface', s], ['on-surface-variant', s]);
  pairs.push(['primary', 'surface']);
  return pairs;
}

const themes = {
  light: block(':root,\n[data-theme="light"]'),
  dark: block('[data-theme="dark"]'),
};

test('prefers-color-scheme dark uses the dark set', () => {
  expect(block('  :root:not([data-theme="light"])')).toEqual(themes.dark);
});

for (const [theme, colors] of Object.entries(themes)) {
  describe(`${theme} theme`, () => {
    test('emits every surface container role', () => {
      for (const s of SURFACES) expect(colors[s], s).toMatch(/^#/);
    });

    test.each(textPairs(colors))('%s on %s ≥ 4.5:1', (fg, bg) => {
      expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(4.5);
    });
  });
}
