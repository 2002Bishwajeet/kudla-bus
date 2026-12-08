// Golden trips through the planner on the committed data (docs/SPEC.md → Testing).
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { plan } from '../src/routing/plan';
import type { Network } from '../src/types';
import trips from './golden-trips.json';

const network = JSON.parse(readFileSync(new URL('../public/data/network.json', import.meta.url), 'utf8')) as Network;
const numberOf = new Map(network.routes.map((r) => [r.id, r.number]));

test.each(trips)('$name', ({ from: [lat, lon], to, expect: want }) => {
  expect(network.stops.some((s) => s.id === to)).toBe(true);
  const [first] = plan(network, { lat, lon }, { stopId: to });
  const [firstRouteId] = first?.legs.flatMap((l) => (l.kind === 'ride' ? [l.routeId] : [])) ?? [];
  expect({ firstRoute: numberOf.get(firstRouteId), changes: first?.changes }).toEqual(want);
});
