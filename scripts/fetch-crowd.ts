// npm run data:crowd: rider stop marks from the report worker → data/manual/boarding.json, then rebuild with a "Rider marks" report section (#186).
import { readFile, writeFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Network } from '../src/types';
import { buildData, ID_HISTORY_FILE, NETWORK_FILE, REPORT_FILE, ROOT } from './build-data';
import { crowd, renderCrowd, type CrowdReport } from './data/crowd';
import type { ManualBoarding } from './data/merge';
import { fetchWithRetry, type FetchDeps } from './fetch-raw';

const BOARDING_FILE = 'data/manual/boarding.json';
const EVERY_REPORT = new Date(0).toISOString();

type Env = Partial<Record<'REPORTS_URL' | 'ADMIN_TOKEN', string>>;

/** Fetch every report, add the new boarding points to boarding.json and return the report section. */
export async function run(root: string, env: Env, fetchImpl?: FetchDeps['fetchImpl']): Promise<{ boarding: ManualBoarding[]; section: string }> {
  const { REPORTS_URL, ADMIN_TOKEN } = env;
  if (!REPORTS_URL || !ADMIN_TOKEN) throw new Error("REPORTS_URL and ADMIN_TOKEN are not set: set them to the worker's /reports URL and admin token to import rider marks.");
  const url = new URL(REPORTS_URL);
  url.searchParams.set('since', EVERY_REPORT);
  const res = await fetchWithRetry(url.href, { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } }, { fetchImpl });
  const reports: CrowdReport[] = await res.json();

  const network: Pick<Network, 'stops' | 'moved'> = JSON.parse(await readFile(path.join(root, NETWORK_FILE), 'utf8'));
  const stops = new Map(network.stops.map((s) => [s.id, { lat: s.lat, lon: s.lon }]));
  for (const [old, now] of Object.entries(network.moved.stop ?? {})) if (stops.has(now)) stops.set(old, stops.get(now)!);
  const existing: ManualBoarding[] = JSON.parse(await readFile(path.join(root, BOARDING_FILE), 'utf8'));

  const result = crowd(reports, stops, existing);
  const boarding = [...existing, ...result.points];
  await writeFile(path.join(root, BOARDING_FILE), JSON.stringify(boarding, null, 2) + '\n');
  console.log(`crowd: ${reports.length} reports, ${result.points.length} new boarding points, ${result.candidates.length} candidates, ${result.far.length} far marks`);
  return { boarding, section: renderCrowd(result) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(ROOT, process.env)
    .then(({ section }) => {
      const { network, report, idHistory } = buildData();
      writeFileSync(path.join(ROOT, NETWORK_FILE), network);
      writeFileSync(path.join(ROOT, REPORT_FILE), `${report}\n${section}`);
      writeFileSync(path.join(ROOT, ID_HISTORY_FILE), idHistory);
      console.log(`wrote ${BOARDING_FILE}, ${NETWORK_FILE}, ${REPORT_FILE} and ${ID_HISTORY_FILE}`);
    })
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
