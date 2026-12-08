import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { haversine } from '../src/routing/geo';
import type { Network, Route, Stop } from '../src/types';
import { sameRoute } from './data/drafts';

export type NetworkLike = Pick<Network, 'stops' | 'routes'> & Partial<Pick<Network, 'moved'>>;

export interface Diff {
  routesAdded: Route[];
  routesRemoved: Route[];
  routesRenumbered: { from: string; to: string }[];
  stopsAdded: Stop[];
  stopsRemoved: Stop[];
  stopsMoved: { id: string; name: string; meters: number }[];
}

const MOVED_METERS = 50;
/** GitHub rejects PR bodies over 65536 characters. */
export const MAX_BODY = 60000;
const MAX_ITEMS = 50;

const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));
const renumbered = (old: Route, now: Route) => old.number !== now.number && sameRoute(old.stopIds, now.stopIds);

/** `before` under the ids `after.moved` gives its stops and routes now. */
function underNewIds(before: NetworkLike, after: NetworkLike): NetworkLike {
  const { stop = {}, route = {} }: Partial<Network['moved']> = after.moved ?? {};
  const stopNow = (id: string) => stop[id] ?? id;
  return {
    stops: before.stops.map((s) => ({ ...s, id: stopNow(s.id) })),
    routes: before.routes.map((r) => ({ ...r, id: route[r.id] ?? r.id, from: stopNow(r.from), to: stopNow(r.to), stopIds: r.stopIds.map(stopNow) })),
  };
}

export function diffNetworks(was: NetworkLike, after: NetworkLike): Diff {
  const before = underNewIds(was, after);
  const oldRoutes = byId(before.routes);
  const newRoutes = byId(after.routes);
  let routesAdded = after.routes.filter((r) => !oldRoutes.has(r.id));
  let routesRemoved = before.routes.filter((r) => !newRoutes.has(r.id));

  const routesRenumbered: Diff['routesRenumbered'] = before.routes.flatMap((old) => {
    const now = newRoutes.get(old.id);
    return now && now.number !== old.number ? [{ from: old.number, to: now.number }] : [];
  });
  for (const old of [...routesRemoved]) {
    const to = routesAdded.find((n) => renumbered(old, n));
    if (!to) continue;
    routesRenumbered.push({ from: old.number, to: to.number });
    routesRemoved = routesRemoved.filter((r) => r !== old);
    routesAdded = routesAdded.filter((r) => r !== to);
  }

  const oldStops = byId(before.stops);
  const newStops = byId(after.stops);
  const stopsMoved: Diff['stopsMoved'] = [];
  for (const s of after.stops) {
    const old = oldStops.get(s.id);
    if (!old) continue;
    const m = haversine(old, s);
    if (m > MOVED_METERS) stopsMoved.push({ id: s.id, name: s.name.en, meters: Math.round(m) });
  }
  return {
    routesAdded,
    routesRemoved,
    routesRenumbered,
    stopsAdded: after.stops.filter((s) => !oldStops.has(s.id)),
    stopsRemoved: before.stops.filter((s) => !newStops.has(s.id)),
    stopsMoved,
  };
}

export function countsOf(report: string): Map<string, number> {
  const out = new Map<string, number>();
  const start = report.search(/^## Counts\s*$/m);
  if (start < 0) return out;
  for (const line of report.slice(start).split('\n').slice(1)) {
    if (/^## /.test(line)) break;
    const m = /^\| (.*?) \| (-?\d+) \|$/.exec(line);
    if (m) out.set(m[1].replace(/\s*\(\d+%\)/, '').replace(/\\\|/g, '|'), Number(m[2]));
  }
  return out;
}

const code = (s: string) => `\`${s}\``;

function section(title: string, items: string[]): string[] {
  if (!items.length) return [];
  const shown = items.slice(0, MAX_ITEMS).map((i) => `- ${i}`);
  if (items.length > MAX_ITEMS) shown.push(`- … and ${items.length - MAX_ITEMS} more`);
  return [`### ${title} (${items.length})`, '', ...shown, ''];
}

function countsTable(before: Map<string, number>, after: Map<string, number>): string[] {
  const labels = Array.from(new Set([...before.keys(), ...after.keys()]));
  if (!labels.length) return [];
  const cell = (n?: number) => (n === undefined ? '-' : String(n));
  const delta = (a?: number, b?: number) => (a === undefined || b === undefined ? '' : b === a ? '0' : `${b > a ? '+' : ''}${b - a}`);
  return [
    '### report.md counts',
    '',
    '| | Before | After | Change |',
    '| --- | ---: | ---: | ---: |',
    ...labels.map((l) => `| ${l.replace(/\|/g, '\\|')} | ${cell(before.get(l))} | ${cell(after.get(l))} | ${delta(before.get(l), after.get(l))} |`),
    '',
  ];
}

export function renderDiff(before: NetworkLike, after: NetworkLike, oldReport: string, newReport: string): string {
  const d = diffNetworks(before, after);
  const routeLine = (r: Route) => `${code(r.number)} (${code(r.id)})`;
  const stopLine = (s: Stop) => `${s.name.en} (${code(s.id)})`;
  const changes = [
    ...section('Routes added', d.routesAdded.map(routeLine)),
    ...section('Routes removed', d.routesRemoved.map(routeLine)),
    ...section('Routes renumbered', d.routesRenumbered.map((r) => `${code(r.from)} to ${code(r.to)}`)),
    ...section('Stops added', d.stopsAdded.map(stopLine)),
    ...section('Stops removed', d.stopsRemoved.map(stopLine)),
    ...section(`Stops moved more than ${MOVED_METERS} m`, d.stopsMoved.map((m) => `${m.name} (${code(m.id)}): ${m.meters} m`)),
  ];
  const head = [
    '## Monthly data refresh',
    '',
    'Re-fetched `data/raw/` and rebuilt `public/data/network.json` and `data/report.md`. Nothing deploys until this is merged, and a human should look first: a changed route list can break trips people rely on.',
    '',
    ...(changes.length ? changes : ['No route or stop changes.', '']),
    ...countsTable(countsOf(oldReport), countsOf(newReport)),
  ].join('\n');

  const open = '<details>\n<summary>Full report.md</summary>\n\n';
  const close = '\n\n</details>\n';
  const note = '\n\n_report.md truncated to fit the pull request body; see the file in this branch._';
  const room = MAX_BODY - head.length - open.length - close.length - 1;
  const report = newReport.length <= room ? newReport.trimEnd() : newReport.slice(0, Math.max(0, room - note.length)).trimEnd() + note;
  return `${head}\n${open}${report}${close}`;
}

function main(argv: string[]): void {
  if (argv.length !== 4) {
    console.error('usage: tsx scripts/data-diff.ts <old network.json> <new network.json> <old report.md> <new report.md>');
    process.exit(2);
  }
  const [oldNet, newNet, oldRep, newRep] = argv;
  const json = (p: string) => JSON.parse(readFileSync(p, 'utf8')) as NetworkLike;
  process.stdout.write(renderDiff(json(oldNet), json(newNet), readFileSync(oldRep, 'utf8'), readFileSync(newRep, 'utf8')));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
