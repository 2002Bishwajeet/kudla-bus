import { gzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { normalise } from '../src/routing/normalise';
import { buildSearchIndex, search, type SearchEntry, type SearchKind } from '../src/routing/search';

const entries: SearchEntry[] = [
  { kind: 'stop', id: 'kankanady', names: ['Kankanady', 'ಕಂಕನಾಡಿ', 'कंकनाडी'] },
  { kind: 'stop', id: 'urwa-store', names: ['Urwa Store', 'ಉರ್ವ ಸ್ಟೋರ್', 'urva stores'] },
  { kind: 'stop', id: 'urwa-market', names: ['Urwa Market'] },
  { kind: 'stop', id: 'bendur', names: ['Bendur'] },
  { kind: 'stop', id: 'bendurwell', names: ['Bendurwell'] },
  { kind: 'place', id: 'st-agnes', names: ['St Agnes College, Bendur Road'] },
  { kind: 'stop', id: 'bendoor', names: ['Bendoor'] },
  { kind: 'route', id: 'r37', names: ['37'] },
  { kind: 'route', id: 'r37a', names: ['37A', '15B'] },
  { kind: 'route', id: 'r137a', names: ['137A'] },
  { kind: 'route', id: 'r37b', names: ['37B'] },
];

const coords: Record<string, { lat: number; lon: number }> = {
  'urwa-store': { lat: 12.889, lon: 74.836 },
  'urwa-market': { lat: 12.885, lon: 74.84 },
};
const coordsOf = (_kind: SearchKind, id: string) => coords[id];

const index = buildSearchIndex(entries);
const ids = (text: string, opts?: Parameters<typeof search>[2]) => search(index, text, opts).map((r) => r.id);

describe('normalise', () => {
  test('lowercases, strips punctuation and filler words, collapses spaces', () => {
    expect(normalise('  Jyothi Circle ')).toBe('jyothi');
    expect(normalise('Hampankatta Bus Stop')).toBe('hampankatta');
    expect(normalise('Service Bus Stand')).toBe('service bus');
    expect(normalise('Nanthoor  Junction')).toBe('nanthoor');
    expect(normalise("St. Agnes' College (Bendur)")).toBe('st agnes college bendur');
  });

  test('applies NFKC', () => {
    expect(normalise('ＫＳＲＴＣ Ｂｅｊａｉ')).toBe('ksrtc bejai');
  });

  test('keeps Kannada and Devanagari combining marks', () => {
    expect(normalise('ಕಂಕನಾಡಿ')).toBe('ಕಂಕನಾಡಿ');
    expect(normalise('कंकनाडी।')).toBe('कंकनाडी');
  });

  test('keeps a name that is only a filler word', () => {
    expect(normalise('Circle')).toBe('circle');
  });
});

describe('search', () => {
  test('returns results from the first character', () => {
    expect(ids('k')).toContain('kankanady');
    expect(ids('K')[0]).toBe('kankanady');
  });

  test('empty or punctuation-only query returns nothing', () => {
    expect(search(index, '')).toEqual([]);
    expect(search(index, ' ., ')).toEqual([]);
  });

  test('tolerates spelling variants by trigrams alone', () => {
    expect(normalise('kankanadi')).not.toBe(normalise('Kankanady'));
    expect(ids('kankanadi')[0]).toBe('kankanady');

    const reverse = buildSearchIndex([
      { kind: 'stop', id: 'k-i', names: ['Kankanadi'] },
      { kind: 'stop', id: 'other', names: ['Kadri'] },
    ]);
    expect(search(reverse, 'kankanady')[0].id).toBe('k-i');
  });

  test('route number query finds that route first', () => {
    const res = search(index, '37a');
    expect(res[0]).toMatchObject({ kind: 'route', id: 'r37a' });
    expect(res.map((r) => r.id)).not.toContain('r37b');
    expect(ids('15b')[0]).toBe('r37a');
  });

  test('finds a stop by its Kannada name', () => {
    expect(ids('ಕಂಕ')[0]).toBe('kankanady');
    expect(ids('ಕಂಕನಾಡಿ')[0]).toBe('kankanady');
    expect(ids('ಉರ್ವ')[0]).toBe('urwa-store');
    expect(ids('कंकनाडी')[0]).toBe('kankanady');
  });

  test('ranks exact > prefix (of any word) > fuzzy', () => {
    const res = search(index, 'bendur');
    expect(res.map((r) => r.id)).toEqual(['bendur', 'bendurwell', 'st-agnes', 'bendoor']);
    expect(res[0].score).toBeGreaterThan(res[1].score);
    expect(res[1].score).toBe(res[2].score);
    expect(res[2].score).toBeGreaterThan(res[3].score);
  });

  test('breaks ties by distance when location is known', () => {
    expect(ids('urwa')).toEqual(['urwa-store', 'urwa-market']);
    const nearMarket = { lat: 12.8851, lon: 74.8401 };
    expect(ids('urwa', { near: nearMarket, coords: coordsOf })).toEqual(['urwa-market', 'urwa-store']);
    const nearStore = { lat: 12.889, lon: 74.836 };
    expect(ids('urwa', { near: nearStore, coords: coordsOf })).toEqual(['urwa-store', 'urwa-market']);
  });

  test('caps results at the limit', () => {
    const many = buildSearchIndex(
      Array.from({ length: 50 }, (_, i) => ({ kind: 'stop' as const, id: `s${i}`, names: [`Stop ${i}`] })),
    );
    expect(search(many, 's')).toHaveLength(20);
    expect(search(many, 's', { limit: 5 })).toHaveLength(5);
  });
});

describe('1,000 entries', () => {
  const syllables = ['ka', 'na', 'di', 'ur', 'wa', 'ben', 'dur', 'pa', 'de', 'sh', 'ma', 'la', 'bo', 'ki', 'tt', 'ra'];
  const big: SearchEntry[] = Array.from({ length: 1000 }, (_, i) => {
    const word = (n: number) =>
      Array.from({ length: 3 }, (_, j) => syllables[(n * (j + 3) + j * 7) % syllables.length]).join('');
    const kind: SearchKind = i % 5 === 0 ? 'route' : i % 7 === 0 ? 'place' : 'stop';
    return {
      kind,
      id: `e${i}`,
      names: kind === 'route' ? [`${i}${'ABC'[i % 3]}`] : [`${word(i)} ${word(i + 13)}`, `ಕಂಕ ${i}`, `${word(i)}pura`],
    };
  });
  const bigIndex = buildSearchIndex(big);

  test('answers within 50 ms (median of 5 runs after a warm-up)', () => {
    const near = { lat: 12.87, lon: 74.84 };
    const coords2 = (_k: SearchKind, id: string) => ({ lat: 12.8 + Number(id.slice(1)) / 10000, lon: 74.84 });
    const run = (q: string) => search(bigIndex, q, { near, coords: coords2 });
    const ms = (q: string) => {
      const start = performance.now();
      run(q);
      return performance.now() - start;
    };
    for (const q of ['k', 'ka', 'kanadi', 'benduur', '37a', 'ಕಂಕ', 'kanadi benwa', 'x']) {
      run(q);
      const times = Array.from({ length: 5 }, () => ms(q)).sort((a, b) => a - b);
      expect(times[2], q).toBeLessThan(50);
    }
  });

  test('index JSON size', () => {
    const json = JSON.stringify(bigIndex);
    const gz = gzipSync(json).length;
    console.log(`search index for 1,000 entries: ${json.length} B JSON, ${gz} B gzipped`);
    expect(JSON.parse(json)).toEqual(bigIndex);
  });
});

describe('multi-word prefix at any word', () => {
  const idx = buildSearchIndex([
    { kind: 'place', id: 'lady-hill', names: ['Lady Hill Victoria Girls High School'] },
    { kind: 'stop', id: 'victoria-hall', names: ['Victoria Hall'] },
  ]);
  test.each(['victoria girls', 'hill victoria'])('"%s" ranks Lady Hill first as a prefix', (q) => {
    const r = search(idx, q);
    expect(r[0]).toMatchObject({ id: 'lady-hill', score: 2 });
  });
});
