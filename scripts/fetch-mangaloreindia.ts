import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanNumber, decodeEntities } from './data/parse';
import { fetchWithRetry, RAW_DIR, sha256, updateManifest, utcDate, type FetchDeps } from './fetch-raw';

export const BLOG_URL = 'https://mangaloreindia.blogspot.com/p/local-bus-transport.html';
export const BLOG_PAGE_FILE = 'mangaloreindia/local-bus-transport.html';
export const BLOG_FILE = 'mangaloreindia/routes.json';
export const BLOG_SOURCE = 'Mangalore India blog: Local bus transport';
export const BLOG_LICENCE = 'Taken from its public page, with credit; not under an open licence';

export interface BlogRoute {
  number: string;
  stops: string[];
}

const text = (html: string) =>
  decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(br|\/div|\/p)\b[^>]*>/gi, ' ')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
const NUMBERS = /^\d+[A-Z]?(,\d+[A-Z]?)*$/;

/** "K.S,R.T.C" and "L,bagh": a comma right after a lone letter is a typo for a full stop, not a new stop. */
function splitStops(cell: string): string[] {
  const stops: string[] = [];
  for (const part of cell.split(',')) {
    const prev = stops[stops.length - 1];
    if (prev !== undefined && /(^|[ .])[A-Za-z]$/.test(prev) && /^\S/.test(part)) stops[stops.length - 1] = `${prev}.${part}`;
    else stops.push(part);
  }
  return stops.map((s) => s.trim().replace(/\.$/, '')).filter(Boolean);
}

/** The rows of its "City Bus Route No." table, one entry per number ("17A,17B" is two); its KSRTC timing and distance sections are skipped. */
export function parseBlog(html: string): BlogRoute[] {
  const table = Array.from(html.matchAll(/<table[\s\S]*?<\/table>/gi), (m) => m[0]).find((t) => /City Bus Route No/i.test(text(t)));
  if (!table) throw new Error('Mangalore India page has no "City Bus Route No." table');
  return Array.from(table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)).flatMap(([, tr]) => {
    const cells = Array.from(tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi), (c) => text(c[1]));
    const numbers = cleanNumber(cells[0] ?? '');
    if (cells.length !== 2 || !NUMBERS.test(numbers)) return [];
    const stops = splitStops(cells[1]);
    return numbers.split(',').map((number) => ({ number, stops }));
  });
}

/** Fetch the one page once, then write it, its parsed routes and its manifest entry. */
export async function run(dir: string = RAW_DIR, deps: FetchDeps = {}): Promise<BlogRoute[]> {
  const html = await (await fetchWithRetry(BLOG_URL, {}, deps)).text();
  const routes = parseBlog(html);
  if (!routes.length) throw new Error('Mangalore India page listed no routes; not saving');
  await mkdir(path.join(dir, path.dirname(BLOG_FILE)), { recursive: true });
  await writeFile(path.join(dir, BLOG_PAGE_FILE), html);
  await writeFile(path.join(dir, BLOG_FILE), JSON.stringify(routes, null, 1) + '\n');
  await updateManifest(dir, [{ name: BLOG_SOURCE, url: BLOG_URL, licence: BLOG_LICENCE, fetched: utcDate(), sha256: sha256(html), file: BLOG_PAGE_FILE }]);
  console.log(`mangaloreindia: ${routes.length} routes, ${new Set(routes.map((r) => r.number)).size} numbers`);
  return routes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
