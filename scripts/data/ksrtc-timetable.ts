import type { Departures, Route } from '../../src/types';

export const TIMETABLE_URL = 'https://ksrtc.karnataka.gov.in/storage/pdf-files/Time%20Table/Mangaluru.pdf';
export const TIMETABLE_SOURCE = `KSRTC Mangaluru bus stand timetable: ${TIMETABLE_URL}`;
export const STAND = 'KSRTC Bus Stand';

export interface ManualSources {
  ksrtcTimetable: { permitted: boolean };
}
export interface TimetableRow {
  to: string;
  via: string;
  time: string;
}
export interface Timetable {
  exported: string;
  rows: TimetableRow[];
}
export type Timed = { route: Route; departures: Departures };
export interface TimetableReport {
  rows: number;
  matched: number;
  unmatched: { to: string; via: string; departures: number; why: string }[];
  conflicts: { route: string; stop: string; kept: string; dropped: string }[];
}

/** `pdftotext -layout` output: Sl.No, From, To, Service Class, Via Place, Departure Time, columns two or more spaces apart. */
const ROW = /^\s*\d+\s+\S.*?\s{2,}(\S.*?)\s{2,}\S.*?\s{2,}(\S.*?)\s{2,}(\d{1,2})[.:](\d{2})\s*$/;

export function parseTimetable(text: string): Timetable {
  const exported = /^Exported: (\d{4}-\d{2}-\d{2})$/m.exec(text)?.[1];
  if (!exported) throw new Error('KSRTC timetable snapshot has no "Exported: YYYY-MM-DD" export date');
  const rows = text.split(/\r?\n/).flatMap((line) => {
    const m = ROW.exec(line);
    return m ? [{ to: m[1], via: m[2], time: `${m[3].padStart(2, '0')}:${m[4]}` }] : [];
  });
  return { exported, rows };
}

/**
 * A row goes to the KSRTC route through the stand named for its destination (KSRTC routes carry no number) that stops at
 * every via place in our network; a place outside it lies past the route's city segment (#178).
 */
export function matchTimetable(
  { exported, rows }: Timetable,
  routes: Route[],
  stopOf: (name: string) => string | undefined,
  key: (name: string) => string,
): Omit<TimetableReport, 'conflicts'> & { timed: Timed[] } {
  const stand = stopOf(STAND);
  const fromStand = routes.filter((r) => r.operator === 'ksrtc' && !!stand && r.stopIds.includes(stand) && !(r.oneWay && r.to === stand));
  const times = new Map<Route, Set<string>>();
  const unmatched = new Map<string, TimetableReport['unmatched'][number]>();
  for (const row of rows) {
    const via = row.via.split(',').flatMap((v) => stopOf(v.trim()) ?? []);
    const toThere = fromStand.filter((r) => key(r.number) === key(row.to));
    const fits = toThere.filter((r) => via.every((v) => r.stopIds.includes(v)));
    if (fits.length === 1) {
      times.set(fits[0], (times.get(fits[0]) ?? new Set()).add(row.time));
      continue;
    }
    const why = !toThere.length ? 'no KSRTC route from the stand goes there' : fits.length ? `several routes: ${fits.map((r) => r.id).join(', ')}` : `not via ${row.via}`;
    const rowKey = `${row.to}|${row.via}`;
    const u = unmatched.get(rowKey) ?? { to: row.to, via: row.via, departures: 0, why };
    unmatched.set(rowKey, { ...u, departures: u.departures + 1 });
  }
  const timed = fromStand.flatMap((route): Timed[] => {
    const ts = times.get(route);
    return ts ? [{ route, departures: { fromStopId: stand!, times: [...ts].sort(), days: 'daily', source: TIMETABLE_SOURCE, checked: exported } }] : [];
  });
  return {
    timed,
    rows: rows.length,
    matched: rows.length - [...unmatched.values()].reduce((n, u) => n + u.departures, 0),
    unmatched: [...unmatched.values()].sort((a, b) => b.departures - a.departures || a.to.localeCompare(b.to, 'en') || a.via.localeCompare(b.via, 'en')),
  };
}

const label = ({ departures: d }: Timed) => `${d.source} (${d.checked}): ${d.times.join(', ')}`;

export function newerTimings(manual: Timed[], timetable: Timed[]): { kept: Timed[]; conflicts: TimetableReport['conflicts'] } {
  const at = (t: Timed) => `${t.route.id} ${t.departures.fromStopId}`;
  const table = new Map(timetable.map((t) => [at(t), t]));
  const older = (hand: Timed) => (table.get(at(hand))?.departures.checked ?? '') > hand.departures.checked;
  const rivals = (t: Timed) => manual.filter((hand) => at(hand) === at(t));
  const newer = (t: Timed) => rivals(t).filter((hand) => !older(hand));
  const outdated = (t: Timed) => rivals(t).length > 0 && newer(t).length === rivals(t).length;
  const overlaps = (t: Timed) => newer(t).length > 0 && !outdated(t);
  const row = (t: Timed, kept: Timed[], dropped: string) => ({ route: t.route.id, stop: t.departures.fromStopId, kept: kept.map(label).join('; '), dropped });
  return {
    kept: [...manual.filter((t) => !older(t)), ...timetable.filter((t) => !outdated(t))],
    conflicts: [
      ...manual.filter(older).map((t) => row(t, [table.get(at(t))!], label(t))),
      ...timetable.filter(outdated).map((t) => row(t, rivals(t), label(t))),
      ...timetable.filter(overlaps).map((t) => row(t, [...newer(t), t], 'none: both kept, so their times show together on the days they share')),
    ],
  };
}
