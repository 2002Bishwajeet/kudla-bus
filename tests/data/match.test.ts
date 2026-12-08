import { describe, expect, test } from 'vitest';
import type { SlimElement } from '../../scripts/fetch-raw';
import { createMatcher, makeKey, type ManualStop, type Match } from '../../scripts/data/match';

const node = (id: number, lat: number, lon: number, tags: Record<string, string>): SlimElement => ({ type: 'node', id, lat, lon, tags });

const elements: SlimElement[] = [
  node(1, 12.78, 74.9455, { name: 'Padi', highway: 'bus_stop' }),
  node(2, 12.8722, 74.8868, { name: 'Padil', place: 'suburb' }),
  node(3, 12.873, 74.848, { name: 'Jyothi', highway: 'bus_stop' }),
  node(4, 12.8735, 74.8485, { name: 'Jyothi Bus Stop', highway: 'bus_stop', public_transport: 'platform', bus: 'yes' }), // ~75 m away
  node(5, 12.8677, 74.8434, { name: 'Milagres Bus stop', highway: 'bus_stop' }),
  node(6, 12.8693, 74.8443, { name: 'Milagres Bus Stop', highway: 'bus_stop' }), // ~205 m away
  node(7, 12.8646, 74.86, { name: 'Kankanady', 'name:kn': 'ಕಂಕನಾಡಿ', place: 'suburb' }),
  node(8, 12.8891, 74.8562, { name: 'Kadri Park', leisure: 'park' }),
  node(9, 12.7924, 74.855, { name: 'Ullal', public_transport: 'platform', train: 'yes' }), // railway platform tagged train=yes
  node(10, 12.8181, 74.8459, { name: 'Ullal', place: 'town' }),
  node(11, 12.8797, 74.8404, { name: 'Empire Mall', shop: 'mall' }),
  node(12, 12.7923655, 74.8548862, { name: 'Ullal', railway: 'station' }),
  node(13, 12.79245, 74.8552, { name: 'Ullal', public_transport: 'platform' }), // untagged, ~35 m from the station
  node(14, 12.88, 74.86, { name: 'Bendoor', public_transport: 'platform' }), // untagged, no station near: a bus stop
];

const matcher = createMatcher(elements, { kankanady: 'kankanadi', 'urva stores': 'urwa store' }, []);
const match = (name: string) => matcher.match(matcher.key(name), [name]);
const ids = (m: Match) => (m.kind === 'unmatched' ? [] : m.elements.map((e) => e.id));

describe('makeKey', () => {
  const key = makeKey({ kankanady: 'kankanadi', 'urva stores': 'urwa store', urva: 'urwa' });

  test('normalises, then applies aliases to whole words', () => {
    expect(key('Kankanady Circle')).toBe('kankanadi');
    expect(key('Kankanady Railway Station')).toBe('kankanadi railway station');
    expect(key('Kankanadyx')).toBe('kankanadyx');
  });

  test('applies the longest alias first', () => {
    expect(key('Urva Stores')).toBe('urwa store');
    expect(key('Urva Market')).toBe('urwa market');
  });

  test('joins initials, so K.S. Rao Road and KS Rao Road are one name', () => {
    expect(key('K.S. Rao Road')).toBe('ks rao road');
    expect(key('KS Rao Road')).toBe('ks rao road');
    expect(key('K P T')).toBe('kpt');
    expect(key('Adyar L. Jetty')).toBe('adyar l jetty');
  });
});

describe('createMatcher', () => {
  test('exact match on OSM stop names, merging same-name stops within 150 m into their centroid', () => {
    const m = match('Jyothi');
    expect(m).toMatchObject({ kind: 'matched', tier: 'bus stop', approx: false });
    expect(ids(m)).toEqual([3, 4]);
    if (m.kind === 'matched') {
      expect(m.lat).toBeCloseTo(12.87325, 5);
      expect(m.lon).toBeCloseTo(74.84825, 5);
    }
  });

  test('flags same-name stops more than 150 m apart as ambiguous', () => {
    expect(match('Milagres')).toMatchObject({ kind: 'ambiguous', tier: 'bus stop' });
  });

  test('an exact place name beats a fuzzy stop name', () => {
    expect(match('Padil')).toMatchObject({ kind: 'matched', tier: 'place' });
    expect(ids(match('Padil'))).toEqual([2]);
  });

  test('falls back to Jaro-Winkler ≥ 0.92 on stops, then places', () => {
    expect(match('Jyoti')).toMatchObject({ kind: 'matched', tier: 'fuzzy stop' });
    expect(ids(match('Jyoti'))).toEqual([3, 4]);
    expect(match('Kankanadi')).toMatchObject({ kind: 'matched', tier: 'place' }); // via the alias on both sides
    expect(match('Kankanad')).toMatchObject({ kind: 'matched', tier: 'fuzzy place' });
  });

  test('matches landmarks exactly, never fuzzily', () => {
    expect(match('Empire Mall')).toMatchObject({ kind: 'matched', tier: 'junction/landmark' });
    expect(match('Kadri Market')).toEqual({ kind: 'unmatched' });
  });

  test('ignores railway platforms named after the town: tagged train=yes, or untagged next to a railway=station', () => {
    expect(ids(match('Ullal'))).toEqual([10]);
  });

  test('an untagged platform away from any railway station is a bus stop', () => {
    expect(match('Bendoor')).toMatchObject({ kind: 'matched', tier: 'platform' });
    expect(ids(match('Bendoor'))).toEqual([14]);
  });

  test('data/manual/stops.json overrides every OSM match', () => {
    const manual = createMatcher(elements, {}, [{ name: 'Jyothi Circle', lat: 12.9, lon: 74.9, source: 'osm node 1' }]);
    expect(manual.match(manual.key('Jyothi'))).toMatchObject({ kind: 'matched', tier: 'manual', lat: 12.9, lon: 74.9, elements: [] });
  });

  describe('a MangaluruBus bus stop', () => {
    const mbus = [{ name: 'Jyothi', lat: 12.874, lon: 74.849, source: 'mangaluru-bus.in/location/jyothi', exact: true as const }];
    const pin = { name: 'Jyothi', lat: 12.9, lon: 74.9, source: 'osm node 1' };
    const tier = (manual: ManualStop[]) => {
      const m = createMatcher(elements, {}, manual, mbus);
      return m.match(m.key('Jyothi'));
    };

    test('beats every OSM tier, exactly', () => {
      expect(tier([])).toMatchObject({ kind: 'matched', tier: 'MangaluruBus', approx: false, lat: 12.874, lon: 74.849, elements: [] });
    });

    test('beats a manual pin not marked exact, and loses to one that is', () => {
      expect(tier([pin])).toMatchObject({ tier: 'MangaluruBus', lat: 12.874 });
      expect(tier([{ ...pin, exact: true }])).toMatchObject({ tier: 'manual', lat: 12.9 });
    });
  });

  test('a manual pin also locates its name with Cross, Market or Bus Stand, approximately', () => {
    const manual = createMatcher(elements, {}, [{ name: 'Jeppu', lat: 12.85, lon: 74.85, source: 'osm way 1' }]);
    const m = manual.match(manual.key('Jeppu Market'), ['Jeppu Market']);
    expect(m).toMatchObject({ kind: 'matched', tier: 'manual', approx: true, lat: 12.85, lon: 74.85 });
    if (m.kind === 'matched') expect(m.manual?.name).toBe('Jeppu');
  });
});

describe('matching tiers', () => {
  const ladyhill = [
    node(21, 12.888, 74.835, { name: 'Ladyhill', highway: 'bus_stop' }),
    node(22, 12.8884, 74.835, { name: 'Ladyhill', public_transport: 'platform', bus: 'yes' }),
    node(23, 12.8888, 74.835, { name: 'Ladyhill Circle', junction: 'roundabout' }),
    node(24, 12.8892, 74.835, { name: 'Ladyhill', place: 'neighbourhood' }),
  ];
  const tierOf = (els: SlimElement[]) => {
    const m = createMatcher(els, {}, []);
    return m.match(m.key('Ladyhill'));
  };

  test('tries bus stops, then platforms, then junctions and landmarks, then places', () => {
    expect(tierOf(ladyhill)).toMatchObject({ kind: 'matched', tier: 'bus stop', approx: false });
    expect(tierOf(ladyhill.slice(1))).toMatchObject({ kind: 'matched', tier: 'platform', approx: false });
    expect(tierOf(ladyhill.slice(2))).toMatchObject({ kind: 'matched', tier: 'junction/landmark', approx: true });
    expect(tierOf(ladyhill.slice(3))).toMatchObject({ kind: 'matched', tier: 'place', approx: true });
  });

  const areas = createMatcher(
    [
      node(31, 12.9, 74.83, { name: 'Bajal', place: 'suburb' }),
      node(32, 12.905, 74.83, { name: 'Bajal', place: 'neighbourhood' }),
      node(33, 12.88, 74.86, { name: 'Konaje', place: 'village' }),
      node(34, 12.9, 74.86, { name: 'Konaje', place: 'hamlet' }),
      node(35, 12.86, 74.85, { name: 'Kodikal', place: 'suburb' }),
      node(36, 12.89, 74.82, { name: 'Urwa Market Bus Stop', highway: 'bus_stop' }),
      node(37, 12.892, 74.82, { name: 'Urwa', place: 'suburb' }),
      node(38, 12.95, 74.81, { name: 'Surathkal', railway: 'station' }),
      node(39, 12.7924, 74.855, { name: 'Ullal', railway: 'station' }),
      node(40, 12.8181, 74.8459, { name: 'Ullal', place: 'town' }), // 3 km from the station
    ],
    {},
    [],
  );
  const area = (name: string) => areas.match(areas.key(name), [name]);

  test('merges same-name places within 1.5 km into their centroid and flags them farther apart', () => {
    const bajal = area('Bajal');
    expect(bajal).toMatchObject({ kind: 'matched', tier: 'place' });
    if (bajal.kind === 'matched') expect(bajal.lat).toBeCloseTo(12.9025, 5);
    expect(area('Konaje')).toMatchObject({ kind: 'ambiguous', tier: 'place' });
  });

  test('never matches a name ending in Market, Circle, Cross, Junction or Stand to a place', () => {
    for (const name of ['Kodikal Cross', 'Kodikal Bus Stand', 'Kodikal Junction', 'Bajal Circle', 'Bajal Cross Market']) expect(area(name), name).toEqual({ kind: 'unmatched' });
  });

  test('matches a name ending in Cross, Market or Bus Stand to a stop of its bare name only through a manual pin', () => {
    const stops = [node(41, 12.865, 74.843, { name: 'Hampankatta', highway: 'bus_stop' }), node(42, 12.86, 74.85, { name: 'Kodikal Cross', highway: 'bus_stop' })];
    const using = (pins: ManualStop[]) => {
      const m = createMatcher(stops, {}, pins);
      return (name: string) => m.match(m.key(name), [name]);
    };
    const names = ['Hampankatta Cross', 'Hampankatta Market', 'Hampankatta Bus Stand'];
    for (const name of names) expect(using([])(name), name).toEqual({ kind: 'unmatched' });
    for (const name of ['Padi Cross', 'Padi Market', 'Padi Bus Stand']) expect(match(name), name).toEqual({ kind: 'unmatched' });
    const pinned = using([{ name: 'Hampankatta', lat: 12.866, lon: 74.844, source: 'osm node 41' }]);
    for (const name of names) expect(pinned(name), name).toMatchObject({ kind: 'matched', tier: 'manual', approx: true, lat: 12.866 });
    expect(using([])('Kodical Cross')).toMatchObject({ kind: 'matched', tier: 'fuzzy stop' });
  });

  test('drops Circle and Junction from the key, so they match the stop of the bare name exactly', () => {
    expect(match('Padi Circle')).toMatchObject({ kind: 'matched', tier: 'bus stop' });
    expect(match('Padi Junction')).toMatchObject({ kind: 'matched', tier: 'bus stop' });
  });

  test('matches a name ending in a facility word to a feature that carries the whole name', () => {
    expect(area('Urwa Market')).toMatchObject({ kind: 'matched', tier: 'bus stop', approx: false });
    expect(ids(area('Urwa Market'))).toEqual([36]);
  });

  test('matches a place when some spelling of the name has no facility word', () => {
    expect(areas.match(areas.key('Bajal'), ['Bajal Circle', 'Bajal'])).toMatchObject({ kind: 'matched', tier: 'place' });
  });

  test('uses a railway station only when no place has the name', () => {
    expect(area('Ullal')).toMatchObject({ kind: 'matched', tier: 'place', approx: true });
    expect(ids(area('Ullal'))).toEqual([40]);
    expect(area('Surathkal')).toMatchObject({ kind: 'matched', tier: 'railway station', approx: true });
  });
});
