import { describe, expect, it } from 'vitest';
import { filterRoutes } from '../src/routes-filter';
import type { Stop } from '../src/types';
import { route } from './fixtures/toy-network';

const stop = (id: string, name: Stop['name'], aliases: string[] = []): Stop => ({ id, name, lat: 0, lon: 0, aliases });

const stops = [
  stop('kadri', { en: 'Kadri Temple', kn: 'ಕದ್ರಿ ದೇವಸ್ಥಾನ', hi: 'कद्री मंदिर' }),
  stop('kmc', { en: 'Attavar' }, ['KMC Hospital']),
  stop('mile', { en: '4th Mile' }),
  stop('state-bank', { en: 'State Bank' }),
];
const stopById = new Map(stops.map((s) => [s.id, s]));

const routes = [
  route('r10', '10', ['state-bank', 'mile']),
  route('r45f', '45F', ['state-bank', 'kadri']),
  route('r2', '2', ['state-bank', 'kmc']),
  route('r4', '4', ['state-bank', 'kadri']),
  route('r1a', '1A', ['state-bank', 'kmc']),
];
const numbers = (q: string) => filterRoutes(routes, stopById, q).map((r) => r.number);

describe('filterRoutes', () => {
  it('lists every route by number, numerically, for an empty query', () => {
    expect(numbers('')).toEqual(['1A', '2', '4', '10', '45F']);
    expect(numbers('  ')).toEqual(['1A', '2', '4', '10', '45F']);
  });

  it('puts routes whose number starts with the query before routes through a matching stop', () => {
    expect(numbers('4')).toEqual(['4', '45F', '10']);
    expect(numbers('45f')).toEqual(['45F']);
  });

  it('matches a stop name at the start of any word', () => {
    expect(numbers('temple')).toEqual(['4', '45F']);
    expect(numbers('emple')).toEqual([]);
  });

  it('matches Kannada and Hindi stop names', () => {
    expect(numbers('ಕದ್ರಿ')).toEqual(['4', '45F']);
    expect(numbers('मंदिर')).toEqual(['4', '45F']);
  });

  it('matches stop aliases', () => {
    expect(numbers('kmc')).toEqual(['1A', '2']);
    expect(numbers('hosp')).toEqual(['1A', '2']);
  });

  it('ignores case and punctuation', () => {
    expect(numbers('STATE-BANK')).toEqual(['1A', '2', '4', '10', '45F']);
  });
});
