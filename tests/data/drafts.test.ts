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
const toTalapady = { start: 'State Bank', end: 'Talapady', via: ['Kankanadi', 'Thokkottu'] };
const wiki48: WikiRoute = { number: '48', oldNumber: '42', ...toTalapady, headwayText: 'Every 10 mins', headwayMin: 10 };
const wiki49: WikiRoute = { number: '49', oldNumber: '43', ...toTalapady, headwayText: 'Every 15 mins', headwayMin: 15 };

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

  test('pairs Wikipedia 49, old 43 (State Bank → Talapady) with MangaluruBus 42, which takes its frequency; 49 stays searchable on bus 43', () => {
    const { drafts, comparison } = sourceDrafts([wiki49], [], snapshot([['42', mb42], ['43', mb43]]), key);
    expect(comparison.differ.map((x) => x.mbus)).toEqual(['42: State Bank → Talapady']);
    expect(drafts.map((x) => [x.number, x.headwayText, x.searchNumbers])).toEqual([
      ['42', 'Every 15 mins', []],
      ['43', 'Unknown', ['49']],
    ]);
  });

  test('Wikipedia 49 stays searchable on bus 43 when 48 gives 42 its frequency', () => {
    const { drafts } = sourceDrafts([wiki48, wiki49], [], snapshot([['42', mb42], ['43', mb43]]), key);
    expect(drafts.map((x) => [x.number, x.headwayText, x.searchNumbers])).toEqual([
      ['42', 'Every 10 mins', ['48']],
      ['43', 'Unknown', ['49']],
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

describe('a Wikipedia frequency goes to the route the row is, not the route with its number (#141)', () => {
  const frequencies = (wiki: WikiRoute[], routes: [string, string[]][]) => {
    const { drafts, unusedFrequencies } = sourceDrafts(wiki, [], snapshot(routes), key);
    return { drafts: drafts.map((d) => [d.number, d.headwayText, d.byNumber?.headwayText]), unused: unusedFrequencies };
  };

  test('Wikipedia 48 and 49 are both bus 42 by route: 42 takes 48’s, old number 42 breaking the tie, and 43 to Kinya none', () => {
    expect(frequencies([wiki48, wiki49], [['42', mb42], ['43', mb43]])).toEqual({
      drafts: [
        ['42', 'Every 10 mins', undefined],
        ['43', 'Unknown', 'Every 15 mins'],
      ],
      unused: [
        {
          row: '43 (Wikipedia 49, old 43): State Bank → Talapady',
          frequency: 'Every 15 mins',
          why: '42 (State Bank → Talapady) matches 42 (Wikipedia 48, old 42) better',
        },
      ],
    });
  });

  const viaKavoor = ['State Bank', 'Konchady', 'Kavoor', 'Airport', 'Bajpe'];
  const viaVamanjoor = ['State Bank', 'Kudupu', 'Vamanjoor', 'Kaikamba', 'Bajpe'];
  const toBajpe = (oldNumber: string, via: string[], headwayText: string, headwayMin?: number): WikiRoute => ({
    number: `W${oldNumber}`,
    oldNumber,
    start: 'State Bank',
    end: 'Bajpe',
    via,
    headwayText,
    ...(headwayMin ? { headwayMin } : {}),
  });

  test('two routes with the same ends take the frequency of the row with their stops, even when the old numbers say otherwise', () => {
    const wiki = [toBajpe('22', viaKavoor.slice(1, -1), 'Every 30 mins', 30), toBajpe('47', viaVamanjoor.slice(1, -1), 'Irregular')];
    expect(frequencies(wiki, [['47', viaKavoor], ['22', viaVamanjoor]])).toEqual({
      drafts: [
        ['47', 'Every 30 mins', 'Irregular'],
        ['22', 'Irregular', 'Every 30 mins'],
      ],
      unused: [],
    });
  });

  test('with only the ends to go by and no number to break the tie, neither route takes either frequency, and both rows are reported', () => {
    const wiki = [toBajpe('9X', [], 'Every 30 mins', 30), toBajpe('9Y', [], 'Every hour', 60)];
    const { drafts, unused } = frequencies(wiki, [['47', viaKavoor], ['22', viaVamanjoor]]);
    expect(drafts).toEqual([
      ['47', 'Unknown', undefined],
      ['22', 'Unknown', undefined],
    ]);
    expect(unused.map((u) => u.why)).toEqual([
      'matches 47 (State Bank → Bajpe) and 22 (State Bank → Bajpe) equally',
      'matches 47 (State Bank → Bajpe) and 22 (State Bank → Bajpe) equally',
    ]);
  });

  test('a row that is no route, under the number of another, is reported', () => {
    const wiki: WikiRoute = { number: '60', oldNumber: '42', start: 'Gorigudda', end: 'Akashbhavana', via: [], headwayText: 'Every hour', headwayMin: 60 };
    expect(frequencies([wiki], [['42', mb42]]).unused).toEqual([
      { row: '42 (Wikipedia 60, old 42): Gorigudda → Akashbhavana', frequency: 'Every hour', why: 'left out: its number is MangaluruBus 42 (State Bank → Talapady)' },
    ]);
  });

  test('rows that tie for a route give it a frequency only when they agree', () => {
    const twin = (number: string, headwayText: string): WikiRoute => ({ ...toTalapady, number, oldNumber: '42X', headwayText });
    expect(frequencies([twin('48', 'Every hour'), twin('48A', 'Every hour')], [['42', mb42]]).drafts).toEqual([['42', 'Every hour', 'Unknown']]);
    expect(frequencies([twin('48', 'Every hour'), twin('48A', 'Irregular')], [['42', mb42]]).drafts).toEqual([['42', 'Unknown', undefined]]);
  });
});
