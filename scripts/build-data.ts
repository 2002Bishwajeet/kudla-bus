// Build public/data/network.json and data/report.md from data/raw/ + data/manual/ (docs/SPEC.md → Data pipeline).
// Run: npm run data:build. Reads only local files, so the same inputs always give byte-identical outputs.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MBUS_FILE } from './fetch-mangalurubus';
import { FILES } from './fetch-raw';
import type { Network } from '../src/types';
import { buildNetwork, type ManualData, type RawData, type Report } from './data/merge';
import { renderReport } from './data/report';
import { validateNetwork } from './data/validate';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const NETWORK_FILE = 'public/data/network.json';
export const REPORT_FILE = 'data/report.md';

const MANUAL = ['aliases', 'stops', 'ksrtc', 'gaps', 'corrections', 'timings', 'fares'] as const;

function read(root: string, file: string): string {
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch {
    throw new Error(`${file} is missing; run npm run data:fetch and npm run data:fetch:mbus first`);
  }
}

/** The validated network and the facts behind report.md. */
export function build(root: string = ROOT): { network: Network; report: Report } {
  const raw: RawData = {
    wikipedia: read(root, `data/raw/${FILES.wikipedia}`),
    csv: read(root, `data/raw/${FILES.csv}`),
    overpass: JSON.parse(read(root, `data/raw/${FILES.overpass}`)),
    mangalurubus: JSON.parse(read(root, `data/raw/${MBUS_FILE}`)),
    manifest: JSON.parse(read(root, `data/raw/${FILES.manifest}`)),
  };
  const manual = Object.fromEntries(MANUAL.map((m) => [m, JSON.parse(read(root, `data/manual/${m}.json`))])) as unknown as ManualData;
  const built = buildNetwork(raw, manual);
  const errors = validateNetwork(built.network);
  if (errors.length) throw new Error(`network.json failed validation:\n  ${errors.join('\n  ')}`);
  return built;
}

/** The outputs as the exact text written to disk. */
export function buildData(root: string = ROOT): { network: string; report: string } {
  const { network, report } = build(root);
  // One-space indent keeps the monthly refresh diff readable for about 5% more gzipped bytes.
  return { network: JSON.stringify(network, null, 1) + '\n', report: renderReport(report) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { network, report } = buildData();
    writeFileSync(path.join(ROOT, NETWORK_FILE), network);
    writeFileSync(path.join(ROOT, REPORT_FILE), report);
    console.log(`wrote ${NETWORK_FILE} (${Buffer.byteLength(network)} bytes) and ${REPORT_FILE}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
