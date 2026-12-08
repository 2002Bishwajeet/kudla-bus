import { describe, expect, test } from 'vitest';
import { plan, type TripOption } from '../src/routing/plan';
import type { Network, Route } from '../src/types';
import { route, toyNetwork } from './fixtures/toy-network';

const s = (stopId: string) => ({ stopId });
const ksrtc = (r: Route): Route => ({ ...r, operator: 'ksrtc' });

// Route 2 (c─e─f) run by KSRTC.
const ksrtc2: Network = { ...toyNetwork, routes: toyNetwork.routes.map((r) => (r.id === 'r2' ? ksrtc(r) : r)) };
// A KSRTC shortcut straight from a to i, beside the private 1 → 2 → 3 trip.
const shortcut: Network = { ...toyNetwork, routes: [...toyNetwork.routes, ksrtc(route('k1', 'K1', ['a', 'i'], 10))] };

const numbers = (network: Network) => (o: TripOption) =>
  o.legs.flatMap((l) => (l.kind === 'ride' ? [network.routes.find((r) => r.id === l.routeId)!.number] : []));

describe('plan with an operator filter', () => {
  test('a trip only possible via a KSRTC route disappears under Private', () => {
    expect(plan(ksrtc2, s('a'), s('f')).map(numbers(ksrtc2))).toEqual([['1', '2']]);
    expect(plan(ksrtc2, s('a'), s('f'), 'private')).toEqual([]);
    expect(plan(ksrtc2, s('e'), s('i'), 'private')).toEqual([]);
  });

  test('KSRTC uses only KSRTC routes', () => {
    expect(plan(ksrtc2, s('c'), s('f'), 'ksrtc').map(numbers(ksrtc2))).toEqual([['2']]);
    expect(plan(ksrtc2, s('a'), s('d'), 'ksrtc')).toEqual([]);
  });

  test('the filter applies inside the search: a two-change Private trip is found behind a direct KSRTC one', () => {
    expect(plan(shortcut, s('a'), s('i')).map(numbers(shortcut))).toEqual([['K1']]);
    expect(plan(shortcut, s('a'), s('i'), 'private').map(numbers(shortcut))).toEqual([['1', '2', '3']]);
  });

  test('no operator means every route', () => {
    expect(plan(ksrtc2, s('a'), s('d')).map(numbers(ksrtc2))).toEqual([['1'], ['5']]);
    expect(plan(ksrtc2, s('a'), s('d'), 'private').map(numbers(ksrtc2))).toEqual([['1'], ['5']]);
  });
});
