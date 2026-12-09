import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { haversine, stopsWithin, walkMetres } from '../src/routing/geo';
import { plan, type TripOption } from '../src/routing/plan';
import { scoreTrip } from '../src/routing/score';
import type { Network, Route, Stop } from '../src/types';
import { ridden, route, stop, toyNetwork } from './fixtures/toy-network';

const numbers = (o: TripOption) => o.legs.flatMap((l) => (l.kind === 'ride' ? [toyNetwork.routes.find((r) => r.id === l.routeId)!.number] : []));
const routeIds = (o: TripOption) => o.legs.flatMap((l) => (l.kind === 'ride' ? [l.routeId] : []));
const s = (stopId: string) => ({ stopId });

describe('geo', () => {
  test('haversine and walking estimate', () => {
    const d = haversine({ lat: 12.85, lon: 74.83 }, { lat: 12.86, lon: 74.83 });
    expect(d).toBeGreaterThan(1110);
    expect(d).toBeLessThan(1113);
    expect(walkMetres({ lat: 12.85, lon: 74.83 }, { lat: 12.86, lon: 74.83 })).toBeCloseTo(d * 1.3, 6);
  });

  test('stopsWithin returns stops by walking distance, nearest first', () => {
    const near = stopsWithin(toyNetwork, { lat: 12.87, lon: 74.851 }, 800);
    expect(near.map((n) => n.stop.id)).toEqual(['g', 'f']);
    expect(near[0].metres).toBeLessThan(near[1].metres);
  });
});

describe('plan on the toy network', () => {
  test('direct trip: the best of the buses from a to d (5 also runs a to d, so it is left out)', () => {
    const options = plan(toyNetwork, s('a'), s('d'));
    expect(options.map(numbers)).toEqual([['1']]);
    expect(options[0].scoreMin).toBeCloseTo(scoreTrip(0, [{ stops: 3, metres: ridden(toyNetwork, ['a', 'b', 'c', 'd']), headwayMin: 10 }]), 9);
    const ride = options[0].legs[0];
    expect(options[0].legs).toHaveLength(1);
    expect(ride).toEqual({ kind: 'ride', routeId: 'r1', boardStopId: 'a', alightStopId: 'd', stopIds: ['a', 'b', 'c', 'd'], stops: 3 });
    expect(options[0].changes).toBe(0);
    expect(options[0].walkMetres).toBe(0);
  });

  test('two-way route used in reverse', () => {
    const options = plan(toyNetwork, s('d'), s('a'));
    expect(options.map(numbers)).toEqual([['1']]);
    expect(options[0].legs[0]).toMatchObject({ boardStopId: 'd', alightStopId: 'a', stopIds: ['d', 'c', 'b', 'a'], stops: 3 });
  });

  test('oneWay route is not reversed', () => {
    expect(plan(toyNetwork, s('j'), s('l')).map(numbers)).toEqual([['4']]);
    expect(plan(toyNetwork, s('l'), s('j'))).toEqual([]);
  });

  test('one change at a shared stop', () => {
    const [best, ...rest] = plan(toyNetwork, s('a'), s('f'));
    expect(rest).toEqual([]);
    expect(routeIds(best)).toEqual(['r1', 'r2']);
    expect(best.changes).toBe(1);
    expect(best.legs).toMatchObject([
      { kind: 'ride', boardStopId: 'a', alightStopId: 'c', stops: 2 },
      { kind: 'ride', boardStopId: 'c', alightStopId: 'f', stops: 2 },
    ]);
    const rides = [
      { stops: 2, metres: ridden(toyNetwork, ['a', 'b', 'c']), headwayMin: 10 },
      { stops: 2, metres: ridden(toyNetwork, ['c', 'e', 'f']), headwayMin: 15 },
    ];
    expect(best.scoreMin).toBeCloseTo(scoreTrip(0, rides), 9);
  });

  test('one change via a walk of up to 300 m', () => {
    const [best, ...rest] = plan(toyNetwork, s('e'), s('i'));
    expect(rest).toEqual([]);
    expect(routeIds(best)).toEqual(['r2', 'r3']);
    expect(best.changes).toBe(1);
    expect(best.legs).toMatchObject([
      { kind: 'ride', boardStopId: 'e', alightStopId: 'f', stops: 1 },
      { kind: 'walk', fromStop: 'f', toStop: 'g' },
      { kind: 'ride', boardStopId: 'g', alightStopId: 'i', stops: 2 },
    ]);
    expect(best.walkMetres).toBeGreaterThan(200);
    expect(best.walkMetres).toBeLessThanOrEqual(300);
    const rides = [
      { stops: 1, metres: ridden(toyNetwork, ['e', 'f']), headwayMin: 15 },
      { stops: 2, metres: ridden(toyNetwork, ['g', 'h', 'i']) },
    ];
    expect(best.scoreMin).toBeCloseTo(scoreTrip(best.walkMetres, rides), 9);
  });

  test('two changes only when nothing shorter exists', () => {
    const options = plan(toyNetwork, s('a'), s('i'));
    expect(options.map(routeIds)).toEqual([['r1', 'r2', 'r3']]);
    expect(options[0].changes).toBe(2);
    expect(options[0].legs.map((l) => l.kind)).toEqual(['ride', 'ride', 'walk', 'ride']);
  });

  test('unreachable stop returns []', () => {
    expect(plan(toyNetwork, s('a'), s('m'))).toEqual([]);
    expect(plan(toyNetwork, s('m'), s('a'))).toEqual([]);
  });

  test('points: walk to the nearest stops, ride, walk on', () => {
    const [best] = plan(toyNetwork, { lat: 12.8509, lon: 74.83 }, { lat: 12.8491, lon: 74.86 });
    expect(numbers(best)).toEqual(['1']);
    expect(best.legs.map((l) => l.kind)).toEqual(['walk', 'ride', 'walk']);
    expect(best.legs[0]).toMatchObject({ kind: 'walk', toStop: 'a' });
    expect(best.legs[2]).toMatchObject({ kind: 'walk', fromStop: 'd' });
    expect(best.walkMetres).toBeCloseTo(2 * 1.3 * 100, -1);
  });

  test('origin radius widens from 800 m to 1.5 km when no stop is near', () => {
    // ~1 km south of j (~1.3 km walking); nothing else within 1.5 km walking.
    const options = plan(toyNetwork, { lat: 12.891, lon: 74.88 }, s('l'));
    expect(options.map(numbers)).toEqual([['4']]);
    expect(options[0].legs[0]).toMatchObject({ kind: 'walk', toStop: 'j' });
    expect(options[0].walkMetres).toBeGreaterThan(800);
    expect(options[0].walkMetres).toBeLessThan(1500);
    // Nothing within 1.5 km at all.
    expect(plan(toyNetwork, { lat: 13.0, lon: 75.0 }, s('l'))).toEqual([]);
  });

  test('top 3, sorted by score, no two with the same route numbers or the same first ride', () => {
    // d2 and d3 are ~140 m walking from d.
    const net: Network = {
      ...toyNetwork,
      stops: [...toyNetwork.stops, stop('d2', 0, 3.1), stop('d3', 0.1, 3)],
      routes: [
        ...toyNetwork.routes,
        route('r1x', '1', ['a', 'c', 'd2'], 4), // same number as r1, more frequent: must replace it, not sit beside it
        route('r6', '6', ['a', 'b', 'd3'], 30),
        route('r7', '7', ['a', 'd'], 60), // a to d like 5, and slower: left out
      ],
    };
    const options = plan(net, s('a'), s('d'));
    expect(options).toHaveLength(3);
    expect(options.map(routeIds)).toEqual([['r1x'], ['r6'], ['r5']]);
    const scores = options.map((o) => o.scoreMin);
    expect(scores).toEqual([...scores].sort((x, y) => x - y));
    const expected = [
      scoreTrip(options[0].walkMetres, [{ stops: 2, metres: ridden(net, ['a', 'c', 'd2']), headwayMin: 4 }]),
      scoreTrip(options[1].walkMetres, [{ stops: 2, metres: ridden(net, ['a', 'b', 'd3']), headwayMin: 30 }]),
      scoreTrip(0, [{ stops: 2, metres: ridden(net, ['a', 'x', 'd']) }]),
    ];
    scores.forEach((min, k) => expect(min).toBeCloseTo(expected[k], 9));
  });
});

describe('zero-metre transfers', () => {
  test('walk leg kept between distinct stops at identical coordinates', () => {
    const stops: Stop[] = [
      { id: 'p', name: { en: 'P' }, lat: 12.9, lon: 74.9, aliases: [] },
      { id: 'q', name: { en: 'Q' }, lat: 12.9, lon: 74.9, aliases: [] },
      { id: 'x', name: { en: 'X' }, lat: 12.9, lon: 74.8, aliases: [] },
      { id: 'y', name: { en: 'Y' }, lat: 12.9, lon: 75.0, aliases: [] },
    ];
    const net: Network = { ...toyNetwork, stops, routes: [route('ra', '1', ['x', 'p'], 10), route('rb', '2', ['q', 'y'], 10)] };
    const [best] = plan(net, s('x'), s('y'));
    expect(best.legs.map((l) => l.kind)).toEqual(['ride', 'walk', 'ride']);
    expect(best.legs[1]).toEqual({ kind: 'walk', fromStop: 'p', toStop: 'q', metres: 0 });
  });
});

describe('worker safety', () => {
  test('planner modules import no Preact or DOM code', () => {
    for (const f of ['geo', 'plan', 'score', 'worker']) {
      const src = readFileSync(new URL(`../src/routing/${f}.ts`, import.meta.url), 'utf8');
      expect(src).not.toMatch(/from ['"]preact/);
      expect(src).not.toMatch(/\bdocument\.|\bwindow\./);
    }
  });
});

// Deterministic synthetic network at the real scale: 400 stops in a ~16 km box, 180 routes of
// 15–40 stops that walk from stop to nearby stop towards a random end.
function syntheticNetwork(): Network {
  let seed = 42;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const stops: Stop[] = Array.from({ length: 400 }, (_, i) => ({
    id: `s${i}`,
    name: { en: `S${i}` },
    lat: 12.8 + rand() * 0.15,
    lon: 74.8 + rand() * 0.15,
    aliases: [],
  }));
  const neighbours = stops.map((a) =>
    stops
      .filter((b) => b !== a)
      .sort((p, q) => haversine(a, p) - haversine(a, q))
      .slice(0, 8),
  );
  const index = new Map(stops.map((st, i) => [st.id, i]));
  const routes: Route[] = Array.from({ length: 180 }, (_, r) => {
    const end = stops[Math.floor(rand() * stops.length)];
    let cur = Math.floor(rand() * stops.length);
    const ids = [stops[cur].id];
    const len = 15 + Math.floor(rand() * 26);
    while (ids.length < len) {
      const options = neighbours[cur].filter((n) => !ids.includes(n.id));
      if (!options.length) break;
      options.sort((p, q) => haversine(p, end) - haversine(q, end));
      const next = options[Math.floor(rand() * Math.min(3, options.length))];
      cur = index.get(next.id)!;
      ids.push(next.id);
    }
    return route(`r${r}`, String(r), ids, rand() < 0.3 ? undefined : 5 + Math.floor(rand() * 30), rand() < 0.1);
  });
  return { ...toyNetwork, stops, routes };
}

test('synthetic 180-route / 400-stop network answers in < 50 ms (median of 20)', () => {
  const net = syntheticNetwork();
  const times: number[] = [];
  let found = 0;
  for (let q = 0; q < 20; q++) {
    const a = net.stops[(q * 37) % 400];
    const b = net.stops[(q * 151 + 200) % 400];
    const from = q % 2 ? { lat: a.lat, lon: a.lon } : { stopId: a.id };
    const to = q % 2 ? { lat: b.lat, lon: b.lon } : { stopId: b.id };
    const t0 = performance.now();
    const options = plan(net, from, to);
    times.push(performance.now() - t0);
    if (options.length) found++;
  }
  times.sort((x, y) => x - y);
  const median = (times[9] + times[10]) / 2;
  console.log(`plan median ${median.toFixed(2)} ms, max ${times[19].toFixed(2)} ms, ${found}/20 found`);
  expect(found).toBeGreaterThan(10);
  expect(median).toBeLessThan(50);
});
