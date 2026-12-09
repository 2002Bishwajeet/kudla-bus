import { haversine, type LatLon, medianPoint } from '../../src/routing/geo';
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
  /** Missing from exports made before #244, whose marks were all on site. */
  source?: 'gps' | 'map';
  status: string;
}
type Mark = CrowdReport & LatLon;
export interface Candidate extends LatLon {
  stopId: string;
  toward?: string;
  routes?: string[];
  riders: number;
  marks: number;
  /** Marks picked on the map rather than sent from the stop. */
  map: number;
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

/**
 * Stop marks with 2+ riders within 25 m, one of them at the stop rather than picking on the map, become points not
 * already in `existing`; the rest are listed for the owner.
 */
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
    const map = c.filter((m) => m.source === 'map').length;
    const at = medianPoint(c);
    const key = { stopId: stopId!, ...at, ...(toward && { toward }), ...(route && { routes: [route] }) };
    const metres = Math.round(haversine(stops.get(stopId!)!, at));
    if (riders < MIN_RIDERS || map === c.length) out.candidates.push({ ...key, riders, marks: c.length, map });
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
    '### Candidates (1 rider or map picks only): check',
    '',
    table(['Stop', 'Toward', 'Route', 'Lat', 'Lon', 'Riders', 'Marks', 'Map picks'], c.candidates.map((p) => [...where(p), p.lat, p.lon, p.riders, p.marks, p.map]), 'none'),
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
