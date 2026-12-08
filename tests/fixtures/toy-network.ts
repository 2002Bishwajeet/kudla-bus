// 5-route toy network for the routing tests. Grid unit = 0.01° (~1.1 km), so stops are far
// apart (> 300 m walking) except f↔g, which are ~195 m apart (~254 m walking) for the walk transfer.
//
//   row 5:                                    j ─4→ k ─4→ l     (oneWay)
//   row 2:                f ┄walk┄ g ─3─ h ─3─ i
//   row 1:                e
//   row 0:   a ─1─ b ─1─ c ─1─ d                (route 2: c─e─f)
//   row -1:       x                              (route 5: a─x─d)
//   row -3: m (no route serves it)
//
// Cases: direct (a→d), one change at a shared stop (a→f: 1 then 2 at c), one change via a walk
// (e→i: 2, walk f→g, 3), two changes (a→i), two-way route in reverse (d→a), oneWay not reversed
// (l→j), unreachable stop (m).
import { haversine } from '../../src/routing/geo';
import { buildSearchIndex } from '../../src/routing/search';
import type { Network, Route, Stop } from '../../src/types';

const LAT0 = 12.85;
const LON0 = 74.83;

export const stop = (id: string, row: number, col: number): Stop => ({
  id,
  name: { en: `Stop ${id.toUpperCase()}` },
  lat: +(LAT0 + row * 0.01).toFixed(6),
  lon: +(LON0 + col * 0.01).toFixed(6),
  aliases: [],
});

export const route = (id: string, number: string, stopIds: string[], headwayMin?: number, oneWay = false): Route => ({
  id,
  number,
  numberConfidence: 'current',
  operator: 'private',
  from: stopIds[0],
  to: stopIds[stopIds.length - 1],
  stopIds,
  headwayMin,
  headwayText: headwayMin ? `Every ${headwayMin} mins` : 'Irregular',
  oneWay,
});

export const toyNetwork: Network = {
  version: '2026-12-08',
  sources: [],
  stops: [
    stop('a', 0, 0),
    stop('b', 0, 1),
    stop('c', 0, 2),
    stop('d', 0, 3),
    stop('e', 1, 2),
    stop('f', 2, 2),
    stop('g', 2, 2.18),
    stop('h', 2, 3),
    stop('i', 2, 4),
    stop('j', 5, 5),
    stop('k', 5, 6),
    stop('l', 5, 7),
    stop('x', -1, 1.5),
    stop('m', -3, -3),
  ],
  routes: [
    route('r1', '1', ['a', 'b', 'c', 'd'], 10),
    route('r2', '2', ['c', 'e', 'f'], 15),
    route('r3', '3', ['g', 'h', 'i']),
    route('r4', '4', ['j', 'k', 'l'], 20, true),
    route('r5', '5', ['a', 'x', 'd']),
  ],
  fares: [],
  places: [],
  moved: { stop: {}, place: {}, route: {} },
  searchIndex: buildSearchIndex([]),
};

/** Straight-line metres along stops `ids` of `net`, as the planner measures a ride. */
export const ridden = (net: Network, ids: string[]): number => {
  const at = (id: string) => net.stops.find((s) => s.id === id)!;
  return ids.slice(1).reduce((m, id, k) => m + haversine(at(ids[k]), at(id)), 0);
};
