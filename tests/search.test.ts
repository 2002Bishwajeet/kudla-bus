import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { normalise } from '../src/routing/normalise';
import { buildSearchIndex, search, searchAll, searchPlaces, type SearchEntry, type SearchIndex, type SearchKind } from '../src/routing/search';
import type { NamedPlace } from '../src/types';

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

  test('tolerates spelling variants', () => {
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

describe('local spellings around the service bus stand', () => {
  const local: (SearchEntry & { at: { lat: number; lon: number } })[] = [
    { kind: 'stop', id: 'state-bank', names: ['State Bank', 'Private Bus Stand'], at: { lat: 12.86317, lon: 74.83735 } },
    { kind: 'stop', id: 'ks-rao-road', names: ['K.S. Rao Road'], at: { lat: 12.8665, lon: 74.8395 } },
    { kind: 'stop', id: 'kandathpalli', names: ['Kandathpalli'], at: { lat: 12.87042, lon: 74.83191 } },
    { kind: 'stop', id: 'kudroli', names: ['Kudroli', 'ಕುದ್ರೋಳಿ'], at: { lat: 12.87655, lon: 74.83024 } },
    { kind: 'stop', id: 'kana', names: ['Kana', 'Kaana'], at: { lat: 12.9806, lon: 74.81721 } },
    { kind: 'stop', id: 'manjanady', names: ['Manjanady', 'ಮಂಜನಾಡಿ', 'Manjanadi'], at: { lat: 12.78644, lon: 74.90648 } },
    { kind: 'stop', id: 'kankanady', names: ['Kankanady', 'Kankanady Market'], at: { lat: 12.86465, lon: 74.86 } },
    { kind: 'stop', id: 'bendoor', names: ['Bendoor'], at: { lat: 12.8745, lon: 74.8515 } },
    { kind: 'stop', id: 'hampankatta', names: ['Hampankatta'], at: { lat: 12.8693, lon: 74.8433 } },
    { kind: 'place', id: 'kankanady', names: ['Kankanady', 'ಕಂಕನಾಡಿ'], at: { lat: 12.86465, lon: 74.86 } },
    { kind: 'place', id: 'kana', names: ['Kana'], at: { lat: 12.98065, lon: 74.81696 } },
    { kind: 'place', id: 'hotel-kanchan', names: ['Hotel Kanchan'], at: { lat: 12.8641, lon: 74.8382 } },
  ];
  const localIndex = buildSearchIndex(local);
  const near = { lat: 12.86317, lon: 74.83735 };
  const at = (kind: SearchKind, id: string) => local.find((e) => e.kind === kind && e.id === id)?.at;
  const found = (q: string) => search(localIndex, q, { near, coords: at }).map((r) => `${r.kind}:${r.id}`);

  test.each(['kankanadi', 'Kankanadi', 'kankanady', 'kankanaadi', 'kannkanady'])('"%s" lists Kankanady, stop and place, and nothing else', (q) => {
    expect(found(q)).toEqual(['stop:kankanady', 'place:kankanady']);
  });

  test('"kank" lists Kankanady first and only what visibly matches', () => {
    expect(found('kank')).toEqual(['stop:kankanady', 'place:kankanady']);
  });

  test.each([
    ['bendur', 'stop:bendoor'],
    ['hampankata', 'stop:hampankatta'],
    ['kaana', 'stop:kana'],
    ['manjanadi', 'stop:manjanady'],
  ])('"%s" finds its spelling variant %s first', (q, first) => {
    expect(found(q)[0]).toBe(first);
  });

  test('exact beats prefix beats spelling variant, and only then distance', () => {
    const idx = buildSearchIndex([
      { kind: 'stop', id: 'variant-near', names: ['Kanady'] },
      { kind: 'stop', id: 'prefix-far', names: ['Kanadi Road'] },
      { kind: 'stop', id: 'exact-far', names: ['Kanadi'] },
    ]);
    const spot = { 'variant-near': near, 'prefix-far': { lat: 12.95, lon: 74.9 }, 'exact-far': { lat: 12.96, lon: 74.9 } };
    const res = search(idx, 'kanadi', { near, coords: (_k, id) => spot[id as keyof typeof spot] }).map((r) => r.id);
    expect(res).toEqual(['exact-far', 'prefix-far', 'variant-near']);
  });

  test('a typo still finds the stop, but a few shared letters do not', () => {
    expect(found('kankandy')[0]).toBe('stop:kankanady');
    expect(found('bank')).toEqual(['stop:state-bank']);
    expect(found('kanc')).toEqual(['place:hotel-kanchan']);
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

describe('searchPlaces (places.json, #203)', () => {
  const place = (id: string, name: string, kind: string, lat: number, lon: number, more: Partial<NamedPlace> = {}): NamedPlace => ({
    id,
    name,
    kind,
    lat,
    lon,
    nearStopIds: ['balmatta'],
    ...more,
  });
  const places: NamedPlace[] = [
    place('w1567295893', 'shetty lunch home', 'restaurant', 12.87071, 74.84749),
    place('n1', "Shetty's Biryani House", 'restaurant', 12.87624, 74.83342),
    place('n2', 'Maya Lunch Home', 'restaurant', 12.86763, 74.84052),
    place('n3', 'Canara Bank', 'bank', 12.87, 74.84),
    place('n4', 'Canara Bank', 'bank', 12.95, 74.83),
    place('n5', 'Wenlock Hospital', 'hospital', 12.866, 74.838, { kn: 'ವೆನ್ಲಾಕ್ ಆಸ್ಪತ್ರೆ' }),
  ];
  const found = (q: string, near?: { lat: number; lon: number }) => searchPlaces(places, q, { near }).map((r) => r.id);

  test.each(['shetty lunch home', 'shetty lunch', 'Shetty Lunch', 'lunch home shetty'])('"%s" finds Shetty Lunch Home first', (q) => {
    expect(found(q)[0]).toBe('w1567295893');
  });

  test('matches word prefixes, ignoring case and punctuation', () => {
    expect(found('lunch home')).toEqual(['n2', 'w1567295893']);
    expect(found('shettys')).toEqual(expect.arrayContaining(['n1', 'w1567295893']));
    expect(found("shetty's bir")).toEqual(['n1']);
  });

  test('allows one typo in a word of 5 or more letters, never in a shorter one', () => {
    expect(found('shety lunch')[0]).toBe('w1567295893');
    expect(found('wenlok')).toEqual(['n5']);
    expect(found('hospitl')).toEqual(['n5']);
    expect(found('mya')).toEqual([]);
    expect(found('shetty lnch xyz')).toEqual([]);
  });

  test('ranks exact names over prefixes over typos', () => {
    const res = searchPlaces(places, 'maya lunch home');
    expect(res.map((r) => r.id)).toEqual(['n2']);
    expect(res[0]).toMatchObject({ kind: 'place', score: 3 });
    expect(searchPlaces(places, 'maya lunch')[0].score).toBe(2);
    expect(searchPlaces(places, 'mayaa lunch')[0].score).toBe(1);
  });

  test('finds a place by its Kannada name', () => {
    expect(found('ವೆನ್ಲಾಕ್')).toEqual(['n5']);
  });

  test('breaks ties by distance when location is known', () => {
    expect(found('canara bank', { lat: 12.95, lon: 74.83 })).toEqual(['n4', 'n3']);
    expect(found('canara bank', { lat: 12.87, lon: 74.84 })).toEqual(['n3', 'n4']);
  });

  test('merges network and places.json results by tier, network first at equal tier, 20 in all', () => {
    const stops = buildSearchIndex(Array.from({ length: 15 }, (_, i) => ({ kind: 'stop' as const, id: `s${i}`, names: [`Shetty Circle ${i}`] })));
    const many = Array.from({ length: 30 }, (_, i) => place(`p${i}`, `Shetty Stores ${i}`, 'shop', 12.87, 74.84));
    const res = searchAll(stops, many, 'shetty');
    expect(res).toHaveLength(20);
    expect(res.slice(0, 15).every((r) => r.kind === 'stop')).toBe(true);
    expect(res.slice(15).every((r) => r.kind === 'place')).toBe(true);

    const full = buildSearchIndex(Array.from({ length: 25 }, (_, i) => ({ kind: 'stop' as const, id: `s${i}`, names: [`Shetty Circle ${i}`] })));
    expect(searchAll(full, many, 'shetty').map((r) => r.kind)).toEqual(Array(20).fill('stop'));
    expect(searchAll(stops, undefined, 'shetty')).toHaveLength(15);
  });

  test.each([
    ['Omega Hospital', 'hospital'],
    ['Nodu temple', 'temple'],
    ['B.E.M School', 'school'],
  ])('a place named exactly "%s" beats 20 or more fuzzy network hits', (name, word) => {
    const weak = buildSearchIndex(Array.from({ length: 25 }, (_, i) => ({ kind: 'place' as const, id: `l${i}`, names: [`${word} ${i}`] })));
    const target = place('target', name, word, 12.87, 74.84);
    expect(search(weak, name)).toHaveLength(20);
    expect(search(weak, name).every((r) => r.score < 1)).toBe(true);
    const res = searchAll(weak, [...places, target], name);
    expect(res[0]).toMatchObject({ kind: 'place', id: 'target', score: 3 });
    expect(res).toHaveLength(20);
  });

  test('a place matching by prefix beats a fuzzy network hit, but not a network prefix hit', () => {
    const index = buildSearchIndex([
      { kind: 'stop', id: 'fuzzy', names: ['Shettigar Lunch'] },
      { kind: 'stop', id: 'prefix', names: ['Shetty Lunch Corner'] },
    ]);
    expect(searchAll(index, places, 'shetty lunch').map((r) => r.id)).toEqual(['prefix', 'w1567295893', 'fuzzy']);
  });

  test('places.json is precached, so search finds its places offline after the first visit', () => {
    const config = readFileSync('vite.config.ts', 'utf8');
    expect(config).toMatch(/globPatterns: \[[^\]]*json/);
    expect(config).not.toMatch(/globIgnores: \[[^\]]*places/);
  });

  test('answers 10,000 places well within 500 ms', () => {
    const words = ['hotel', 'lunch', 'home', 'bank', 'store', 'medical', 'school', 'temple', 'church', 'bakery'];
    const many = Array.from({ length: 10000 }, (_, i) => place(`n${i}`, `${words[i % 10]} ${words[(i * 7) % 10]} ${i}`, 'shop', 12.8 + i / 1e5, 74.84));
    const near = { lat: 12.87, lon: 74.84 };
    for (const q of ['h', 'hotel lunch', 'hotl', 'medicl school', 'x']) {
      searchPlaces(many, q, { near });
      const start = performance.now();
      searchPlaces(many, q, { near });
      expect(performance.now() - start, q).toBeLessThan(500);
    }
  });
});

describe('exact stop names on the real network (#217)', () => {
  const network = JSON.parse(readFileSync('public/data/network.json', 'utf8')) as {
    stops: { id: string; name: { en: string }; lat: number; lon: number }[];
    searchIndex: SearchIndex;
  };
  const { places } = JSON.parse(readFileSync('public/data/places.json', 'utf8')) as { places: NamedPlace[] };
  const stopAt = new Map(network.stops.map((s) => [s.id, s]));
  const near = stopAt.get('kandathpalli')!;
  const coords = (kind: SearchKind, id: string) => (kind === 'stop' ? stopAt.get(id) : undefined);
  const firstStop = (q: string) => searchAll(network.searchIndex, places, q, { near, coords }).find((r) => r.kind === 'stop')?.id;

  test.each(['kankanady', 'Kankanady', 'kankanadi'])('"%s" puts Kankanady first, ahead of nearer Kandathpalli', (q) => {
    expect(firstStop(q)).toBe('kankanady');
  });

  test("every stop's English name puts that stop first among stops", () => {
    const misses = network.stops.filter((s) => firstStop(s.name.en) !== s.id).map((s) => `${s.name.en} → ${firstStop(s.name.en)}`);
    expect(misses).toEqual([]);
  });
});
