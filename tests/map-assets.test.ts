import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  FLAVOURS,
  FONTS,
  GLYPH_RANGES,
  MAP_DIR,
  MAX_BYTES,
  PMTILES_FILE,
  SPRITE_VERSION,
  buildStyle,
  cliAsset,
  styleFile,
  type Flavour,
} from '../scripts/fetch-map';
import { BBOX } from '../scripts/fetch-raw';

const readJson = (...p: string[]) => JSON.parse(readFileSync(path.join(MAP_DIR, ...p), 'utf8'));

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
}

describe('mangalore.pmtiles', () => {
  const file = path.join(MAP_DIR, PMTILES_FILE);

  test('exists and is at most 10 MB', () => {
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThanOrEqual(MAX_BYTES);
  });

  test('was extracted with the data BBOX, as the README records', () => {
    const readme = readFileSync(path.join(MAP_DIR, 'README.md'), 'utf8');
    expect(readme).toContain(`--bbox=${BBOX.west},${BBOX.south},${BBOX.east},${BBOX.north} `);
  });

  test('is a PMTiles v3 archive', () => {
    const head = readFileSync(file).subarray(0, 8);
    expect(head.subarray(0, 7).toString('latin1')).toBe('PMTiles');
    expect(head[7]).toBe(3);
  });
});

describe.each(FLAVOURS)('%s style', (flavour: Flavour) => {
  const style = readJson(styleFile(flavour));

  test('matches what scripts/fetch-map.ts generates', () => {
    expect(style).toEqual(JSON.parse(JSON.stringify(buildStyle(flavour))));
  });

  test('has no remote URLs', () => {
    const remote = strings(style).filter((s) => /^(https?:)?\/\//i.test(s));
    expect(remote).toEqual([]);
    expect(style.glyphs).not.toMatch(/^\/|:/);
    expect(style.sprite).not.toMatch(/^\/|:/);
    expect(style.sources.protomaps.url).toBe(`pmtiles://${PMTILES_FILE}`);
  });

  test('has its sprite sheets at 1x and 2x', () => {
    const base = path.resolve(MAP_DIR, style.sprite);
    for (const suffix of ['', '@2x']) {
      for (const ext of ['json', 'png']) expect(existsSync(`${base}${suffix}.${ext}`), `${base}${suffix}.${ext}`).toBe(true);
    }
    expect(path.dirname(base)).toBe(path.join(MAP_DIR, 'sprites', SPRITE_VERSION));
  });

  test('uses only fonts whose glyph ranges exist', () => {
    const used = new Set<string>();
    const collect = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(collect);
      else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
          if (k === 'text-font') strings(x).filter((s) => s.startsWith('Noto ')).forEach((s) => used.add(s));
          collect(x);
        }
      }
    };
    collect(style.layers);
    expect(used.size).toBeGreaterThan(0);
    for (const font of used) {
      expect(FONTS).toContain(font);
      for (const range of GLYPH_RANGES) {
        const pbf = path.join(MAP_DIR, style.glyphs.replace('{fontstack}', font).replace('{range}', range));
        expect(existsSync(pbf), pbf).toBe(true);
      }
    }
  });

  test('labels are English only, with no local-script second line', () => {
    const text = JSON.stringify(style.layers.map((l: { layout?: Record<string, unknown> }) => l.layout?.['text-field']));
    expect(text).not.toContain('pgf:name');
    expect(text).not.toContain('Devanagari');
    expect(text).not.toContain('name2');
  });

  test('glyph ranges cover typographic punctuation in Latin labels', () => {
    expect(GLYPH_RANGES).toContain('8192-8447');
  });

  test('every static icon-image is in the sprite sheet', () => {
    const sheet = readJson(`${style.sprite}.json`);
    for (const l of style.layers as { layout?: Record<string, unknown> }[]) {
      const icon = l.layout?.['icon-image'];
      if (typeof icon === 'string') expect(sheet).toHaveProperty(icon);
    }
  });
});

describe('cliAsset', () => {
  test('maps platform and arch to a release archive', () => {
    expect(cliAsset('linux', 'x64')).toMatch(/_Linux_x86_64\.tar\.gz$/);
    expect(cliAsset('darwin', 'arm64')).toMatch(/_Darwin_arm64\.zip$/);
    expect(cliAsset('win32', 'x64')).toMatch(/_Windows_x86_64\.zip$/);
  });

  test('rejects unsupported targets', () => {
    expect(() => cliAsset('freebsd', 'x64')).toThrow();
    expect(() => cliAsset('linux', 'ia32')).toThrow();
  });
});
