import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BLOG_FILE, BLOG_PAGE_FILE, BLOG_SOURCE, BLOG_URL, parseBlog, run } from '../../scripts/fetch-mangaloreindia';
import { sha256, USER_AGENT } from '../../scripts/fetch-raw';

const row = (number: string, stops: string) => `<tr><td><div><b><span>${number}</span></b></div></td><td><div><span>${stops}</span></div></td></tr>`;
const page = (routes: string) =>
  '<html><body><div class="post-body"><p>Short forms for State Bank - St. Bnk</p>' +
  `<table><tbody><tr><td><b>City Bus Route No.</b></td><td><b>Starting Point to Destination</b></td></tr>${routes}</tbody></table>` +
  '<p>KSRTC and Private Bus timings - Mangalore to Mudipu: 6.40, 6.45</p>' +
  `<table><tbody><tr><td>Distance from Mangalore (in KM)</td><td>To Some Important Destinations</td></tr>${row('33', 'Bantwal')}${row('58', 'Udupi, Manipal')}</tbody></table>` +
  '</div></body></html>';

describe('parseBlog', () => {
  test('reads each route row of the city bus table as its number and its stops in order', () => {
    expect(parseBlog(page(row('1A', 'St. Bnk, Hampankatta, L.bagh,   Lady Hill')))).toEqual([{ number: '1A', stops: ['St. Bnk', 'Hampankatta', 'L.bagh', 'Lady Hill'] }]);
  });

  test('gives each number of a shared row the same stops, and writes numbers without spaces', () => {
    expect(parseBlog(page(row('17A,17B', 'St. Bnk, PVS') + row('31 B', 'St. Bnk, Dambel') + row('7 ', 'St. Bnk, Urva Stores')))).toEqual([
      { number: '17A', stops: ['St. Bnk', 'PVS'] },
      { number: '17B', stops: ['St. Bnk', 'PVS'] },
      { number: '31B', stops: ['St. Bnk', 'Dambel'] },
      { number: '7', stops: ['St. Bnk', 'Urva Stores'] },
    ]);
  });

  test('keeps a number listed twice as two entries', () => {
    expect(parseBlog(page(row('13A', 'St. Bnk, Kottara') + row('13A', 'Kunjathbail, Kavoor')))).toHaveLength(2);
  });

  test('joins words its markup splits, reads a comma after a lone letter as a full stop, and drops empty stops and a final full stop', () => {
    const stops = 'Faln<span>ee</span>r, K.S,R.T.C, L,bagh, Kankanadi,Vamanjuru, Saripalla., Thokkottu,<br />';
    expect(parseBlog(page(row('15B', stops)))[0].stops).toEqual(['Falneer', 'K.S.R.T.C', 'L.bagh', 'Kankanadi', 'Vamanjuru', 'Saripalla', 'Thokkottu']);
  });

  test('decodes entities and ignores Word comments', () => {
    expect(parseBlog(page(row('1', '<!--[if gte mso 9]><xml>x</xml><![endif]-->St.&nbsp;Bnk, Car&nbsp;Street')))[0].stops).toEqual(['St. Bnk', 'Car Street']);
  });

  test('skips the distance table, the timings and rows whose first cell is no route number', () => {
    expect(parseBlog(page(row('Route', 'St. Bnk, PVS'))).map((r) => r.number)).toEqual([]);
  });

  test('throws on a page without the city bus table', () => {
    expect(() => parseBlog('<html><body>Not found</body></html>')).toThrow(/City Bus Route No/);
  });
});

describe('run', () => {
  afterEach(() => vi.restoreAllMocks());

  test('fetches the one page once, then writes it, its routes and its manifest entry next to the other sources', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fetch-blog-'));
    const kept = { name: 'MangaluruBus', url: 'https://m', licence: 'x', fetched: '2026-12-08', sha256: 'x', file: 'm.json' };
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify({ sources: [kept] }));
    const html = page(row('1A', 'St. Bnk, L.bagh'));
    const fetchImpl = vi.fn(async (_url: string, _init?: { headers: Record<string, string> }) => new Response(html));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const routes = await run(dir, { fetchImpl });
      expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([BLOG_URL]);
      expect(fetchImpl.mock.calls[0][1]!.headers['User-Agent']).toBe(USER_AGENT);
      expect(await readFile(path.join(dir, BLOG_PAGE_FILE), 'utf8')).toBe(html);
      expect(JSON.parse(await readFile(path.join(dir, BLOG_FILE), 'utf8'))).toEqual(routes);
      const { sources } = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
      expect(sources).toEqual([kept, expect.objectContaining({ name: BLOG_SOURCE, url: BLOG_URL, sha256: sha256(html), file: BLOG_PAGE_FILE })]);
      expect(sources[1].licence).not.toMatch(/permission/i);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('writes nothing when the page lists no routes', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fetch-blog-'));
    try {
      await expect(run(dir, { fetchImpl: async () => new Response(page('')) })).rejects.toThrow(/no routes/);
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
