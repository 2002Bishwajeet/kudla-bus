import { describe, expect, test } from 'vitest';
import type { SlimElement } from '../../scripts/fetch-raw';
import { createMatcher, makeKey, type Match } from '../../scripts/data/match';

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
  node(9, 12.7924, 74.855, { name: 'Ullal', public_transport: 'platform', train: 'yes' }), // railway platform without a railway tag
  node(10, 12.8181, 74.8459, { name: 'Ullal', place: 'town' }),
  node(11, 12.8797, 74.8404, { name: 'Empire Mall', shop: 'mall' }),
  node(12, 12.7923655, 74.8548862, { name: 'Ullal', railway: 'station' }),
  node(13, 12.79245, 74.8552, { name: 'Ullal', public_transport: 'platform' }), // untagged, ~35 m from the station
  node(14, 12.88, 74.86, { name: 'Bendoor', public_transport: 'platform' }), // untagged, no station near: a bus stop
];

const matcher = createMatcher(elements, { kankanady: 'kankanadi', 'urva stores': 'urwa store' }, []);
const match = (name: string) => matcher.match(matcher.key(name));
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
});

describe('createMatcher', () => {
  test('exact match on OSM stop names, merging same-name stops within 150 m into their centroid', () => {
    const m = match('Jyothi');
    expect(m).toMatchObject({ kind: 'matched', tier: 'exact stop' });
    expect(ids(m)).toEqual([3, 4]);
    if (m.kind === 'matched') {
      expect(m.lat).toBeCloseTo(12.87325, 5);
      expect(m.lon).toBeCloseTo(74.84825, 5);
    }
  });

  test('flags same-name stops more than 150 m apart as ambiguous', () => {
    expect(match('Milagres')).toMatchObject({ kind: 'ambiguous', tier: 'exact stop' });
  });

  test('an exact place name beats a fuzzy stop name', () => {
    expect(match('Padil')).toMatchObject({ kind: 'matched', tier: 'exact place' });
    expect(ids(match('Padil'))).toEqual([2]);
  });

  test('falls back to Jaro-Winkler ≥ 0.92 on stops, then places', () => {
    expect(match('Jyoti')).toMatchObject({ kind: 'matched', tier: 'fuzzy stop' });
    expect(ids(match('Jyoti'))).toEqual([3, 4]);
    expect(match('Kankanadi')).toMatchObject({ kind: 'matched', tier: 'exact place' }); // via the alias on both sides
    expect(match('Kankanad')).toMatchObject({ kind: 'matched', tier: 'fuzzy place' });
  });

  test('matches landmarks exactly, never fuzzily', () => {
    expect(match('Empire Mall')).toMatchObject({ kind: 'matched', tier: 'exact landmark' });
    expect(match('Kadri Market')).toEqual({ kind: 'unmatched' });
  });

  test('ignores railway platforms named after the town: tagged train=yes, or untagged next to a railway=station', () => {
    expect(ids(match('Ullal'))).toEqual([10]);
  });

  test('an untagged platform away from any railway station is a bus stop', () => {
    expect(match('Bendoor')).toMatchObject({ kind: 'matched', tier: 'exact stop' });
    expect(ids(match('Bendoor'))).toEqual([14]);
  });

  test('data/manual/stops.json overrides every OSM match', () => {
    const manual = createMatcher(elements, {}, [{ name: 'Jyothi Circle', lat: 12.9, lon: 74.9 }]);
    expect(manual.match(manual.key('Jyothi'))).toMatchObject({ kind: 'matched', tier: 'manual', lat: 12.9, lon: 74.9, elements: [] });
  });
});
