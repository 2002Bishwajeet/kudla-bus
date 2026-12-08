// KSRTC's Mangaluru bus stand timetable → departures on our KSRTC routes (#142, docs/SPEC.md → Data pipeline → Timings).
import type { Departures, Route } from '../../src/types';

export const TIMETABLE_URL = 'https://ksrtc.karnataka.gov.in/storage/pdf-files/Time%20Table/Mangaluru.pdf';
export const TIMETABLE_SOURCE = `KSRTC Mangaluru bus stand timetable: ${TIMETABLE_URL}`;
/** The Bejai stand every row departs from, by its name in data/manual/ksrtc.json. */
export const STAND = 'KSRTC Bus Stand';

/** data/manual/sources.json: KSRTC permits re-publishing with prior permission by email and credit. */
export interface ManualSources {
  ksrtcTimetable: { permitted: boolean };
}
export interface TimetableRow {
  to: string;
  via: string;
  time: string;
}
export interface Timetable {
  /** The PDF's own export date: the date its timings were checked. */
  exported: string;
  rows: TimetableRow[];
}
export type Timed = { route: Route; departures: Departures };
/** What data/report.md lists about the timetable. */
export interface TimetableReport {
  rows: number;
  matched: number;
  unmatched: { to: string; via: string; departures: number; why: string }[];
  conflicts: { route: string; stop: string; kept: string; dropped: string }[];
}

/** `pdftotext -layout` output: Sl.No, From, To, Service Class, Via Place, Departure Time, columns two or more spaces apart. */
const ROW = /^\s*\d+\s+\S.*?\s{2,}(\S.*?)\s{2,}\S.*?\s{2,}(\S.*?)\s{2,}(\d{1,2})[.:](\d{2})\s*$/;

/** The rows of a snapshot written by scripts/fetch-ksrtc.ts, whose first line is "Exported: YYYY-MM-DD". */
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
 * A row is the one KSRTC route through the stand that ends at its destination and stops at every via place;
 * rows that fit no route, or several, are grouped for data/report.md.
 */
export function matchTimetable(
  { exported, rows }: Timetable,
  routes: Route[],
  stopOf: (name: string) => string | undefined,
): Omit<TimetableReport, 'conflicts'> & { timed: Timed[] } {
  const stand = stopOf(STAND);
  const fromStand = routes.filter((r) => r.operator === 'ksrtc' && !!stand && r.stopIds.includes(stand));
  const times = new Map<Route, Set<string>>();
  const unmatched = new Map<string, TimetableReport['unmatched'][number]>();
  for (const row of rows) {
    const to = stopOf(row.to);
    const via = row.via.split(',').map((v) => stopOf(v.trim()));
    const toThere = fromStand.filter((r) => !!to && to !== stand && (r.from === to || r.to === to));
    const fits = toThere.filter((r) => via.every((v) => !!v && r.stopIds.includes(v)));
    if (fits.length === 1) {
      times.set(fits[0], (times.get(fits[0]) ?? new Set()).add(row.time));
      continue;
    }
    const why = !toThere.length ? 'no KSRTC route from the stand ends there' : fits.length ? `several routes: ${fits.map((r) => r.id).join(', ')}` : `not via ${row.via}`;
    const key = `${row.to}|${row.via}`;
    const u = unmatched.get(key) ?? { to: row.to, via: row.via, departures: 0, why };
    unmatched.set(key, { ...u, departures: u.departures + 1 });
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

/** Per route and boarding stop, the newer of the hand-entered timings and the timetable's; a tie keeps the hand-entered ones. */
export function newerTimings(manual: Timed[], timetable: Timed[]): { kept: Timed[]; conflicts: TimetableReport['conflicts'] } {
  const at = (t: Timed) => `${t.route.id} ${t.departures.fromStopId}`;
  const newest = (ts: Timed[]) => {
    const by = new Map<string, Timed>();
    for (const t of ts) if (!by.has(at(t)) || t.departures.checked > by.get(at(t))!.departures.checked) by.set(at(t), t);
    return by;
  };
  const [hand, table] = [newest(manual), newest(timetable)];
  const tableWins = (k: string) => table.has(k) && (!hand.has(k) || table.get(k)!.departures.checked > hand.get(k)!.departures.checked);
  const conflicts = [...table.keys()]
    .filter((k) => hand.has(k))
    .map((k) => {
      const [kept, dropped] = tableWins(k) ? [table.get(k)!, hand.get(k)!] : [hand.get(k)!, table.get(k)!];
      return { route: kept.route.id, stop: kept.departures.fromStopId, kept: label(kept), dropped: label(dropped) };
    });
  return { kept: [...manual.filter((t) => !tableWins(at(t))), ...timetable.filter((t) => tableWins(at(t)))], conflicts };
}
