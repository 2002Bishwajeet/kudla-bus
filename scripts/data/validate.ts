// Schema check run by build-data.ts before it writes anything (docs/SPEC.md → Testing → Data validation).
import { haversine } from '../../src/routing/geo';
import type { Network } from '../../src/types';
import { BBOX } from '../fetch-raw';
import { ISO_DATE, MAX_HOP_M } from './merge';

/** A boarding point farther from its stop is a typo, not the other side of the road. */
const MAX_POINT_M = 300;
const inBbox = (p: { lat: number; lon: number }) => p.lat >= BBOX.south && p.lat <= BBOX.north && p.lon >= BBOX.west && p.lon <= BBOX.east;
const dated = (x: { source?: string; checked?: string }) => !!x.source && ISO_DATE.test(x.checked ?? '');

/** Every broken rule as a message; empty when the network is valid. */
export function validateNetwork(n: Network): string[] {
  const errors: string[] = [];
  const stops = new Map(n.stops.map((s) => [s.id, s]));
  if (stops.size !== n.stops.length) errors.push('duplicate stop ids');
  const routeIds = new Set(n.routes.map((r) => r.id));
  if (routeIds.size !== n.routes.length) errors.push('duplicate route ids');
  for (const s of n.stops) {
    if (!inBbox(s)) errors.push(`stop ${s.id} is outside the bbox`);
    for (const p of s.points ?? []) {
      if (!p.source?.trim()) errors.push(`stop ${s.id}: a boarding point has no source`);
      if (haversine(s, p) > MAX_POINT_M) errors.push(`stop ${s.id}: a boarding point is more than ${MAX_POINT_M} m away`);
      if (p.toward && !stops.has(p.toward)) errors.push(`stop ${s.id}: boarding point toward unknown stop ${p.toward}`);
      for (const id of p.routes ?? []) if (!routeIds.has(id)) errors.push(`stop ${s.id}: boarding point for unknown route ${id}`);
    }
  }
  for (const p of n.places) {
    if (!inBbox(p)) errors.push(`place ${p.name} is outside the bbox`);
    for (const id of p.nearStopIds) if (!stops.has(id)) errors.push(`place ${p.name}: unknown stop ${id}`);
  }
  for (const r of n.routes) {
    if (r.stopIds.length < 2) errors.push(`route ${r.id} has fewer than 2 stops`);
    const ids = [r.from, r.to, ...r.stopIds, ...(r.departures ?? []).map((d) => d.fromStopId)];
    for (const id of ids) if (!stops.has(id)) errors.push(`route ${r.id}: unknown stop ${id}`);
    for (let i = 1; i < r.stopIds.length; i++) {
      const [a, b] = [stops.get(r.stopIds[i - 1]), stops.get(r.stopIds[i])];
      if (a && b && haversine(a, b) > MAX_HOP_M) errors.push(`route ${r.id}: ${a.id} → ${b.id} is more than 5 km`);
    }
    for (const d of r.departures ?? []) if (!dated(d)) errors.push(`route ${r.id}: a timing has no source or checked date`);
  }
  for (const f of n.fares) if (!dated(f)) errors.push(`fare ${f.operator}: no source or checked date`);
  return errors;
}
