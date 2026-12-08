import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const srcDir = new URL('../src', import.meta.url).pathname;

function files(dir: string, ext = /\.(css|tsx)$/): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), ext) : ext.test(e.name) ? [join(dir, e.name)] : [],
  );
}

const THIRTEEN_PX_OK = new Set(['.nav-item', '.brand-plate']);

function selectorAt(css: string, at: number): string {
  const open = css.lastIndexOf('{', at);
  return open > css.lastIndexOf('}', at) ? css.slice(0, open).replace(/^[\s\S]*[{}]/, '').trim() : '';
}

function violations(text: string): string[] {
  const out: string[] = [];
  for (const [, v] of text.matchAll(/box-shadow\s*:\s*([^;}\n]*)/gi)) {
    if (v.trim() !== 'none') out.push(`box-shadow: ${v.trim()}`);
  }
  if (/-gradient\(/i.test(text)) out.push('gradient');
  if (/url\(\s*(?!['"]?#)(?!['"]?data:image\/svg)/i.test(text)) out.push('url()');
  if (/@font-face/i.test(text)) out.push('@font-face');
  if (/@import\s+url/i.test(text)) out.push('@import url');
  const uncommented = text.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of uncommented.matchAll(/font(?:-size)?\s*:\s*(?:\d{3}\s+)?([\d.]+)(px|rem)\b/gi)) {
    const [, n, unit] = m;
    const px = unit === 'px' ? Number(n) : Number(n) * 16;
    if (px < 14 && !(px === 13 && THIRTEEN_PX_OK.has(selectorAt(uncommented, m.index)))) out.push(`font-size ${n}${unit}`);
  }
  for (const [, n] of text.matchAll(/fontSize\s*:\s*['"]?([\d.]+)/g)) {
    if (Number(n) < 14) out.push(`fontSize ${n}`);
  }
  return out;
}

describe('theme rules in src', () => {
  for (const file of files(srcDir)) {
    test(file.slice(srcDir.length + 1), () => {
      expect(violations(readFileSync(file, 'utf8'))).toEqual([]);
    });
  }

  test('detector catches banned patterns', () => {
    expect(violations('a{box-shadow: 0 1px 2px #000}')).toHaveLength(1);
    expect(violations('a{box-shadow: none}')).toEqual([]);
    expect(violations('a{background: linear-gradient(red, blue)}')).toHaveLength(1);
    expect(violations('a{background: url(x.png)}')).toHaveLength(1);
    expect(violations('@font-face{font-family:x}')).toHaveLength(1);
    expect(violations('@import url(x.css);')).not.toEqual([]);
    expect(violations('a{font-size: 12px}')).toHaveLength(1);
    expect(violations('a{font-size: 0.75rem}')).toHaveLength(1);
    expect(violations('a{font-size: 0.875rem}')).toEqual([]);
    expect(violations('a{font: 600 12px/16px x}')).toHaveLength(1);
    expect(violations('.nav-item{font-size: 13px}')).toEqual([]);
    expect(violations('.nav-item{font-size: 12px}')).toHaveLength(1);
    expect(violations('.card-meta{font-size: 13px}')).toHaveLength(1);
    expect(violations('@media (x){.nav-item{font-size: 13px}}')).toEqual([]);
    expect(violations('<i style="font-size: 12px">{x}</i>')).toHaveLength(1);
    expect(violations('.nav-item{x}<i style="font-size: 13px">{x}</i>')).toHaveLength(1);
    expect(violations('<i style={{ fontSize: 12 }} />')).toHaveLength(1);
    expect(violations('fill={`url(#${id})`}')).toEqual([]);
  });

  test('only sticky and fixed layers set z-index, so list content never paints over the bars', () => {
    for (const file of files(srcDir).filter((f) => f.endsWith('.css'))) {
      for (const [, selector, body] of readFileSync(file, 'utf8').matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        if (/z-index/.test(body)) expect(body, selector.trim()).toMatch(/position:\s*(sticky|fixed)/);
      }
    }
  });
});

function routeNumbersAsText(tsx: string): string[] {
  return [...tsx.matchAll(/(\bnumber=)?\{[\w.?!]*[nN]umber\}/g)].filter(([, prop]) => !prop).map(([m]) => m);
}

describe('design rules in src (docs/DESIGN.md)', () => {
  test('no Material theme tokens and no tile-roof motif left', () => {
    const left = files(srcDir, /\.(css|ts|tsx)$/).filter((f) => /md-sys|RoofEdge/.test(readFileSync(f, 'utf8')));
    expect(left).toEqual([]);
  });

  test('every route number renders through RoutePlate', () => {
    for (const file of files(srcDir, /\.tsx$/).filter((f) => !f.endsWith('/ui/RoutePlate.tsx'))) {
      expect(routeNumbersAsText(readFileSync(file, 'utf8')), file).toEqual([]);
    }
  });

  test('detector catches a route number drawn as text', () => {
    expect(routeNumbersAsText('<span class="route-number">{r.number}</span>')).toEqual(['{r.number}']);
    expect(routeNumbersAsText('<h1>{route?.number}</h1>')).toEqual(['{route?.number}']);
    expect(routeNumbersAsText('<p>{number}</p>')).toEqual(['{number}']);
    expect(routeNumbersAsText('<RoutePlate number={r.number} />')).toEqual([]);
    expect(routeNumbersAsText("t('route.formerly', { number: route.oldNumber })")).toEqual([]);
  });
});
