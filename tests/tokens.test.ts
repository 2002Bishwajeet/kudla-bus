import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/styles/tokens.css');
const design = read('../docs/DESIGN.md');

function vars(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, name, value] of body.matchAll(/--([a-z-]+):\s*([^;]+);/g)) out[name] = value.trim();
  return out;
}

function block(text: string, selector: string): Record<string, string> {
  const start = text.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  return vars(text.slice(start, text.indexOf('}', start)));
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

const designCss = design.slice(design.indexOf('```css'), design.indexOf('```', design.indexOf('```css') + 6));
const designLight = block(designCss, ':root');
const designDark = block(designCss, '[data-theme="dark"]');

const themes = {
  light: block(css, ':root,\n[data-theme="light"]'),
  dark: block(css, '[data-theme="dark"]'),
};

test('tokens.css holds exactly the DESIGN.md tokens', () => {
  expect(themes.light).toEqual(designLight);
  expect(themes.dark).toEqual(designDark);
});

test('prefers-color-scheme dark uses the dark set', () => {
  expect(block(css, '  :root:not([data-theme="light"])')).toEqual(themes.dark);
});

// Every foreground/background pair the components draw text with.
const TEXT_PAIRS: [string, string][] = [
  ['text', 'ground'],
  ['text', 'surface'],
  ['muted', 'ground'],
  ['muted', 'surface'],
  ['on-primary', 'primary'],
  ['on-brand', 'brand'],
  ['plate-ink', 'plate'],
  ['alert', 'alert-bg'],
  ['alert-ink', 'alert-bg'],
];

for (const [theme, colors] of Object.entries(themes)) {
  describe(`${theme} theme`, () => {
    test.each(TEXT_PAIRS)('%s on %s ≥ 4.5:1', (fg, bg) => {
      expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(4.5);
    });
  });
}

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith('.css') ? [join(dir, e.name)] : [],
  );
}

const rules = cssFiles(new URL('../src', import.meta.url).pathname).flatMap((file) =>
  [...readFileSync(file, 'utf8').matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim(),
    body,
  })),
);
const textColour = (body: string, token: string) => new RegExp(`(^|[;\\s])color:\\s*var\\(--${token}\\)`).test(body);

test('yellow is never a text colour on the ground or a surface', () => {
  expect(rules.filter((r) => textColour(r.body, 'brand')).map((r) => r.selector)).toEqual([]);
});

test('yellow plate digits always sit on the plate', () => {
  const plated = rules.filter((r) => textColour(r.body, 'plate-ink'));
  expect(plated.length).toBeGreaterThan(0);
  for (const r of plated) expect(r.body, r.selector).toMatch(/background:\s*var\(--plate\)/);
});
