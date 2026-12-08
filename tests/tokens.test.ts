import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BRAND, SPRINGS, springCurve, tokensCss } from '../scripts/gen-tokens';
import { files, srcDir } from './helpers/files';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');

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

const themes = {
  light: block(css, ':root,\n[data-theme="light"]'),
  dark: block(css, '[data-theme="dark"]'),
};
const fixed = block(css, '\n:root');

test('tokens.css is exactly what scripts/gen-tokens.ts writes', () => {
  expect(css).toBe(tokensCss());
});

test('prefers-color-scheme dark uses the dark set', () => {
  expect(block(css, '  :root:not([data-theme="light"])')).toEqual(themes.dark);
});

test('the brand yellow is primary-container in both themes, and the plate keeps its fixed black and yellow', () => {
  expect(themes.light['primary-container']).toBe(BRAND);
  expect(themes.dark['primary-container']).toBe(BRAND);
  expect(fixed).toMatchObject({ plate: '#141414', 'plate-ink': BRAND });
});

test('text and icons on the yellow field are the plate ink in both themes', () => {
  expect(themes.light['on-primary-container']).toBe(fixed.plate);
  expect(themes.dark['on-primary-container']).toBe(fixed.plate);
});

test('the get-off alert is solid red with white text in light, and the error container pair in dark', () => {
  expect(themes.light).toMatchObject({ alert: '#ba1a1a', 'on-alert': '#ffffff' });
  expect(themes.dark).toMatchObject({ alert: '#93000a', 'on-alert': '#ffdad6' });
});

test('text buttons in dark are a yellow, not the cream of body text', () => {
  expect(themes.dark.primary).toBe('#f4bf1b');
});

test('route plates get an outline-variant edge in dark only', () => {
  expect(themes.light['plate-edge']).toBe('transparent');
  expect(themes.dark['plate-edge']).toBe(themes.dark['outline-variant']);
});

test('the trip count has the M3 display-small emphasized type, the largest in the app (#137)', () => {
  expect(fixed['display-small-em']).toBe('500 36px/44px var(--font)');
  const sizes = Object.values(fixed).flatMap((v) => v.match(/ (\d+)px\//)?.[1] ?? []).map(Number);
  expect(Math.max(...sizes)).toBe(36);
});

const onPairs = (colors: Record<string, string>) =>
  Object.keys(colors)
    .filter((k) => /^(inverse-)?on-/.test(k))
    .map((fg) => [fg, fg.replace('on-', '')] as const)
    .filter(([, bg]) => bg in colors && !bg.endsWith('-variant'));

const SURFACES = ['surface', 'surface-container-low', 'surface-container', 'surface-container-high', 'surface-container-highest'];
const TEXT_ON_SURFACES = ['on-surface', 'on-surface-variant', 'primary'].flatMap((fg) => SURFACES.map((bg) => [fg, bg] as const));

for (const [theme, colors] of Object.entries(themes)) {
  describe(`${theme} theme`, () => {
    test('every on-* role has its paired role, except on-surface-variant (checked on every surface below)', () => {
      const unpaired = Object.keys(colors).filter((k) => /^(inverse-)?on-/.test(k) && !(k.replace('on-', '') in colors));
      expect(unpaired).toEqual(['on-surface-variant']);
    });

    test.each([...onPairs(colors), ...TEXT_ON_SURFACES, ['inverse-primary', 'inverse-surface'] as const])('%s on %s ≥ 4.5:1', (fg, bg) => {
      expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(4.5);
    });

    test.each([
      ['on-alert', 'alert'] as const,
      ...SURFACES.map((bg) => ['secondary', bg] as const),
      ['outline', 'surface'] as const,
    ])('icon or boundary %s on %s ≥ 3:1', (fg, bg) => {
      expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(3);
    });

    test.each(SURFACES)('filled button against %s ≥ 3:1', (bg) => {
      expect(contrast(colors.filled, colors[bg])).toBeGreaterThanOrEqual(3);
    });

    test('route plate digits ≥ 4.5:1', () => {
      expect(contrast(fixed['plate-ink'], fixed.plate)).toBeGreaterThanOrEqual(4.5);
    });
  });
}

describe('spring curves', () => {
  const peak = (points: number[]) => Math.max(...points);
  const peakOf = (s: (typeof SPRINGS)[keyof typeof SPRINGS]) => peak(springCurve(s.damping, s.stiffness, s.ms));

  test.each(Object.entries(SPRINGS))('%s starts at 0, ends on 1, one point per frame', (_, s) => {
    const points = springCurve(s.damping, s.stiffness, s.ms);
    expect(points[0]).toBe(0);
    expect(points[points.length - 1]).toBe(1);
    expect(points.length).toBe(Math.ceil(s.ms / 16) + 1);
  });

  test('spatial springs overshoot (the bounce), the fast one more', () => {
    const fast = peakOf(SPRINGS['fast-spatial']);
    const normal = peakOf(SPRINGS['default-spatial']);
    expect(normal).toBeGreaterThan(1);
    expect(fast).toBeGreaterThan(normal);
  });

  test('effects springs never overshoot and only rise', () => {
    for (const s of [SPRINGS['fast-effects'], SPRINGS['default-effects']]) {
      const points = springCurve(s.damping, s.stiffness, s.ms);
      expect(peak(points)).toBe(1);
      points.slice(1).forEach((p, i) => expect(p).toBeGreaterThanOrEqual(points[i]));
    }
  });

  test('settled to within one percent a frame before the duration ends', () => {
    for (const s of Object.values(SPRINGS)) {
      const points = springCurve(s.damping, s.stiffness, s.ms);
      expect(Math.abs(points[points.length - 2] - 1)).toBeLessThan(0.01);
    }
  });

  test('motion is off unless the reader allows it, and linear() only where the browser has it', () => {
    expect(fixed['spring-default-spatial']).toBe('0s');
    const motion = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'));
    expect(motion).toMatch(/--spring-default-spatial: 500ms cubic-bezier\(/);
    expect(motion).toMatch(/@supports \(transition-timing-function: linear\(0, 1\)\)[\s\S]*--spring-default-spatial: 500ms linear\(0, /);
  });
});

const rules = files(srcDir, /\.css$/).flatMap((file) =>
  [...readFileSync(file, 'utf8').matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim(),
    body,
  })),
);
const textColours = (body: string) => [...body.matchAll(/(?:^|[;\s])color:\s*var\(--([a-z-]+)\)/g)].map(([, token]) => token);

test('container roles are fills only, never a text colour', () => {
  expect(rules.filter((r) => textColours(r.body).some((t) => /^(?!on-).*container$/.test(t))).map((r) => r.selector)).toEqual([]);
});

test('yellow plate digits always sit on the plate', () => {
  const plated = rules.filter((r) => textColours(r.body).includes('plate-ink'));
  expect(plated.length).toBeGreaterThan(0);
  for (const r of plated) expect(r.body, r.selector).toMatch(/background:\s*var\(--plate\)/);
});
