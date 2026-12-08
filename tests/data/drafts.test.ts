import { describe, expect, test } from 'vitest';
import { sourceDrafts } from '../../scripts/data/drafts';
import { makeKey } from '../../scripts/data/match';
import type { CsvRoute, WikiRoute } from '../../scripts/data/parse';
import type { MbusSnapshot } from '../../scripts/fetch-mangalurubus';

const key = makeKey({});
const snapshot = (routes: [string, string[]][]): MbusSnapshot => ({
  places: Array.from(new Set(routes.flatMap(([, stops]) => stops)), (name) => ({ id: name, name, slug: name })),
  routes: routes.map(([name, placeIds]) => ({ id: `r-${name}`, name, foundBy: '/all-routes', local: true, govt: false, express: false, direction: 'both', placeIds })),
});
const csvRoute = (id: string, busNumber: string, stops: string[]): CsvRoute => ({ id, busNumber, description: `${stops[0]} to ${stops[stops.length - 1]}`, stops });
const compare = (wiki: WikiRoute[], csv: CsvRoute[], routes: [string, string[]][]) => sourceDrafts(wiki, csv, snapshot(routes), key).comparison;

const talapady = ['State Bank', 'Balmatta', 'Jyothi', 'Kankanady', 'Pumpwell', 'Thokkottu', 'Kotekar', 'Beeri', 'Talapady'];
const mb42 = talapady;
const mb43 = [...talapady, 'Kinya'];
const mb1 = ['Car Street', 'Mannagudda', 'Ladyhill', 'Chilimbi', 'Urwa Store', 'Kavoor', 'MCF colony', 'Kunjathbail'];
const mb17 = ['State Bank', 'K.S. Rao Road', 'PVS', 'Lalbagh', 'KSRTC Bus Stand', 'Kuntikana', 'Konchadi', 'Kavoor', 'Maravoor', 'Kunjathbail'];

describe('pairing a Wikipedia or CSV route with the best MangaluruBus route', () => {
  test('43B pairs with MangaluruBus 43, which shares its ends, not 42, which only shares its stops', () => {
    const wiki: WikiRoute = { number: '43B', oldNumber: '43B', start: 'State Bank', end: 'Talapady Kinya', via: ['Kankanadi', 'Moger', 'Thokkottu'], headwayText: 'Every hour', headwayMin: 60 };
    const row124 = csvRoute('124', '43B', ['State Bank', 'Balmatta', 'Jyothi', 'Kankanady', 'Pumpwell', 'Thokottu', 'Kotekar', 'Beeri', 'Talapady', 'Kinya']);
    expect(compare([wiki], [row124], [['42', mb42], ['43', mb43]]).differ).toEqual([
      { mbus: '43: State Bank → Kinya', other: '43B (Wikipedia 43B, old 43B + CSV row 124): State Bank → Kinya', differs: 'number' },
    ]);
  });

  test('13S pairs with MangaluruBus 17, which shares its ends, not 1, which only shares its stops', () => {
    const wiki: WikiRoute = { number: '1', oldNumber: '13S', start: 'State Bank', end: 'KUNJATHBAIL', via: ['Carstreet', 'Urwa'], headwayText: 'Every hour', headwayMin: 60 };
    expect(compare([wiki], [], [['1', mb1], ['17', mb17]]).differ).toEqual([
      { mbus: '17: State Bank → Kunjathbail', other: '13S (Wikipedia 1, old 13S): State Bank → KUNJATHBAIL', differs: 'number' },
    ]);
  });

  test('pairs Wikipedia 43 (State Bank → Talapady) with MangaluruBus 42, but its frequency stays with bus 43', () => {
    const wiki: WikiRoute = { number: '49', oldNumber: '43', start: 'State Bank', end: 'Talapady', via: ['Kankanadi', 'Thokkottu'], headwayText: 'Every 15 mins', headwayMin: 15 };
    const { drafts, comparison } = sourceDrafts([wiki], [], snapshot([['42', mb42], ['43', mb43]]), key);
    expect(comparison.differ.map((x) => x.mbus)).toEqual(['42: State Bank → Talapady']);
    expect(drafts.map((x) => [x.number, x.headwayText, x.searchNumbers])).toEqual([
      ['42', 'Unknown', []],
      ['43', 'Every 15 mins', ['49']],
    ]);
  });

  test('prefers the route with more stops in order, then the one with the same number', () => {
    const shorter = mb42.slice(0, 8);
    const row = csvRoute('9', '43', [...talapady, 'Kinya Cross']);
    expect(compare([], [row], [['42A', shorter], ['42', mb42]]).differ[0].mbus).toBe('42: State Bank → Talapady');
    expect(compare([], [row], [['42', mb42], ['43', mb42]]).differ).toEqual([{ mbus: '43: State Bank → Talapady', other: '43 (CSV row 9): State Bank → Kinya Cross', differs: 'ends' }]);
  });
});

describe('a route with 70% of its stops in a MangaluruBus route’s order is that route', () => {
  const kept = (stops: string[], mb: string[]) => compare([], [csvRoute('9', '9X', stops)], [['42', mb]]).kept;

  test('9 of 10 stops in order, different ends: merged', () => {
    expect(kept([...talapady, 'Kinya Cross'], mb42)).toEqual([]);
  });

  test('the same, with MangaluruBus listing the route the other way round: merged', () => {
    expect(kept([...talapady, 'Kinya Cross'], [...mb42].reverse())).toEqual([]);
  });

  test('exactly 7 of 10 in order: merged', () => {
    expect(kept([...talapady.slice(0, 7), 'Ullal', 'Someshwar', 'Kinya Cross'], mb42)).toEqual([]);
  });

  test('the same stops out of order: kept apart', () => {
    const scrambled = ['Kodialbail', ...talapady.slice(5), ...talapady.slice(0, 5), 'Kinya Cross'];
    expect(kept([...talapady, 'Kinya Cross'], scrambled)).toEqual(['9X (CSV row 9): State Bank → Kinya Cross']);
  });
});
