import { describe, expect, it } from 'vitest';
import { byConfirmed, isUnconfirmed, mostlyApprox, viaStops } from '../src/route-labels';
import type { Stop } from '../src/types';
import { route } from './fixtures/toy-network';

describe('viaStops', () => {
  it('names a stop only this route calls at, nearest its middle, when another route shares both ends (#136)', () => {
    const via = viaStops([
      route('1b', '1B', ['state-bank', 'hampankatta', 'ladyhill', 'urwa', 'kodikal']),
      route('1c', '1C', ['state-bank', 'hampankatta', 'lalbagh', 'kodikal']),
      route('2', '2', ['state-bank', 'kadri']),
    ]);
    expect(via).toEqual(
      new Map([
        ['1b', 'ladyhill'],
        ['1c', 'lalbagh'],
      ]),
    );
  });

  it('says nothing for routes that share only one end, run the other way, or call at the same stops', () => {
    const via = viaStops([
      route('a', 'A', ['state-bank', 'pumpwell', 'kodikal']),
      route('b', 'B', ['kodikal', 'lalbagh', 'state-bank']),
      route('c', 'C', ['state-bank', 'ladyhill', 'bejai']),
      route('d', 'D', ['state-bank', 'kadri', 'bejai']),
      route('e', 'E', ['state-bank', 'kadri', 'bejai']),
    ]);
    expect(via.get('a')).toBeUndefined();
    expect(via.get('b')).toBeUndefined();
    expect(via.get('c')).toBe('ladyhill');
    expect(via.has('d')).toBe(false);
    expect(via.has('e')).toBe(false);
  });
});

describe('mostlyApprox', () => {
  const stop = (id: string, approx?: true): Stop => ({ id, name: { en: id }, lat: 0, lon: 0, aliases: [], approx });
  const stopById = new Map([stop('a'), stop('b', true), stop('c', true), stop('d')].map((s) => [s.id, s]));

  it('is true only when more than half the stops are approximate', () => {
    expect(mostlyApprox(route('r', 'R', ['a', 'b', 'c']), stopById)).toBe(true);
    expect(mostlyApprox(route('r', 'R', ['a', 'b', 'c', 'd']), stopById)).toBe(false);
    expect(mostlyApprox(route('r', 'R', ['a', 'd']), stopById)).toBe(false);
  });
});

describe('byConfirmed (#305)', () => {
  it('splits off the routes only old lists give, keeping each group in its order', () => {
    const old = (id: string, number: string) => ({ ...route(id, number, ['a', 'b']), numberConfidence: 'old' as const });
    const routes = [old('7', '7'), route('2', '2', ['a', 'b']), old('99', '99'), route('14', '14', ['a', 'b'])];
    const { confirmed, unconfirmed } = byConfirmed(routes);
    expect(confirmed.map((r) => r.id)).toEqual(['2', '14']);
    expect(unconfirmed.map((r) => r.id)).toEqual(['7', '99']);
    expect(routes.filter(isUnconfirmed).map((r) => r.id)).toEqual(['7', '99']);
  });
});
