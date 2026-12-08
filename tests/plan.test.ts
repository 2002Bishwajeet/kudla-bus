import { describe, expect, test } from 'vitest';
import { plan, type TripOption } from '../src/routing/plan';
import { prune } from '../src/routing/prune';
import { scoreTrip, walkMin } from '../src/routing/score';
import type { Network, Route, Stop } from '../src/types';
import { ridden, route, stop, toyNetwork } from './fixtures/toy-network';

const s = (stopId: string) => ({ stopId });
const routeIds = (o: TripOption) => o.legs.flatMap((l) => (l.kind === 'ride' ? [l.routeId] : []));
const isWalk = (o: TripOption) => o.legs.every((l) => l.kind === 'walk');
const withExtra = (stops: Stop[], routes: Route[]): Network => ({
  ...toyNetwork,
  stops: [...toyNetwork.stops, ...stops],
  routes: [...toyNetwork.routes, ...routes],
});

describe('walking', () => {
  // n is ~380 m east of a (~495 m walking, ~6.6 min).
  const n = stop('n', 0, 0.35);

  test('a destination 500 m away: Walk first, no bus slower than walking', () => {
    const net = withExtra([n], [route('r8', '8', ['a', 'n', 'b'], 2), route('r9', '9', ['a', 'n'])]);
    const a = toyNetwork.stops[0];
    for (const [from, to] of [
      [s('a'), s('n')],
      [{ lat: a.lat, lon: a.lon }, { lat: n.lat, lon: n.lon }],
    ]) {
      const options = plan(net, from, to);
      const [walk] = options;
      expect(walk.legs).toEqual([{ kind: 'walk', metres: walk.walkMetres }]);
      expect(walk.changes).toBe(0);
      expect(walk.walkMetres).toBeGreaterThan(450);
      expect(walk.walkMetres).toBeLessThan(550);
      expect(walk.scoreMin).toBe(walkMin(walk.walkMetres));
      expect(options.map(routeIds)).toEqual([[], ['r8']]);
      for (const bus of options.slice(1)) expect(bus.scoreMin).toBeLessThan(walk.scoreMin);
    }
  });

  test('a walk of 10 min or less goes first unless a bus saves more than 5 min', () => {
    // ~705 m walking, ~9.4 min. A 1-stop ride is 2.5 min plus half the headway.
    const near = stop('n', 0, 0.5);
    const saves59 = plan(withExtra([near], [route('r8', '8', ['a', 'n'], 2)]), s('a'), s('n'));
    expect(saves59.map(isWalk)).toEqual([false, true]);
    const saves49 = plan(withExtra([near], [route('r8', '8', ['a', 'n'], 4)]), s('a'), s('n'));
    expect(saves49.map(isWalk)).toEqual([true, false]);
  });

  test('a longer walk is offered after the buses that beat it, with at most 2 of them', () => {
    // a → b is ~1.4 km walking (~19 min); three buses beat it.
    const net = withExtra([], [route('r8', '8', ['a', 'b'], 12), route('r9', '9', ['a', 'b'], 14)]);
    const options = plan(net, s('a'), s('b'));
    expect(options.map(routeIds)).toEqual([['r1'], ['r8'], []]);
    expect(options[2].walkMetres).toBeGreaterThan(1000);
  });
});

describe('distance-aware ride time', () => {
  test('a destination 3 km away: buses only, ranked by distance as well as stops', () => {
    // r8 rides 2 stops but ~6.4 km via y; r1 rides 3 stops along the straight ~3.3 km.
    const net = withExtra([stop('y', -2.5, 1.5)], [route('r8', '8', ['a', 'y', 'd'], 10)]);
    const options = plan(net, s('a'), s('d'));
    expect(options.map(routeIds)).toEqual([['r1'], ['r8'], ['r5']]);
    expect(options[0].scoreMin).toBeCloseTo(scoreTrip(0, [{ stops: 3, metres: ridden(net, ['a', 'b', 'c', 'd']), headwayMin: 10 }]), 9);
    expect(options[1].scoreMin).toBeCloseTo(scoreTrip(0, [{ stops: 2, metres: ridden(net, ['a', 'y', 'd']), headwayMin: 10 }]), 9);
  });
});

describe('changes', () => {
  test('a direct bus ranks above a change that saves less than 10 min', () => {
    // a → f with a change is 1 to c, then 2 (~37 min). r8 runs straight from a to f, rarely.
    const direct = (headwayMin: number) => plan(withExtra([], [route('r8', '8', ['a', 'f'], headwayMin)]), s('a'), s('f'));
    const saves9 = direct(72);
    expect(saves9.map(routeIds)).toEqual([['r8'], ['r1', 'r2']]);
    expect(saves9[0].scoreMin - saves9[1].scoreMin).toBeGreaterThan(9);
    expect(direct(76).map(routeIds)).toEqual([['r1', 'r2'], ['r8']]);
  });

  test('by score: direct 88.9 beats one change at 87.4 and direct 95 one at 87; one change at 85 beats direct 100', () => {
    const trip = (scoreMin: number, changes: number): TripOption => ({ legs: [], changes, walkMetres: 0, scoreMin });
    expect(prune([trip(87.4, 1), trip(88.9, 0)]).map((o) => o.changes)).toEqual([0, 1]);
    expect(prune([trip(87, 1), trip(95, 0)]).map((o) => o.changes)).toEqual([0, 1]);
    expect(prune([trip(85, 1), trip(100, 0)]).map((o) => o.changes)).toEqual([1, 0]);
  });

  test('a change exactly 10 min faster ties, and the direct trip ranks first', () => {
    const trip = (scoreMin: number, changes: number): TripOption => ({ legs: [], changes, walkMetres: 0, scoreMin });
    expect(prune([trip(80, 1), trip(90, 0)]).map((o) => o.changes)).toEqual([0, 1]);
  });
});

describe('detours', () => {
  test('a loop route that leaves and returns is not offered when a direct route exists', () => {
    // r9 is frequent but goes from a out to m and back to d: ~12 km for a ~3.3 km trip.
    const net = withExtra([], [route('r9', '9', ['a', 'm', 'd'], 4)]);
    expect(plan(net, s('a'), s('d')).map(routeIds)).toEqual([['r1'], ['r5']]);
    expect(plan(net, s('d'), s('a')).map(routeIds)).toEqual([['r1'], ['r5']]);
  });
});

describe('stop endpoints', () => {
  // From g, only r8 runs to c, slowly; f (~195 m from g) has the frequent r2.
  const net = withExtra([], [route('r8', '8', ['g', 'h', 'd', 'c'])]);

  test('a stop endpoint finds a better bus at a stop 200 m away', () => {
    const [best, ...rest] = plan(net, s('g'), s('c'));
    expect(best.legs).toMatchObject([
      { kind: 'walk', toStop: 'f' },
      { kind: 'ride', routeId: 'r2', boardStopId: 'f', alightStopId: 'c' },
    ]);
    expect(best.walkMetres).toBeGreaterThan(200);
    expect(best.walkMetres).toBeLessThanOrEqual(300);
    expect(rest.map(routeIds)).toContainEqual(['r8']);
  });

  test('and walks on from a stop near the destination stop', () => {
    const [best] = plan(net, s('c'), s('g'));
    expect(best.legs).toMatchObject([
      { kind: 'ride', routeId: 'r2', boardStopId: 'c', alightStopId: 'f' },
      { kind: 'walk', fromStop: 'f' },
    ]);
  });
});

const ksrtc = (r: Route): Route => ({ ...r, operator: 'ksrtc' });

// Route 2 (c─e─f) run by KSRTC.
const ksrtc2: Network = { ...toyNetwork, routes: toyNetwork.routes.map((r) => (r.id === 'r2' ? ksrtc(r) : r)) };
// A KSRTC shortcut straight from a to i, beside the private 1 → 2 → 3 trip.
const shortcut: Network = { ...toyNetwork, routes: [...toyNetwork.routes, ksrtc(route('k1', 'K1', ['a', 'i'], 10))] };

describe('plan with an operator filter', () => {
  test('a trip only possible via a KSRTC route disappears under Private', () => {
    expect(plan(ksrtc2, s('a'), s('f')).map(routeIds)).toEqual([['r1', 'r2']]);
    expect(plan(ksrtc2, s('a'), s('f'), 'private')).toEqual([]);
    expect(plan(ksrtc2, s('e'), s('i'), 'private')).toEqual([]);
  });

  test('KSRTC uses only KSRTC routes', () => {
    expect(plan(ksrtc2, s('c'), s('f'), 'ksrtc').map(routeIds)).toEqual([['r2']]);
    expect(plan(ksrtc2, s('a'), s('d'), 'ksrtc')).toEqual([]);
  });

  test('the filter applies inside the search: a two-change Private trip is found behind a direct KSRTC one', () => {
    expect(plan(shortcut, s('a'), s('i')).map(routeIds)).toEqual([['k1']]);
    expect(plan(shortcut, s('a'), s('i'), 'private').map(routeIds)).toEqual([['r1', 'r2', 'r3']]);
  });

  test('no operator means every route', () => {
    expect(plan(ksrtc2, s('a'), s('d')).map(routeIds)).toEqual([['r1'], ['r5']]);
    expect(plan(ksrtc2, s('a'), s('d'), 'private').map(routeIds)).toEqual([['r1'], ['r5']]);
  });
});
