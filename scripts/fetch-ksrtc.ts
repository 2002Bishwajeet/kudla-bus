// Snapshot KSRTC's Mangaluru bus stand timetable into data/raw/ (#142), only once data/manual/sources.json says KSRTC permitted it.
// Run: npm run data:fetch:ksrtc. Needs pdftotext and pdfinfo (poppler-utils).
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseTimetable, TIMETABLE_URL, type ManualSources } from './data/ksrtc-timetable';
import { fetchWithRetry, RAW_DIR, sha256, updateManifest, utcDate, type FetchDeps } from './fetch-raw';

export const KSRTC_FILE = 'ksrtc/mangaluru-timetable.txt';
const KSRTC_SOURCE = 'KSRTC: Mangaluru bus stand departure details';
const KSRTC_LICENCE = 'Timings: KSRTC (ksrtc.karnataka.gov.in), used with permission';

/** The PDF as `pdftotext -layout` text under an "Exported: YYYY-MM-DD" line taken from its creation date. */
async function pdfText(pdf: Uint8Array, dir: string): Promise<string> {
  const file = path.join(dir, 'timetable.pdf');
  await writeFile(file, pdf);
  const exported = /^CreationDate:\s+(\d{4}-\d{2}-\d{2})/m.exec(execFileSync('pdfinfo', ['-isodates', file], { encoding: 'utf8' }))?.[1];
  return `Exported: ${exported}\n${execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' })}`;
}

export async function run(dir: string = RAW_DIR, deps: FetchDeps = {}): Promise<void> {
  const sources: ManualSources = JSON.parse(await readFile(path.join(dir, '..', 'manual', 'sources.json'), 'utf8'));
  if (!sources.ksrtcTimetable.permitted) throw new Error('KSRTC has not permitted re-publishing its timetable: ksrtcTimetable.permitted is false in data/manual/sources.json');
  const pdf = new Uint8Array(await (await fetchWithRetry(TIMETABLE_URL, {}, deps)).arrayBuffer());
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'ksrtc-'));
  const content = await pdfText(pdf, tmp).finally(() => rm(tmp, { recursive: true, force: true }));
  const { exported, rows } = parseTimetable(content);
  if (!rows.length) throw new Error('KSRTC timetable has no departure rows; not saving');
  await mkdir(path.join(dir, path.dirname(KSRTC_FILE)), { recursive: true });
  await writeFile(path.join(dir, KSRTC_FILE), content);
  await updateManifest(dir, [{ name: KSRTC_SOURCE, url: TIMETABLE_URL, licence: KSRTC_LICENCE, fetched: utcDate(), sha256: sha256(content), file: KSRTC_FILE }]);
  console.log(`ksrtc: ${rows.length} departures, exported ${exported}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
