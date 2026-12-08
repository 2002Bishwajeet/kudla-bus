// Summarise a monthly data refresh for the PR body (docs/SPEC.md → Data pipeline → Monthly refresh).
// Usage: tsx scripts/data-diff.ts <old network.json> <new network.json> <old report.md> <new report.md>  (markdown on stdout)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Network, Route, Stop } from '../src/types';

export type NetworkLike = Pick<Network, 'stops' | 'routes'>;

export interface Diff {
  routesAdded: Route[];
  routesRemoved: Route[];
  routesRenumbered: { from: string; to: string }[];
  stopsAdded: Stop[];
  stopsRemoved: Stop[];
  stopsMoved: { id: string; name: string; meters: number }[];
}

export const MOVED_METERS = 50;
/** GitHub rejects PR bodies over 65536 characters. */
export const MAX_BODY = 60000;
const MAX_ITEMS = 50;

function meters(a: Stop, b: Stop): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}

const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));

export function diffNetworks(before: NetworkLike, after: NetworkLike): Diff {
  const oldRoutes = byId(before.routes);
  const newRoutes = byId(after.routes);
  let routesAdded = after.routes.filter((r) => !oldRoutes.has(r.id));
  let routesRemoved = before.routes.filter((r) => !newRoutes.has(r.id));

  // Route ids come from the number, so a renumbering shows up as one removed and one added route.
  // Pair them when the new route remembers the old number, or the old route had the new number.
  const routesRenumbered: Diff['routesRenumbered'] = [];
  for (const old of [...routesRemoved]) {
    const to = routesAdded.find((n) => n.oldNumber === old.number || n.number === old.oldNumber || (!!old.oldNumber && n.oldNumber === old.oldNumber));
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
    const m = meters(old, s);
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

/** The "Counts" table of report.md as label to number. The "(36%)" in a label is dropped so it can match across runs. */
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
