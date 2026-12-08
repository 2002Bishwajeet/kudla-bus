import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { matchTimetable, newerTimings, parseTimetable, TIMETABLE_SOURCE, type Timed } from '../../scripts/data/ksrtc-timetable';
import { run } from '../../scripts/fetch-ksrtc';
import type { Route } from '../../src/types';

const text = readFileSync(new URL('../fixtures/data/ksrtc-timetable.txt', import.meta.url), 'utf8');
const route = (id: string, stopIds: string[], operator: Route['operator'] = 'ksrtc'): Route => ({
  id,
  number: id,
  numberConfidence: 'current',
  operator,
  from: stopIds[0],
  to: stopIds[stopIds.length - 1],
  stopIds,
  headwayText: 'Unknown',
  oneWay: false,
});
const ids: Record<string, string> = { 'KSRTC Bus Stand': 'ksrtc-bus-stand', 'Urwa Store': 'urwa-store', Bondel: 'bondel', Surathkal: 'surathkal', Kaikamba: 'kaikamba' };
const stopOf = (name: string) => ids[name];
const bondel = route('bondel', ['ksrtc-bus-stand', 'urwa-store', 'bondel']);
const routes = [route('14', ['ksrtc-bus-stand', 'urwa-store', 'bondel'], 'private'), bondel, route('kaikamba', ['surathkal', 'kaikamba'])];

describe('parseTimetable', () => {
  test('reads every departure row across pages, both time styles, and the export date', () => {
    const { exported, rows } = parseTimetable(text);
    expect(exported).toBe('2025-06-25');
    expect(rows).toHaveLength(8);
    expect(rows[0]).toEqual({ to: 'Bondel', via: 'Urwa Store', time: '05:20' });
    expect(rows.map((r) => r.time)).toEqual(['05:20', '05:00', '05:45', '09:47', '10:30', '13:05', '17:00', '17:00']);
    expect(rows[5]).toEqual({ to: 'Dharmasthala', via: 'BC Road,Belthangadi', time: '13:05' });
  });

  test('refuses a snapshot without its export date', () => {
    expect(() => parseTimetable(text.replace(/^Exported:.*\n/, ''))).toThrow(/export date/);
  });
});

describe('matchTimetable', () => {
  test('gives a KSRTC route from the stand the rows to its far end via its stops, once per time, and groups the rest for the report', () => {
    const m = matchTimetable(parseTimetable(text), routes, stopOf);
    expect(m.timed).toEqual([
      { route: bondel, departures: { fromStopId: 'ksrtc-bus-stand', times: ['05:20', '09:47', '17:00'], days: 'daily', source: TIMETABLE_SOURCE, checked: '2025-06-25' } },
    ]);
    expect([m.rows, m.matched]).toEqual([8, 4]);
    expect(m.unmatched).toEqual([
      { to: 'Bondel', via: 'Thokkottu', departures: 1, why: 'not via Thokkottu' },
      { to: 'Dharmasthala', via: 'BC Road,Belthangadi', departures: 1, why: 'no KSRTC route from the stand ends there' },
      { to: 'Kaikamba', via: 'Surathkal', departures: 1, why: 'no KSRTC route from the stand ends there' },
      { to: 'Kundapura', via: 'Udupi', departures: 1, why: 'no KSRTC route from the stand ends there' },
    ]);
  });

  test('matches a route that ends at the stand, and leaves a row two routes fit to the report', () => {
    const back = route('bondel-back', ['bondel', 'urwa-store', 'ksrtc-bus-stand']);
    expect(matchTimetable(parseTimetable(text), [back], stopOf).timed.map((t) => t.route.id)).toEqual(['bondel-back']);
    const m = matchTimetable(parseTimetable(text), [bondel, back], stopOf);
    expect(m.timed).toEqual([]);
    expect(m.unmatched[0]).toEqual({ to: 'Bondel', via: 'Urwa Store', departures: 4, why: 'several routes: bondel, bondel-back' });
  });

  test('never times a one-way route at the stand it only arrives at', () => {
    const inbound = { ...route('bondel-in', ['bondel', 'urwa-store', 'ksrtc-bus-stand']), oneWay: true };
    const m = matchTimetable(parseTimetable(text), [inbound], stopOf);
    expect(m.timed).toEqual([]);
    expect(m.unmatched[0]).toEqual({ to: 'Bondel', via: 'Urwa Store', departures: 4, why: 'no KSRTC route from the stand ends there' });
  });
});

describe('newerTimings', () => {
  const timed = (source: string, checked: string, times: string[], fromStopId = 'ksrtc-bus-stand'): Timed => ({
    route: bondel,
    departures: { fromStopId, times, days: 'daily', source, checked },
  });
  const table = timed(TIMETABLE_SOURCE, '2025-06-25', ['07:00', '17:00']);

  test('keeps the newer source per route and stop and reports the other', () => {
    const news = timed('news', '2025-10-04', ['06:00', '18:30']);
    const elsewhere = timed('board', '2024-01-01', ['08:00'], 'bondel');
    expect(newerTimings([news, elsewhere], [table])).toEqual({
      kept: [news, elsewhere],
      conflicts: [{ route: 'bondel', stop: 'ksrtc-bus-stand', kept: 'news (2025-10-04): 06:00, 18:30', dropped: `${TIMETABLE_SOURCE} (2025-06-25): 07:00, 17:00` }],
    });
    const old = timed('old board', '2024-01-01', ['06:00']);
    expect(newerTimings([old, elsewhere], [table])).toEqual({
      kept: [elsewhere, table],
      conflicts: [{ route: 'bondel', stop: 'ksrtc-bus-stand', kept: `${TIMETABLE_SOURCE} (2025-06-25): 07:00, 17:00`, dropped: 'old board (2024-01-01): 06:00' }],
    });
  });

  test('compares each hand entry at a route and stop with the timetable and reports every dropped one and every overlap', () => {
    const onDays = (days: 'weekdays' | 'sundays', source: string, checked: string): Timed => {
      const t = timed(source, checked, ['09:00']);
      return { ...t, departures: { ...t.departures, days } };
    };
    const weekdays = onDays('weekdays', 'weekday board', '2025-01-01');
    const sundays = onDays('sundays', 'sunday board', '2025-02-01');
    const row = (dropped: string, kept: string) => ({ route: 'bondel', stop: 'ksrtc-bus-stand', kept, dropped });
    const tableLabel = `${TIMETABLE_SOURCE} (2025-06-25): 07:00, 17:00`;
    expect(newerTimings([weekdays, sundays], [table])).toEqual({
      kept: [table],
      conflicts: [row('weekday board (2025-01-01): 09:00', tableLabel), row('sunday board (2025-02-01): 09:00', tableLabel)],
    });
    const newSundays = onDays('sundays', 'sunday board', '2025-10-04');
    expect(newerTimings([weekdays, newSundays], [table])).toEqual({
      kept: [newSundays, table],
      conflicts: [
        row('weekday board (2025-01-01): 09:00', tableLabel),
        row('none: both kept, so their times show together on the days they share', `sunday board (2025-10-04): 09:00; ${tableLabel}`),
      ],
    });
    const newWeekdays = onDays('weekdays', 'weekday board', '2025-10-04');
    expect(newerTimings([newWeekdays, newSundays], [table]).conflicts).toEqual([
      row(tableLabel, 'weekday board (2025-10-04): 09:00; sunday board (2025-10-04): 09:00'),
    ]);
  });

  test('a tie keeps the hand-entered timings, and no timetable changes nothing', () => {
    const same = timed('board', '2025-06-25', ['06:00']);
    expect(newerTimings([same], [table]).kept).toEqual([same]);
    expect(newerTimings([same], [])).toEqual({ kept: [same], conflicts: [] });
  });
});

describe('fetch-ksrtc run', () => {
  test('never fetches the timetable while KSRTC has not given permission', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'fetch-ksrtc-'));
    const [raw, manual] = [path.join(root, 'raw'), path.join(root, 'manual')];
    await Promise.all([mkdir(raw), mkdir(manual)]);
    await writeFile(path.join(manual, 'sources.json'), JSON.stringify({ ksrtcTimetable: { permitted: false } }));
    const fetchImpl = vi.fn();
    try {
      await expect(run(raw, { fetchImpl })).rejects.toThrow(/permitted/);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(await readdir(raw)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
