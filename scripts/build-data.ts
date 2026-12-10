// Build public/data/network.json and data/report.md from data/raw/ + data/manual/ (docs/SPEC.md → Data pipeline).
// Run: npm run data:build. Reads only local files, so the same inputs always give byte-identical outputs.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KSRTC_FILE } from './fetch-ksrtc';
import { BLOG_FILE } from './fetch-mangaloreindia';
import { MBUS_FILE } from './fetch-mangalurubus';
import { FILES, PLACES_SOURCE, type SlimElement } from './fetch-raw';
import type { Network, PlacesFile } from '../src/types';
import type { IdChange } from './data/ids';
import { TIMETABLE_URL, type ManualSources } from './data/ksrtc-timetable';
import { buildNetwork, type ManualData, type Previous, type RawData, type Report } from './data/merge';
import { buildPlaces } from './data/places';
import { renderReport } from './data/report';
import { validateNetwork } from './data/validate';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const NETWORK_FILE = 'public/data/network.json';
export const PLACES_FILE = 'public/data/places.json';
export const REPORT_FILE = 'data/report.md';
export const ID_HISTORY_FILE = 'data/manual/id-history.json';

const MANUAL = ['aliases', 'stops', 'ksrtc', 'gaps', 'corrections', 'timings', 'fares', 'boarding'] as const;

function read(root: string, file: string): string {
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch {
    throw new Error(`${file} is missing; run npm run data:fetch, npm run data:fetch:mbus and npm run data:fetch:blog first`);
  }
}

/** The validated network, the searchable places, the facts behind report.md and the id history, from the inputs and the network.json they replace. */
export function build(root: string = ROOT): { network: Network; places: PlacesFile; report: Report; idHistory: IdChange[] } {
  const sources: ManualSources = JSON.parse(read(root, 'data/manual/sources.json'));
  const manifest: RawData['manifest'] = JSON.parse(read(root, `data/raw/${FILES.manifest}`));
  const raw: RawData = {
    wikipedia: read(root, `data/raw/${FILES.wikipedia}`),
    csv: read(root, `data/raw/${FILES.csv}`),
    overpass: JSON.parse(read(root, `data/raw/${FILES.overpass}`)),
    mangalurubus: JSON.parse(read(root, `data/raw/${MBUS_FILE}`)),
    blog: JSON.parse(read(root, `data/raw/${BLOG_FILE}`)),
    manifest: { sources: manifest.sources.filter((s) => s.name !== PLACES_SOURCE && (sources.ksrtcTimetable.permitted || s.url !== TIMETABLE_URL)) },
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
  const placesRaw: { elements: SlimElement[] } = JSON.parse(read(root, `data/raw/${FILES.places}`));
  const placesFetched = manifest.sources.find((s) => s.name === PLACES_SOURCE)!.fetched;
  return { ...built, places: buildPlaces(placesRaw.elements, built.network, placesFetched) };
}

/** The outputs as the exact text written to disk. */
export function buildData(root: string = ROOT): { network: string; places: string; report: string; idHistory: string } {
  const { network, places, report, idHistory } = build(root);
  // One-space indent keeps the monthly refresh diff readable for about 5% more gzipped bytes.
  const json = (x: unknown) => JSON.stringify(x, null, 1) + '\n';
  return { network: json(network), places: json(places), report: renderReport(report), idHistory: json(idHistory) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { network, places, report, idHistory } = buildData();
    writeFileSync(path.join(ROOT, NETWORK_FILE), network);
    writeFileSync(path.join(ROOT, PLACES_FILE), places);
    writeFileSync(path.join(ROOT, REPORT_FILE), report);
    writeFileSync(path.join(ROOT, ID_HISTORY_FILE), idHistory);
    console.log(`wrote ${NETWORK_FILE} (${Buffer.byteLength(network)} bytes), ${PLACES_FILE} (${Buffer.byteLength(places)} bytes), ${REPORT_FILE} and ${ID_HISTORY_FILE}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
