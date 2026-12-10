import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { files, srcDir } from './helpers/files';

function violations(text: string): string[] {
  const out: string[] = [];
  for (const [, v] of text.matchAll(/box-?shadow\s*:\s*['"]?([^;}\n,'"]*)/gi)) {
    if (v.trim() !== 'none') out.push(`box-shadow: ${v.trim()}`);
  }
  if (/-gradient\(/i.test(text.replace(/(?:-webkit-)?mask\s*:[^;}]*/gi, ''))) out.push('gradient');
  if (/url\(\s*(?!['"]?#)(?!['"]?data:image\/svg)/i.test(text)) out.push('url()');
  if (/@font-face/i.test(text)) out.push('@font-face');
  if (/@import\s+url/i.test(text)) out.push('@import url');
  const uncommented = text.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of uncommented.matchAll(/(?:font(?:-size)?\s*:\s*(?:\d{3}\s+)?|--[\w-]+:\s*\d{3}\s+)([\d.]+)(px|rem)\b/gi)) {
    const [, n, unit] = m;
    const px = unit === 'px' ? Number(n) : Number(n) * 16;
    if (px < 14) out.push(`font-size ${n}${unit}`);
  }
  for (const [, n, unit = ''] of text.matchAll(/fontSize\s*:\s*['"]?([\d.]+)(px)?(?![\w.%])/g)) {
    if (Number(n) < 14) out.push(`fontSize ${n}${unit}`);
  }
  return out;
}

describe('theme rules in src', () => {
  for (const file of files(srcDir, /\.(css|tsx)$/)) {
    test(file.slice(srcDir.length + 1), () => {
      expect(violations(readFileSync(file, 'utf8'))).toEqual([]);
    });
  }

  test('detector catches banned patterns', () => {
    expect(violations('a{box-shadow: 0 1px 2px #000}')).toHaveLength(1);
    expect(violations('a{box-shadow: none}')).toEqual([]);
    expect(violations('a{background: linear-gradient(red, blue)}')).toHaveLength(1);
    expect(violations('a{mask: radial-gradient(black 7px, transparent 8px); -webkit-mask: radial-gradient(black 7px, transparent 8px)}')).toEqual([]);
    expect(violations('a{mask: none; background: radial-gradient(black, transparent)}')).toHaveLength(1);
    expect(violations('a{background: url(x.png)}')).toHaveLength(1);
    expect(violations('@font-face{font-family:x}')).toHaveLength(1);
    expect(violations('@import url(x.css);')).not.toEqual([]);
    expect(violations('a{font-size: 12px}')).toHaveLength(1);
    expect(violations('a{font-size: 0.75rem}')).toHaveLength(1);
    expect(violations('a{font-size: 0.875rem}')).toEqual([]);
    expect(violations('a{font: 600 12px/16px x}')).toHaveLength(1);
    expect(violations('.nav-item{font-size: 13px}')).toHaveLength(1);
    expect(violations('<i style="font-size: 12px">{x}</i>')).toHaveLength(1);
    expect(violations('<i style={{ fontSize: 12 }} />')).toHaveLength(1);
    expect(violations("<i style={{ fontSize: '12px' }} />")).toHaveLength(1);
    expect(violations("<i style={{ fontSize: '1rem' }} />")).toEqual([]);
    expect(violations("<i style={{ fontSize: '0.75rem' }} />")).toEqual([]);
    expect(violations("<i style={{ boxShadow: '0 1px 2px #000' }} />")).toHaveLength(1);
    expect(violations("<i style={{ boxShadow: 'none' }} />")).toEqual([]);
    expect(violations('fill={`url(#${id})`}')).toEqual([]);
    expect(violations(':root{--label-small: 500 11px/16px x}')).toHaveLength(1);
    expect(violations(':root{--body-medium: 400 14px/20px x; --gap: 12px}')).toEqual([]);
  });

  test('only sticky and fixed layers set z-index, so list content never paints over the bars', () => {
    for (const file of files(srcDir, /\.css$/)) {
      for (const [, selector, body] of readFileSync(file, 'utf8').matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        if (/z-index/.test(body)) expect(body, selector.trim()).toMatch(/position:\s*(sticky|fixed)/);
      }
    }
  });

  test('view-transition names are plain idents: Chromium before 137 reads match-element as one name shared by every match, which skips every transition (#245)', () => {
    for (const file of files(srcDir, /\.css$/)) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/view-transition-name:\s*(match|auto)-element|view-transition-name:\s*auto\b/);
    }
  });

  test('short-viewport rules stop below the 1024 px side-column layout', () => {
    for (const file of files(srcDir, /\.css$/)) {
      for (const [query] of readFileSync(file, 'utf8').matchAll(/@media[^{]*max-height[^{]*/g)) {
        expect(query, file).toMatch(/max-width:\s*1023px/);
      }
    }
  });
});

function routeNumbersAsText(tsx: string): string[] {
  return [...tsx.matchAll(/(\bnumber=)?\{[\w.?!]*[nN]umber\}/g)].filter(([, prop]) => !prop).map(([m]) => m);
}

const TOKENS = join(srcDir, 'styles/tokens.css');
const styled = () => files(srcDir, /\.(css|tsx?)$/).filter((f) => f !== TOKENS);
const declarations = (text: string, property: RegExp) =>
  [...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)]
    .filter(([, name]) => property.test(name))
    .map(([, name, value]) => `${name}: ${value.trim()}`);

function rawColours(text: string): string[] {
  return [...text.matchAll(/#[0-9a-f]{3,8}\b(?![-/])|\b(?:rgba?|hsla?)\(/gi)].map(([m]) => m);
}

function rawCorners(text: string): string[] {
  return declarations(text, /^border(-[a-z]+)*-radius$/).filter(
    (d) => !/^[\w-]+: (?:(?:var\(--corner-[a-z-]+\)|0|inherit)\s*)+$/.test(d),
  );
}

function rawMotion(text: string): string[] {
  return declarations(text, /^(transition|animation)(-duration|-timing-function)?$/).filter(
    (d) => /\d(m?s)\b|cubic-bezier|ease|linear\(/.test(d.replace(/var\(--spring-[a-z-]+\)/g, '')) && !/infinite/.test(d),
  );
}

const PLATES = /^\.(plate|plate-large|plate-small)$/;

function rawType(css: string): string[] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g)].flatMap(([, s, body]) => {
    const selector = s.trim();
    return declarations(body, /^(font|font-size|line-height|font-weight)$/)
      .filter((d) => !/^font: (var\(--[a-z-]+\)|inherit)$/.test(d) && !PLATES.test(selector))
      .filter((d) => !(selector === 'input' && d === 'font-size: 16px'))
      .map((d) => `${selector} { ${d} }`);
  });
}

const declaredVars = new Set(
  files(join(srcDir, 'styles'), /\.css$/).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name)),
);
const usedVars = (text: string) => [...text.matchAll(/var\(\s*(--[\w-]+)|['"](--[\w-]+)['"]/g)].map(([, v, s]) => v ?? s);

describe('design tokens (docs/DESIGN.md): colour, shape, motion and type come from tokens.css', () => {
  test.each(styled().map((f) => [f.slice(srcDir.length + 1), f]))('%s', (_, file) => {
    const text = readFileSync(file, 'utf8');
    expect(rawColours(text), 'colours').toEqual([]);
    expect(usedVars(text).filter((v) => !declaredVars.has(v)), 'undeclared custom properties').toEqual([]);
    if (file.endsWith('.css')) {
      expect(rawCorners(text), 'corner radii').toEqual([]);
      expect(rawMotion(text), 'motion').toEqual([]);
      expect(rawType(text), 'type').toEqual([]);
    }
  });

  test('detectors catch raw values', () => {
    expect(rawColours('a{color:#fff}b{background:rgba(0,0,0,.5)}')).toEqual(['#fff', 'rgba(']);
    expect(rawColours('<a href="#/plan">x</a> fill={`url(#${id})`}')).toEqual([]);
    expect(rawCorners('a{border-radius:8px}b{border-top-left-radius: 50%}')).toHaveLength(2);
    expect(rawCorners('a{border-radius: var(--corner-large) var(--corner-large) 0 0}b{border-radius:inherit}')).toEqual([]);
    expect(rawMotion('a{transition: opacity 200ms ease}b{animation: x 1s linear}')).toHaveLength(2);
    expect(rawMotion('a{transition: transform var(--spring-fast-spatial), opacity var(--spring-fast-effects)}')).toEqual([]);
    expect(rawMotion('a{animation: pulse 1.2s ease-in-out infinite alternate}')).toEqual([]);
    expect(rawType('a p{font-size: 15px; line-height: 22px}b,\nstrong{font-weight: 600}c{font: 500 14px/20px x}')).toHaveLength(4);
    expect(rawType('a{font: var(--body-medium)}button{font: inherit}/* iOS */\ninput{font-size: 16px}')).toEqual([]);
    expect(rawType('.plate{font-size: 16px; font-weight: 700}@media (x){.plate-small{line-height: 14px}}')).toEqual([]);
    expect(rawType('input{font-size: 14px}.chip{font-weight: 700}')).toHaveLength(2);
    expect(usedVars("a{color: var(--muted)}b{margin: var( --gap)} ink('--surface')")).toEqual(['--muted', '--gap', '--surface']);
  });
});

const components = readFileSync(join(srcDir, 'styles/components.css'), 'utf8');
const ruleBodies = (css: string, selector: RegExp) =>
  [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, s]) => selector.test(s)).map(([, s, body]) => `${s.trim()} {${body}}`);

describe('layout rules in components.css', () => {
  test('the rail draws the focus ring outside the yellow pill that fills the current item', () => {
    const wide = components.slice(components.indexOf('@media (min-width: 1024px)'));
    expect(ruleBodies(wide, /^\s*\.nav-item:focus-visible\s*$/).join()).toMatch(/outline-offset:\s*[1-9]/);
  });

  test('the map credit wraps instead of clipping, so "Map: Protomaps" stays readable at 320 px (SPEC)', () => {
    const credit = ruleBodies(readFileSync(join(srcDir, 'map/map.css'), 'utf8'), /maplibregl-ctrl-attrib/);
    expect(credit.length).toBeGreaterThan(0);
    for (const rule of credit) expect(rule).not.toMatch(/white-space:\s*nowrap|overflow(-x)?:\s*(auto|hidden|scroll)/);
  });

  test('a routes-list row keeps plate and ends on one line at 320 px: 256 px of content less a 56 px plate and 16 px gap leaves 184 px (#136)', () => {
    const text = ruleBodies(components, /^\s*\.route-list \.list-item-text\s*$/).join();
    const [, em] = text.match(/flex:\s*1 1 ([\d.]+)em/) ?? [];
    expect(Number(em) * 16).toBeLessThanOrEqual(184);
  });

  test('the route timeline ends at the first and last dots, measured on the stop row, not on the row plus its I am here panel (#101)', () => {
    expect(ruleBodies(components, /^\s*\.stops > li(:\w+-child)?::before\s*$/)).toEqual([]);
    expect(ruleBodies(components, /^\s*\.stops > li:first-child > \.list-item > \.list-item-text::before\s*$/).join()).toMatch(/top:\s*50%/);
    expect(ruleBodies(components, /^\s*\.stops > li:last-child > \.list-item > \.list-item-text::before\s*$/).join()).toMatch(/bottom:\s*50%/);
    expect(ruleBodies(components, /^\s*\.stops > li\s*$/).join()).toMatch(/overflow:\s*hidden/);
  });

  test('route-line rules match only the stop rows, not the Fix this stop sheet a row opens inside its <li> (#244)', () => {
    const selectors = [...components.matchAll(/([^{}]*)\{/g)].flatMap(([, s]) => s.split(',').map((x) => x.trim()));
    const scoped = selectors.filter((s) => /\.(stops|stop-actions)\b/.test(s)).map((s) => s.slice(s.search(/\.(stops|stop-actions)\b/)));
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped.filter((s) => /[^\s>]\s+[^\s>]/.test(s))).toEqual([]);
  });

  test('the plate edge is a border, which follows the rounded corners on iOS Safari 15 where an outline does not', () => {
    const plate = ruleBodies(components, /^\s*\.plate\s*$/).join();
    expect(plate).toMatch(/border:\s*1px solid var\(--plate-edge\)/);
    expect(plate).not.toMatch(/outline/);
  });

  test('the yellow field ends in tile scallops that hang outside the layout and ignore taps; a bar with a field under it draws none (#195)', () => {
    const edge = ruleBodies(components, /\.top-area-edge::after/).join();
    expect(edge).toMatch(/position:\s*absolute/);
    expect(edge).toMatch(/top:\s*100%/);
    expect(edge).toMatch(/height:\s*8px/);
    expect(edge).toMatch(/background:\s*var\(--primary-container\)/);
    expect(edge).toMatch(/-webkit-mask:\s*radial-gradient/);
    expect(edge).toMatch(/\smask:\s*radial-gradient/);
    expect(edge).toMatch(/pointer-events:\s*none/);
    expect(ruleBodies(components, /\.top-field::after/).join()).toBe(edge);
    expect(ruleBodies(components, /^\s*\.top-field\s*$/).join()).toMatch(/position:\s*relative/);
    expect(components).not.toMatch(/\.top-area::after/);
  });

  test('main drops its view-transition name while a search view is open inside it, so the sticky app bar cannot cover the search box (#273)', () => {
    expect(ruleBodies(components, /^\s*\.shell-main\s*$/).join()).toMatch(/view-transition-name:\s*main\b/);
    expect(ruleBodies(components, /\.shell-main:has\(\.search-view\)\s*$/).join()).toMatch(/view-transition-name:\s*none/);
  });

  test('outside a running transition (data-nav) nothing gives main a stacking context that would trap the search view (#275)', () => {
    const uncommented = components.replace(/\/\*[\s\S]*?\*\//g, '');
    const onMain = /\.shell-main(?::[\w-]+\((?:[^()]|\([^()]*\))*\))*$/;
    for (const [, selectors, body] of uncommented.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      for (const selector of selectors.split(',').map((s) => s.trim()).filter((s) => onMain.test(s))) {
        expect(body, selector).not.toMatch(/(?:^|[;\s])(?:transform|filter|contain|animation[\w-]*|isolation|will-change)\s*:/);
        if (/view-transition-name/.test(body) && !/^\.shell-main(?::has\(\.search-view\))?$/.test(selector)) {
          expect(selector).toMatch(/^\[data-nav=/);
        }
      }
    }
  });

  test('a stop row clips its overflow, so the focus ring on its I am here and maps buttons sits inside them', () => {
    expect(ruleBodies(components, /^\s*\.stop-actions > :focus-visible\s*$/).join()).toMatch(/outline-offset:\s*-3px/);
  });
});

describe('design rules in src (docs/DESIGN.md)', () => {
  test('no --md-sys-* token names and no RoofEdge component left', () => {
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
