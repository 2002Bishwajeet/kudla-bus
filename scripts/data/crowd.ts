// Turn rider stop marks from the report worker into boarding points for review (#186; docs/SPEC.md → Boarding points, Report worker).
import { haversine, type LatLon } from '../../src/routing/geo';
import type { ManualBoarding } from './merge';
import { table } from './report';
import { MAX_POINT_M } from './validate';

const CLUSTER_M = 25;
const FAR_M = 400;
const MIN_RIDERS = 2;

/** One row of the worker's `GET /reports` export. */
export interface CrowdReport {
  id: number;
  createdAt: string;
  kind: 'stop-mark' | 'problem';
  lat: number | null;
  lon: number | null;
  stopId: string | null;
  route: string | null;
  toward: string | null;
  text: string | null;
  rider: string | null;
  status: string;
}
type Mark = CrowdReport & LatLon;
export interface Candidate extends LatLon {
  stopId: string;
  toward?: string;
  routes?: string[];
  riders: number;
  marks: number;
}
export interface FarMark extends LatLon {
  stopId: string | null;
  /** Null when the network has no such stop. */
  metres: number | null;
}
export interface Crowd {
  points: ManualBoarding[];
  candidates: Candidate[];
  far: FarMark[];
  problems: CrowdReport[];
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 1e5) / 1e5;
};
const sameKey = (a: { stopId: string; toward?: string; routes?: string[] }, b: typeof a) =>
  a.stopId === b.stopId && a.toward === b.toward && String(a.routes) === String(b.routes);

function clusters(marks: Mark[]): Mark[][] {
  const found: Mark[][] = [];
  for (const m of marks) {
    const near = found.find(([seed]) => seed.stopId === m.stopId && seed.route === m.route && seed.toward === m.toward && haversine(seed, m) <= CLUSTER_M);
    if (near) near.push(m);
    else found.push([m]);
  }
  return found;
}

/** Stop marks with 2+ riders within 25 m become points not already in `existing`; the rest are listed for the owner. */
export function crowd(reports: CrowdReport[], stops: Map<string, LatLon>, existing: ManualBoarding[]): Crowd {
  const live = reports.filter((r) => r.status !== 'rejected');
  const out: Crowd = { points: [], candidates: [], far: [], problems: live.filter((r) => r.kind === 'problem') };
  const near: Mark[] = [];
  for (const r of live) {
    if (r.kind !== 'stop-mark' || r.lat == null || r.lon == null) continue;
    const m = r as Mark;
    const stop = m.stopId ? stops.get(m.stopId) : undefined;
    const metres = stop ? Math.round(haversine(stop, m)) : null;
    if (metres == null || metres > FAR_M) out.far.push({ stopId: m.stopId, lat: m.lat, lon: m.lon, metres });
    else near.push(m);
  }
  for (const c of clusters(near)) {
    const [{ stopId, route, toward }] = c;
    const riders = new Set(c.map((m) => m.rider).filter(Boolean)).size;
    const at = { lat: median(c.map((m) => m.lat)), lon: median(c.map((m) => m.lon)) };
    const key = { stopId: stopId!, ...at, ...(toward && { toward }), ...(route && { routes: [route] }) };
    const metres = Math.round(haversine(stops.get(stopId!)!, at));
    if (riders < MIN_RIDERS) out.candidates.push({ ...key, riders, marks: c.length });
    else if (metres > MAX_POINT_M) out.far.push({ stopId, ...at, metres });
    else if (!existing.some((e) => sameKey(e, key) && haversine(e, at) <= CLUSTER_M)) {
      const latest = c.map((m) => m.createdAt).sort().at(-1)!.slice(0, 10);
      out.points.push({ ...key, source: `rider marks: ${riders} riders, ${latest}` });
    }
  }
  return out;
}

const where = (p: { stopId: string | null; toward?: string; routes?: string[] }) => [p.stopId ?? '', p.toward ?? '', p.routes?.join(', ') ?? ''];

/** The "Rider marks" section of data/report.md. */
export function renderCrowd(c: Crowd): string {
  return [
    '## Rider marks',
    '',
    `Stop marks from the report worker. ${MIN_RIDERS} or more riders within ${CLUSTER_M} m of each other, for the same stop, ` +
      'direction and route, make a boarding point in `data/manual/boarding.json` at the median of their marks. Check each new ' +
      'point before merging. A spot with 1 rider is only a candidate: paste it into `boarding.json` by hand once you have checked it.',
    '',
    '### New boarding points',
    '',
    table(['Stop', 'Toward', 'Route', 'Lat', 'Lon', 'Source'], c.points.map((p) => [...where(p), p.lat, p.lon, p.source]), 'none'),
    '### Candidates (1 rider): check',
    '',
    table(['Stop', 'Toward', 'Route', 'Lat', 'Lon', 'Marks'], c.candidates.map((p) => [...where(p), p.lat, p.lon, p.marks]), 'none'),
    '### Far marks: check',
    '',
    `Marks more than ${FAR_M} m from their stop, or for a stop the network lacks, and agreed spots more than ${MAX_POINT_M} m away. None is used.`,
    '',
    table(['Stop', 'Lat', 'Lon', 'Metres from the stop'], c.far.map((f) => [f.stopId ?? '', f.lat, f.lon, f.metres ?? 'no such stop']), 'none'),
    '### Problem reports',
    '',
    table(
      ['Date', 'Stop', 'Route', 'Text'],
      c.problems.map((p) => [p.createdAt.slice(0, 10), p.stopId ?? '', p.route ?? '', (p.text ?? '').replace(/\s+/g, ' ')]),
      'none',
    ),
  ].join('\n');
}
