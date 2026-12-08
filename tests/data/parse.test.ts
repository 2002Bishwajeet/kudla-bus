import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseCsv, parseHeadway, parseWikipedia } from '../../scripts/data/parse';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/data/${name}`, import.meta.url), 'utf8');

describe('parseHeadway', () => {
  test.each([
    ['Every 10 mins', 10],
    ['Every 15 mins', 15],
    ['Every 20 mins', 20],
    ['Every 30 mins', 30],
    ['Half an hour', 30],
    ['Every hour', 60],
    ['Every 1 hour', 60],
    ['Every 2 hour', 120],
  ])('%s → %i min', (text, min) => expect(parseHeadway(text)).toBe(min));

  test.each(['Irregular', '9am 12pm 5pm', ''])('%j has no headway', (text) => expect(parseHeadway(text)).toBeUndefined());
});

describe('parseWikipedia', () => {
  const routes = parseWikipedia(fixture('wikipedia.html'));

  test('reads every row of the wikitable, not the ambox table before it', () => {
    expect(routes.map((r) => r.number)).toEqual(['1A', '12', '37A', '43A']);
  });

  test('strips links and whitespace from cells', () => {
    expect(routes[2]).toMatchObject({ number: '37A', start: 'State Bank', end: 'Katipalla Kaikamba', oldNumber: '45C' });
  });

  test('carries a rowspan cell down to the rows it spans', () => {
    expect(routes[0].via).toEqual(['Carstreet', 'Urwa']);
    expect(routes[1].via).toEqual(['Carstreet', 'Urwa']);
    expect(routes[2].via).toEqual(['Carstreet', 'Urwa']);
  });

  test('splits via points on commas and keeps the first of "a/b" alternatives', () => {
    expect(routes[3].via).toEqual(['Jyoti', 'K P T', 'Yeyyadi']);
  });

  test('keeps the published frequency text and derives headwayMin', () => {
    expect(routes[0]).toMatchObject({ headwayText: 'Every 15 mins', headwayMin: 15 });
    expect(routes[1]).toMatchObject({ headwayText: 'Every hour', headwayMin: 60 });
    expect(routes[2].headwayText).toBe('Irregular');
    expect(routes[2].headwayMin).toBeUndefined();
  });

  test('leaves oldNumber out when the cell is empty', () => {
    expect(routes[3].oldNumber).toBeUndefined();
  });

  test('throws when the route table is missing', () => {
    expect(() => parseWikipedia('<p>no table</p>')).toThrow(/wikitable/);
  });
});

describe('parseCsv', () => {
  const routes = parseCsv(fixture('bus-data.csv'));

  test('reads id, bus number, description and ;-separated stops, skipping blank lines', () => {
    expect(routes.map((r) => r.id)).toEqual(['1', '36', '100', '118', '145']);
    expect(routes[0]).toEqual({
      id: '1',
      busNumber: '1',
      description: 'State Bank to Kunjathbail',
      stops: ['State Bank', 'Car Street', 'Mannagudda', 'Ladyhill', 'Kunjathbail'],
    });
  });

  test('removes spaces inside bus numbers and trims empty stops', () => {
    expect(routes[3]).toMatchObject({ busNumber: '31B', stops: ['State Bank', 'Car Street', 'Dambel'] });
  });

  test('throws on an unexpected header', () => {
    expect(() => parseCsv('id,number,stops\n1,1,A;B\n')).toThrow(/header/);
  });
});
