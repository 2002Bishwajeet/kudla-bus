// Build public/data/network.json and data/report.md from data/raw/ + data/manual/ (docs/SPEC.md → Data pipeline).
// Run: npm run data:build. Reads only local files, so the same inputs always give byte-identical outputs.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KSRTC_FILE } from './fetch-ksrtc';
import { MBUS_FILE } from './fetch-mangalurubus';
import { FILES } from './fetch-raw';
import type { Network } from '../src/types';
import type { IdChange } from './data/ids';
import { TIMETABLE_URL, type ManualSources } from './data/ksrtc-timetable';
import { buildNetwork, type ManualData, type Previous, type RawData, type Report } from './data/merge';
import { renderReport } from './data/report';
import { validateNetwork } from './data/validate';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const NETWORK_FILE = 'public/data/network.json';
export const REPORT_FILE = 'data/report.md';
export const ID_HISTORY_FILE = 'data/manual/id-history.json';

const MANUAL = ['aliases', 'stops', 'ksrtc', 'gaps', 'corrections', 'timings', 'fares', 'boarding'] as const;

function read(root: string, file: string): string {
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch {
    throw new Error(`${file} is missing; run npm run data:fetch and npm run data:fetch:mbus first`);
  }
}

/** The validated network, the facts behind report.md and the id history, from the inputs and the network.json they replace. */
export function build(root: string = ROOT): { network: Network; report: Report; idHistory: IdChange[] } {
  const sources: ManualSources = JSON.parse(read(root, 'data/manual/sources.json'));
  const manifest: RawData['manifest'] = JSON.parse(read(root, `data/raw/${FILES.manifest}`));
  const raw: RawData = {
    wikipedia: read(root, `data/raw/${FILES.wikipedia}`),
    csv: read(root, `data/raw/${FILES.csv}`),
    overpass: JSON.parse(read(root, `data/raw/${FILES.overpass}`)),
    mangalurubus: JSON.parse(read(root, `data/raw/${MBUS_FILE}`)),
    manifest: { sources: manifest.sources.filter((s) => sources.ksrtcTimetable.permitted || s.url !== TIMETABLE_URL) },
    ...(sources.ksrtcTimetable.permitted && { ksrtcTimetable: read(root, `data/raw/${KSRTC_FILE}`) }),
  };
  const manual = {
    ...Object.fromEntries(MANUAL.map((m) => [m, JSON.parse(read(root, `data/manual/${m}.json`))])),
    idHistory: JSON.parse(read(root, ID_HISTORY_FILE)),
  } as ManualData;
  const previous: Previous = JSON.parse(read(root, NETWORK_FILE));
  const built = buildNetwork(raw, manual, previous);
  const errors = validateNetwork(built.network);
  if (errors.length) throw new Error(`network.json failed validation:\n  ${errors.join('\n  ')}`);
  return built;
}

/** The outputs as the exact text written to disk. */
export function buildData(root: string = ROOT): { network: string; report: string; idHistory: string } {
  const { network, report, idHistory } = build(root);
  // One-space indent keeps the monthly refresh diff readable for about 5% more gzipped bytes.
  return { network: JSON.stringify(network, null, 1) + '\n', report: renderReport(report), idHistory: JSON.stringify(idHistory, null, 1) + '\n' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { network, report, idHistory } = buildData();
    writeFileSync(path.join(ROOT, NETWORK_FILE), network);
    writeFileSync(path.join(ROOT, REPORT_FILE), report);
    writeFileSync(path.join(ROOT, ID_HISTORY_FILE), idHistory);
    console.log(`wrote ${NETWORK_FILE} (${Buffer.byteLength(network)} bytes), ${REPORT_FILE} and ${ID_HISTORY_FILE}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
