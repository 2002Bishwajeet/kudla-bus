import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noLongerRuns, problem } from '../src/report';
import worker, { type Env } from '../worker/src/index';

const APP = 'https://mangalorebus.in';
const API = 'https://reports.example';

function fakeD1(db: DatabaseSync): Env['DB'] {
  return {
    prepare(sql) {
      const statement = (args: SQLInputValue[]) => ({
        bind: (...more: unknown[]) => statement([...args, ...(more as SQLInputValue[])]),
        first: async <T>() => (db.prepare(sql).get(...args) ?? null) as T | null,
        all: async <T>() => ({ results: db.prepare(sql).all(...args) as T[] }),
        run: async () => {
          db.prepare(sql).run(...args);
        },
      });
      return statement([]);
    },
  };
}

function setup({ ipAllowed = true, origins = '', github = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('worker/schema.sql', 'utf8'));
  const ipKeys: string[] = [];
  const waits: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) };
  const env: Env = {
    DB: fakeD1(db),
    IP_LIMIT: {
      limit: async ({ key }) => {
        ipKeys.push(key);
        return { success: ipAllowed };
      },
    },
    ADMIN_TOKEN: 'secret-token',
    RIDER_SALT: 'rider-salt',
    APP_ORIGINS: origins,
    ...(github && { GITHUB_TOKEN: 'gh-token', GITHUB_REPO: '2002Bishwajeet/mangalore-bus' }),
  };
  const call = (path: string, init: RequestInit = {}) => worker.fetch(new Request(API + path, init), env, ctx);
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    call('/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: APP, 'CF-Connecting-IP': '203.0.113.7', ...headers },
      body: JSON.stringify(body),
    });
  const settle = () => Promise.all(waits);
  return { db, env, ipKeys, waits, call, post, settle };
}

const mark = { kind: 'stop-mark', appVersion: '1.0.0', lat: 12.8679, lon: 74.8389, accuracy: 12, stopId: 'balebail', route: '9', clientId: 'c-0123456789abcdef' };

describe('POST /reports', () => {
  it('stores a valid stop mark and answers 201 with its id', async () => {
    const { db, post } = setup();
    const res = await post(mark);
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: number };
    const row = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
    expect(row).toMatchObject({ kind: 'stop-mark', app_version: '1.0.0', lat: 12.8679, lon: 74.8389, accuracy: 12, stop_id: 'balebail', route: '9', toward: null, text: null, status: 'new' });
  });

  it('stores where a stop mark came from: gps when the app does not say, or a spot picked on the map (#244)', async () => {
    const { db, post } = setup();
    await post(mark);
    const { accuracy: _, ...picked } = mark;
    expect((await post({ ...picked, source: 'map' })).status).toBe(201);
    expect(db.prepare('SELECT source, accuracy FROM reports ORDER BY id').all().map((r) => ({ ...r }))).toEqual([
      { source: 'gps', accuracy: 12 },
      { source: 'map', accuracy: null },
    ]);
  });

  it('stores a null source as gps rather than failing the insert', async () => {
    const { db, post } = setup();
    expect((await post({ ...mark, source: null })).status).toBe(201);
    expect((await post({ kind: 'problem', appVersion: '1.0.0', text: 'Closed', clientId: mark.clientId, source: null })).status).toBe(201);
    expect(db.prepare('SELECT source FROM reports ORDER BY id').all().map((r) => ({ ...r }))).toEqual([{ source: 'gps' }, { source: 'gps' }]);
  });

  it('rejects a source other than gps or map, and a source on a problem report, with 400', async () => {
    const { db, post } = setup();
    expect((await post({ ...mark, source: 'wifi' })).status).toBe(400);
    expect((await post({ kind: 'problem', appVersion: '1.0.0', text: 'Closed', clientId: mark.clientId, source: 'map' })).status).toBe(400);
    expect(db.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 0 });
  });

  it('stores a problem report without a location', async () => {
    const { post } = setup();
    expect((await post({ kind: 'problem', appVersion: '1.0.0', route: '37A', text: 'Does not stop at Kankanadi', clientId: mark.clientId })).status).toBe(201);
  });

  it('fails closed with 503 and stores nothing when RIDER_SALT is not set', async () => {
    const { db, env, post } = setup();
    env.RIDER_SALT = '';
    expect((await post(mark)).status).toBe(503);
    expect(db.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 0 });
  });

  it('never stores the IP address', async () => {
    const { db, post } = setup();
    await post(mark);
    expect(JSON.stringify(db.prepare('SELECT * FROM reports').all())).not.toContain('203.0.113.7');
  });

  it.each([
    ['a stop mark outside Mangaluru', { ...mark, lat: 12.97, lon: 77.59 }],
    ['a stop mark without coordinates', { ...mark, lat: undefined, lon: undefined }],
    ['an unknown kind', { ...mark, kind: 'praise' }],
    ['a missing clientId', { ...mark, clientId: undefined }],
    ['a latitude that is a string', { ...mark, lat: '12.86' }],
    ['a negative accuracy', { ...mark, accuracy: -1 }],
    ['text longer than 1000 characters', { ...mark, text: 'x'.repeat(1001) }],
  ])('rejects %s with 400', async (_, body) => {
    const { db, post } = setup();
    expect((await post(body)).status).toBe(400);
    expect(db.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 0 });
  });

  it('rejects a body that is not JSON with 400', async () => {
    const { call } = setup();
    expect((await call('/reports', { method: 'POST', body: '{' })).status).toBe(400);
  });

  it('answers 429 after 30 reports from one clientId in an hour', async () => {
    const { post } = setup();
    for (let i = 0; i < 30; i++) expect((await post(mark)).status).toBe(201);
    expect((await post(mark)).status).toBe(429);
    expect((await post({ ...mark, clientId: 'c-another-phone' })).status).toBe(201);
  });

  it('holds the hourly cap when reports from one clientId arrive at once', async () => {
    const { db, post } = setup();
    for (let i = 0; i < 29; i++) await post(mark);
    const statuses = (await Promise.all(Array.from({ length: 5 }, () => post(mark)))).map((r) => r.status);
    expect(statuses.sort()).toEqual([201, 429, 429, 429, 429]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 30 });
  });

  it('forgets reports older than an hour when counting', async () => {
    const { db, post } = setup();
    for (let i = 0; i < 30; i++) await post(mark);
    db.exec("UPDATE reports SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-61 minutes')");
    expect((await post(mark)).status).toBe(201);
  });

  it('answers 429 when the IP limit is hit, keyed by the connecting IP', async () => {
    const { db, ipKeys, post } = setup({ ipAllowed: false });
    expect((await post(mark)).status).toBe(429);
    expect(ipKeys).toEqual(['203.0.113.7']);
    expect(db.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 0 });
  });
});

describe('GET /reports', () => {
  it('answers 401 without the admin token', async () => {
    const { call, post } = setup();
    await post(mark);
    expect((await call('/reports')).status).toBe(401);
    expect((await call('/reports', { headers: { Authorization: 'Bearer wrong' } })).status).toBe(401);
  });

  it('returns the reports since a time, without the clientId, with the token', async () => {
    const { db, call, post } = setup();
    await post(mark);
    db.exec("UPDATE reports SET created_at = '2026-01-01T00:00:00.000Z'");
    await post({ ...mark, stopId: 'pumpwell' });
    const res = await call('/reports?since=2026-06-01T00:00:00Z', { headers: { Authorization: 'Bearer secret-token' } });
    expect(res.status).toBe(200);
    const reports = (await res.json()) as Record<string, unknown>[];
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ id: 2, kind: 'stop-mark', appVersion: '1.0.0', stopId: 'pumpwell', source: 'gps', status: 'new' });
    expect(reports[0]).not.toHaveProperty('clientId');
    expect(reports[0]).not.toHaveProperty('client_id');
  });

  it('exports one anonymous rider key per clientId, never the clientId', async () => {
    const { call, post } = setup();
    await post(mark);
    await post({ ...mark, stopId: 'pumpwell' });
    await post({ ...mark, clientId: 'c-another-phone' });
    const res = await call('/reports', { headers: { Authorization: 'Bearer secret-token' } });
    const reports = (await res.json()) as { rider: string }[];
    expect(reports[0].rider).toMatch(/^[0-9a-f]{16}$/);
    expect(reports[1].rider).toBe(reports[0].rider);
    expect(reports[2].rider).not.toBe(reports[0].rider);
    expect(JSON.stringify(reports)).not.toContain(mark.clientId);
    expect(JSON.stringify(reports)).not.toContain('c-another-phone');
  });

  it('rejects a since that is not a date with 400', async () => {
    const { call } = setup();
    expect((await call('/reports?since=yesterday', { headers: { Authorization: 'Bearer secret-token' } })).status).toBe(400);
  });
});

describe('CORS', () => {
  it('allows the app origin', async () => {
    const { post } = setup();
    expect((await post(mark)).headers.get('Access-Control-Allow-Origin')).toBe(APP);
  });

  it('answers a preflight from an allowed origin', async () => {
    const { call } = setup();
    const res = await call('/reports', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  });

  it.each(['https://mangalorebus.in', 'https://www.mangalorebus.in'])('allows %s without APP_ORIGINS (#230)', async (origin) => {
    const { post } = setup();
    expect((await post(mark, { Origin: origin })).headers.get('Access-Control-Allow-Origin')).toBe(origin);
  });

  it('serves on api.mangalorebus.in only, with no workers.dev URL (#230)', () => {
    const toml = readFileSync('worker/wrangler.toml', 'utf8');
    expect(toml).toMatch(/^workers_dev = false$/m);
    expect(toml).toMatch(/^routes = \[\{ pattern = "api\.mangalorebus\.in", custom_domain = true \}\]$/m);
  });

  it('allows the origins in APP_ORIGINS', async () => {
    const { post } = setup({ origins: 'https://staging.example, https://preview.example' });
    expect((await post(mark, { Origin: 'https://preview.example' })).headers.get('Access-Control-Allow-Origin')).toBe('https://preview.example');
  });

  it('gives a disallowed origin no CORS header', async () => {
    const { call, post } = setup();
    expect((await post(mark, { Origin: 'https://evil.example' })).headers.get('Access-Control-Allow-Origin')).toBeNull();
    const preflight = await call('/reports', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('GET /resolve', () => {
  afterEach(() => vi.unstubAllGlobals());

  const SHORT = 'https://maps.app.goo.gl/AbCd123';
  const PLACE = 'https://www.google.com/maps/place/Kadri+Park/@12.8862,74.8551,17z';
  const redirect = (to: string) => new Response('<html>moved</html>', { status: 302, headers: { Location: to } });
  const resolve = (link: string, call = setup().call) => call(`/resolve?url=${encodeURIComponent(link)}`, { headers: { Origin: APP } });

  function fakeFetch(answer: (url: string) => Response) {
    const get = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.redirect).toBe('manual');
      return answer(url);
    });
    vi.stubGlobal('fetch', get);
    return get;
  }

  it("follows a short link's redirects to the point in the URL it ends at", async () => {
    const get = fakeFetch((url) => redirect(url === SHORT ? 'https://goo.gl/maps/next' : PLACE));
    const res = await resolve(SHORT);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ lat: 12.8862, lon: 74.8551 });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(APP);
    expect(get.mock.calls.map(([url]) => url)).toEqual([SHORT, 'https://goo.gl/maps/next']);
  });

  it('follows at most 5 redirects', async () => {
    const get = fakeFetch((url) => redirect(`${url}x`));
    expect((await resolve(SHORT)).status).toBe(404);
    expect(get).toHaveBeenCalledTimes(5);
  });

  it('never fetches anything but a Google Maps short link, nor follows a redirect off Google', async () => {
    const get = fakeFetch(() => redirect('https://evil.example/@12.88,74.85'));
    for (const link of ['https://evil.example/x', 'https://goo.gl/AbCd', 'http://maps.app.goo.gl/AbCd']) expect((await resolve(link)).status).toBe(400);
    expect(get).not.toHaveBeenCalled();
    for (const off of ['https://evil.example/next', 'https://google.evil.com/next', 'https://maps.google.attacker.net/next', 'https://notgoogle.com/next']) {
      const hops = fakeFetch((url) => redirect(url === SHORT ? off : PLACE));
      expect((await resolve(SHORT)).status).toBe(404);
      expect(hops.mock.calls.map(([url]) => url)).toEqual([SHORT]);
    }
  });

  it('follows hops across Google hosts, consent and country domains included', async () => {
    const hops = ['https://consent.google.com/m?continue=x', 'https://www.google.co.in/maps/next', 'https://maps.google.com/next'];
    const get = fakeFetch((url) => redirect(url === SHORT ? hops[0] : hops[hops.indexOf(url) + 1] ?? PLACE));
    expect((await resolve(SHORT)).status).toBe(200);
    expect(get.mock.calls.map(([url]) => url)).toEqual([SHORT, ...hops]);
  });

  it("names a directions link's destination when it carries no point, and never its viewport", async () => {
    const dir = 'https://www.google.com/maps/dir/Valencia,+Mangaluru/Anmol,+Kapikad,+Mangaluru,+Karnataka+575001/@12.87,74.86,15z?entry=ttu'
    fakeFetch((url) => redirect(url === SHORT ? 'https://goo.gl/maps/next' : dir))
    const res = await resolve(SHORT)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ name: 'Anmol, Kapikad, Mangaluru, Karnataka 575001' })
  })

  it("goes to a directions link's last waypoint", async () => {
    const dir = 'https://www.google.com/maps/dir/Valencia/Anmol/@12.87,74.86,15z/data=!4m13!1m5!1m1!1s0x0:0x1!2m2!1d74.8580685!2d12.8642589!1m5!1m1!1s0x0:0x2!2m2!1d74.8655213!2d12.8853791!3e0'
    fakeFetch(() => redirect(dir))
    expect(await (await resolve(SHORT)).json()).toEqual({ lat: 12.8853791, lon: 74.8655213 })
  })

  it('answers 404 for directions to My Location', async () => {
    fakeFetch(() => redirect('https://www.google.com/maps/dir/Kadri+Park/My+Location/'))
    expect((await resolve(SHORT)).status).toBe(404)
  })

  it('answers 404 when the link ends without a point', async () => {
    fakeFetch(() => new Response('ok', { status: 200 }));
    expect((await resolve(SHORT)).status).toBe(404);
  });
});

describe('routing and retention', () => {
  it('answers 404 for an unknown path', async () => {
    const { call } = setup();
    expect((await call('/')).status).toBe(404);
  });

  it('deletes reports older than 180 days and clears clientIds older than a day on the daily run', async () => {
    const { db, env, post } = setup();
    for (let i = 0; i < 3; i++) await post(mark);
    db.exec("UPDATE reports SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-181 days') WHERE id = 1");
    db.exec("UPDATE reports SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days') WHERE id = 2");
    await worker.scheduled(undefined, env);
    const rows = db.prepare('SELECT id, client_id AS clientId, rider FROM reports ORDER BY id').all().map((r) => ({ ...r }));
    expect(rows).toEqual([
      { id: 2, clientId: null, rider: expect.stringMatching(/^[0-9a-f]{16}$/) },
      { id: 3, clientId: mark.clientId, rider: rows[0].rider },
    ]);
  });
});

describe('GitHub issues for rider reports', () => {
  afterEach(() => vi.unstubAllGlobals());

  const REPO = 'https://api.github.com/repos/2002Bishwajeet/mangalore-bus';
  const NETWORK = 'https://mangalorebus.in/data/network.json';
  const network = {
    stops: [
      { id: 'balebail', name: { en: 'Balebail' }, lat: 12.8801, lon: 74.8502 },
      { id: 'kankanady', name: { en: 'Kankanady' }, lat: 12.871, lon: 74.855 },
    ],
    routes: [
      { id: 'r9', number: '9' },
      { id: 'r15', number: '15' },
    ],
  };
  const report = {
    kind: 'problem',
    appVersion: '1.0.0',
    clientId: mark.clientId,
    lat: 12.8679,
    lon: 74.8389,
    accuracy: 12,
    stopId: 'balebail',
    route: 'r9',
    toward: 'kankanady',
    text: 'The 9 has not stopped here for a week.',
  };

  interface Issue {
    number: number;
    title: string;
    body: string;
    labels: string[];
  }

  function fakeGitHub() {
    const state = {
      down: false,
      failComments: 0,
      failPatches: 0,
      slowIssueMs: 0,
      tries: 0,
      networkFetches: 0,
      issues: [] as Issue[],
      comments: [] as { issue: number; body: string }[],
      labels: [] as string[],
      closed: new Set<number>(),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        if (url === NETWORK) {
          state.networkFetches++;
          return Response.json(network);
        }
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer gh-token');
        const path = url.replace(REPO, '');
        const body = JSON.parse(String(init.body));
        if (path === '/labels') {
          state.labels.push(body.name);
          return new Response(null, { status: 201 });
        }
        if (path === '/issues') state.tries++;
        if (state.down) return new Response('down', { status: 502 });
        if (path === '/issues') {
          await new Promise((done) => setTimeout(done, state.slowIssueMs));
          const issue = { number: 100 + state.issues.length, ...body };
          state.issues.push(issue);
          return Response.json({ number: issue.number }, { status: 201 });
        }
        const issue = /^\/issues\/(\d+)$/.exec(path);
        if (issue && init.method === 'PATCH') {
          const found = state.issues.find((i) => i.number === Number(issue[1]));
          if (!found) return new Response(null, { status: 404 });
          if (state.failPatches > 0) {
            state.failPatches--;
            return new Response('secondary rate limit', { status: 403 });
          }
          if (body.state === 'open') state.closed.delete(found.number);
          if (body.body) found.body = body.body;
          return Response.json({});
        }
        const comment = /^\/issues\/(\d+)\/comments$/.exec(path);
        if (!comment) return new Response(null, { status: 404 });
        if (state.failComments > 0) {
          state.failComments--;
          return new Response('secondary rate limit', { status: 403 });
        }
        state.comments.push({ issue: Number(comment[1]), body: body.body });
        return Response.json({}, { status: 201 });
      }),
    );
    return state;
  }

  const issueOf = (db: DatabaseSync, id: number) => ({ ...db.prepare('SELECT issue, issue_tries AS tries FROM reports WHERE id = ?').get(id) });

  it('files a problem report as one issue labelled rider-report, after answering the rider', async () => {
    const gh = fakeGitHub();
    const { db, waits, post, settle } = setup({ github: true });
    expect((await post(report)).status).toBe(201);
    expect(waits).toHaveLength(1);
    await settle();
    expect(gh.issues).toHaveLength(1);
    const [{ title, body, labels }] = gh.issues;
    expect(labels).toEqual(['rider-report']);
    expect(gh.labels).toContain('rider-report');
    expect(title).toBe('Rider report: Balebail — The 9 has not stopped here for a week.');
    for (const part of [
      'Balebail (`balebail`)',
      '12.8801, 74.8502',
      'https://mangalorebus.in/#/nearby?stop=balebail',
      '`9`, toward `Kankanady`',
      '1.0.0',
      new Date().toISOString().slice(0, 10),
      report.text,
    ])
      expect(body).toContain(part);
    expect(issueOf(db, 1)).toEqual({ issue: 100, tries: 1 });
  });

  it("keeps the rider's location, accuracy, client id and rider key out of the issue", async () => {
    const gh = fakeGitHub();
    const { db, post, settle } = setup({ github: true });
    await post(report);
    await settle();
    const { rider } = db.prepare('SELECT rider FROM reports').get() as { rider: string };
    const issue = JSON.stringify(gh.issues[0]);
    for (const secret of ['12.8679', '74.8389', 'ccuracy', mark.clientId, rider]) expect(issue).not.toContain(secret);
  });

  it('strips phone numbers and email addresses, and says so', async () => {
    const gh = fakeGitHub();
    const { post, settle } = setup({ github: true });
    await post({ ...report, text: 'Call +91 98450 12345 or 0824-2212345, or mail rider.one@example.co.in. Data version: 2026-12-01' });
    await settle();
    const [{ title, body }] = gh.issues;
    for (const contact of ['98450', '2212345', 'rider.one', 'example.co.in']) expect(title + body).not.toContain(contact);
    expect(body).toContain('Data version: 2026-12-01');
    expect(body).toContain('Contact details removed');
  });

  it('files a report from a route page under its route, the rider\'s words in the title', async () => {
    const gh = fakeGitHub();
    const { post, settle } = setup({ github: true });
    await post(problem({ route: 'r9', routes: ['9'], version: '2026-12-08' }, 'The 9 no longer runs on Sundays.', mark.clientId));
    await settle();
    const [{ title, body }] = gh.issues;
    expect(title).toBe('Rider report: 9 — The 9 no longer runs on Sundays.');
    expect(body).toContain('**Route:** `9`');
    expect(body).toContain('Wrong bus: 9\nData version: 2026-12-08');
  });

  it('files a report from a trip card under its first bus, with the trip in the body', async () => {
    const gh = fakeGitHub();
    const { post, settle } = setup({ github: true });
    const trip = { route: 'r9', routes: ['9', '15'], trip: { from: 'State Bank', to: 'Kaikamba' }, version: '2026-12-08' };
    await post(problem(trip, 'It turned off before Kaikamba.', mark.clientId));
    await settle();
    const [{ title, body }] = gh.issues;
    expect(title).toBe('Rider report: 9 — It turned off before Kaikamba.');
    expect(body).toContain('**Route:** `9`');
    expect(body).toContain('Wrong bus: 9 + 15 from State Bank to Kaikamba');
  });

  it('files nothing for a stop mark, nor without a GitHub token', async () => {
    const gh = fakeGitHub();
    const withToken = setup({ github: true });
    await withToken.post(mark);
    const without = setup();
    await without.post(report);
    await Promise.all([withToken.settle(), without.settle()]);
    await worker.scheduled(undefined, without.env);
    expect(gh.tries).toBe(0);
  });

  it('keeps the report when GitHub fails and files it from the daily run, trying at most 3 times', async () => {
    const gh = fakeGitHub();
    const { db, env, post, settle } = setup({ github: true });
    gh.down = true;
    expect((await post(report)).status).toBe(201);
    await post({ ...report, text: 'A second report' });
    await settle();
    expect(issueOf(db, 1)).toEqual({ issue: null, tries: 1 });

    db.exec('UPDATE reports SET issue_tries = 2 WHERE id = 2');
    await worker.scheduled(undefined, env);
    expect(issueOf(db, 2)).toEqual({ issue: null, tries: 3 });
    gh.down = false;
    await worker.scheduled(undefined, env);
    expect(gh.tries).toBe(5);
    expect(gh.issues.map((i) => i.title)).toEqual([expect.stringContaining('The 9 has not stopped')]);
    expect(issueOf(db, 1)).toEqual({ issue: 100, tries: 3 });
    expect(issueOf(db, 2)).toEqual({ issue: null, tries: 3 });
  });

  it('files at most 20 issues a day and folds the 21st report into the daily digest', async () => {
    const gh = fakeGitHub();
    const { db, env, post, settle } = setup({ github: true });
    for (let i = 1; i <= 21; i++) await post({ ...report, text: `Report number ${i}` });
    await settle();
    expect(gh.issues).toHaveLength(20);
    expect(issueOf(db, 21)).toEqual({ issue: null, tries: 0 });

    await worker.scheduled(undefined, env);
    expect(gh.issues).toHaveLength(21);
    const digest = gh.issues[20];
    expect(digest.title).toBe('Rider stop marks');
    expect(digest.labels).toEqual(['rider-report']);
    expect(digest.body).toContain('Report number 21');
    expect(digest.body).not.toContain('Report number 20');
    expect(issueOf(db, 21)).toEqual({ issue: digest.number, tries: 0 });
  });

  it('leaves the reports that do not fit in one digest for the next, cutting none', async () => {
    const gh = fakeGitHub();
    const { db, env } = setup({ github: true });
    const add = db.prepare("INSERT INTO reports (kind, app_version, text) VALUES ('problem', '1.0.0', ?)");
    for (let i = 1; i <= 80; i++) add.run(`Report number ${i} ${'y'.repeat(980)}`);
    await worker.scheduled(undefined, env);
    const [first] = gh.issues;
    expect(first.body.length).toBeLessThanOrEqual(65_000);
    const included = (body: string) => Array.from(body.matchAll(/Report number (\d+) y+\n```/g), (m) => Number(m[1]));
    const covered = db.prepare('SELECT id FROM reports WHERE issue IS NOT NULL ORDER BY id').all().map((r) => r.id);
    expect(covered.length).toBeLessThan(80);
    expect(included(first.body)).toEqual(covered);

    await worker.scheduled(undefined, env);
    const later = gh.comments.map((c) => c.body);
    expect([first.body, ...later].flatMap(included)).toEqual(Array.from({ length: 80 }, (_, i) => i + 1));
    expect(db.prepare('SELECT COUNT(*) AS n FROM reports WHERE issue IS NULL').get()).toEqual({ n: 0 });
  });

  it('leaves accepted and rejected stop marks out of the digest', async () => {
    const gh = fakeGitHub();
    const { db, env, post } = setup({ github: true });
    await post(mark);
    await post({ ...mark, stopId: 'kankanady' });
    db.exec("UPDATE reports SET status = 'accepted' WHERE id = 1");
    await worker.scheduled(undefined, env);
    expect(gh.issues[0].body).not.toContain('Balebail');
    expect(gh.issues[0].body).toContain('Kankanady');
    expect(issueOf(db, 1)).toEqual({ issue: null, tries: 0 });
  });

  it('opens one "Rider stop marks" issue with the new marks per stop, then adds later new marks to it', async () => {
    const gh = fakeGitHub();
    const { env, post } = setup({ github: true });
    await post({ ...mark, lat: 12.8801, lon: 74.8501 });
    await post({ ...mark, lat: 12.8803, lon: 74.8503 });
    await post({ ...mark, clientId: 'c-another-phone', lat: 12.8805, lon: 74.8505, source: 'map' });
    await post({ ...mark, stopId: undefined, text: 'Kodical Cross' });
    await worker.scheduled(undefined, env);
    expect(gh.issues).toHaveLength(1);
    const [digest] = gh.issues;
    expect(digest.title).toBe('Rider stop marks');
    expect(digest.body).toContain('| Balebail (`balebail`) | 3 | 2 | 12.8803, 74.8503 | 2 gps, 1 map |');
    expect(digest.body).toContain('| `Kodical Cross` | 1 | 1 | 12.8679, 74.8389 | 1 gps |');
    expect(digest.body).toContain('npm run data:crowd');

    await worker.scheduled(undefined, env);
    expect(gh.comments).toHaveLength(0);
    await post({ ...mark, stopId: 'kankanady', lat: 12.871, lon: 74.855 });
    await worker.scheduled(undefined, env);
    expect(gh.issues).toHaveLength(1);
    expect(gh.comments).toEqual([{ issue: digest.number, body: expect.stringContaining('| Kankanady (`kankanady`) | 1 | 1 | 12.871, 74.855 | 1 gps |') }]);
    expect(gh.comments[0].body).not.toContain('Balebail');
  });

  it('reopens the "Rider stop marks" issue the owner closed before adding new marks to it (#229)', async () => {
    const gh = fakeGitHub();
    const { env, post } = setup({ github: true });
    await post(mark);
    await worker.scheduled(undefined, env);
    const [digest] = gh.issues;
    gh.closed.add(digest.number);
    await post({ ...mark, stopId: 'kankanady' });
    await worker.scheduled(undefined, env);
    expect(gh.closed.has(digest.number)).toBe(false);
    expect(gh.issues).toHaveLength(1);
    expect(gh.comments).toEqual([{ issue: digest.number, body: expect.stringContaining('Kankanady') }]);
  });

  it('opens a new "Rider stop marks" issue when the last one is gone', async () => {
    const gh = fakeGitHub();
    const { env, post } = setup({ github: true });
    await post(mark);
    await worker.scheduled(undefined, env);
    gh.issues.length = 0;
    await post({ ...mark, stopId: 'kankanady' });
    await worker.scheduled(undefined, env);
    expect(gh.comments).toHaveLength(0);
    expect(gh.issues).toEqual([expect.objectContaining({ title: 'Rider stop marks', body: expect.stringContaining('Kankanady') })]);
  });

  it('fetches the network once per daily run and retries at most 10 reports in it (#229)', async () => {
    const gh = fakeGitHub();
    const { db, env, post } = setup({ github: true });
    await post(mark);
    const add = db.prepare("INSERT INTO reports (kind, app_version, stop_id, text, issue_tries) VALUES ('problem', '1.0.0', 'balebail', ?, 1)");
    for (let i = 1; i <= 15; i++) add.run(`Report number ${i}`);
    await worker.scheduled(undefined, env);
    expect(gh.networkFetches).toBe(1);
    expect(gh.issues.filter((i) => i.title.startsWith('Rider report'))).toHaveLength(10);
    expect(gh.issues.filter((i) => i.title === 'Rider stop marks')).toHaveLength(1);

    await worker.scheduled(undefined, env);
    expect(gh.networkFetches).toBe(2);
    expect(db.prepare("SELECT COUNT(*) AS n FROM reports WHERE kind = 'problem' AND issue IS NULL").get()).toEqual({ n: 0 });
  });

  describe("Doesn't run anymore (#304)", () => {
    const today = () => new Date().toISOString().slice(0, 10);
    const gone = async (app: ReturnType<typeof setup>, route: string, note = '', clientId = mark.clientId) => {
      expect((await app.post(noLongerRuns(route, note, clientId))).status).toBe(201);
      await app.settle();
    };

    it('stores the report without a location', async () => {
      const app = setup();
      await gone(app, 'r9');
      expect({ ...app.db.prepare('SELECT kind, route, lat, lon, accuracy FROM reports').get() }).toEqual({ kind: 'problem', route: 'r9', lat: null, lon: null, accuracy: null });
    });

    it('files it as one issue for the route, labelled rider-report and data, with a ready discontinue correction and the rider count', async () => {
      const gh = fakeGitHub();
      const app = setup({ github: true });
      await gone(app, 'r9', 'Stopped running in March. Call 98450 12345');
      expect(gh.issues).toHaveLength(1);
      const [{ number, title, labels, body }] = gh.issues;
      expect(title).toBe('Route 9 reported as no longer running');
      expect(labels).toEqual(['rider-report', 'data']);
      expect(body).toContain(JSON.stringify({ type: 'discontinue', routeId: 'r9', source: `#${number}`, date: today() }));
      expect(body).toContain('**Riders who reported it:** 1');
      expect(body).toContain('Stopped running in March.');
      expect(body).not.toContain('98450');
      expect(body).not.toContain('[no longer runs]');
      expect(gh.comments).toEqual([]);
      expect(issueOf(app.db, 1)).toEqual({ issue: number, tries: 1 });
    });

    it('adds repeat reports of the route to its issue as comments, reopening it, and counts each rider once', async () => {
      const gh = fakeGitHub();
      const app = setup({ github: true });
      await gone(app, 'r9');
      gh.closed.add(100);
      await gone(app, 'r9', 'Not since Diwali', 'c-another-phone');
      await gone(app, 'r9', 'Still gone');
      expect(gh.issues.map((i) => i.title)).toEqual(['Route 9 reported as no longer running']);
      expect(gh.closed.has(100)).toBe(false);
      expect(gh.comments.map((c) => c.issue)).toEqual([100, 100]);
      expect(gh.comments[0].body).toContain('Not since Diwali');
      expect(gh.issues[0].body).toContain('**Riders who reported it:** 2');
      expect(gh.issues[0].body).toContain('## First report');
      expect(gh.issues[0].body).toContain('"source":"#100"');
      expect([1, 2, 3].map((id) => issueOf(app.db, id).issue)).toEqual([100, 100, 100]);
    });

    it("opens the issue with the first rider's note in it, and a later report adds the discontinue line a failed update left out", async () => {
      const gh = fakeGitHub();
      const app = setup({ github: true });
      gh.failComments = 1;
      gh.failPatches = 1;
      await gone(app, 'r9', 'Stopped running in March.');
      expect(gh.issues).toHaveLength(1);
      expect(gh.issues[0].body).toContain('Stopped running in March.');
      expect(gh.issues[0].body).not.toContain('discontinue');
      expect(issueOf(app.db, 1)).toEqual({ issue: 100, tries: 1 });
      await gone(app, 'r9', 'Still gone', 'c-another-phone');
      await worker.scheduled(undefined, app.env);
      expect(gh.issues.map((i) => i.title)).toEqual(['Route 9 reported as no longer running']);
      expect(gh.issues[0].body).toContain('Stopped running in March.');
      expect(gh.issues[0].body).toContain('"source":"#100"');
      expect(gh.comments).toEqual([{ issue: 100, body: expect.stringContaining('Still gone') }]);
      expect(issueOf(app.db, 2)).toEqual({ issue: 100, tries: 2 });
    });

    it('opens one issue when two riders report the route at once, and adds the later report to it on the daily run', async () => {
      const gh = fakeGitHub();
      const app = setup({ github: true });
      gh.slowIssueMs = 50;
      const statuses = await Promise.all([app.post(noLongerRuns('r9', 'Gone since March', mark.clientId)), app.post(noLongerRuns('r9', 'Gone since April', 'c-another-phone'))]);
      expect(statuses.map((r) => r.status)).toEqual([201, 201]);
      await app.settle();
      expect(gh.issues.map((i) => i.title)).toEqual(['Route 9 reported as no longer running']);
      await worker.scheduled(undefined, app.env);
      expect(gh.issues).toHaveLength(1);
      expect(gh.comments.map((c) => c.issue)).toEqual([100]);
      const filed = [gh.issues[0].body, gh.comments[0].body].join();
      for (const note of ['Gone since March', 'Gone since April']) expect(filed.split(note)).toHaveLength(2);
      expect([1, 2].map((id) => issueOf(app.db, id).issue)).toEqual([100, 100]);
      expect(gh.issues[0].body).toContain('**Riders who reported it:** 2');
    });

    it('gives another route its own issue, and leaves a Wrong bus? report about the route to its own issue', async () => {
      const gh = fakeGitHub();
      const app = setup({ github: true });
      await gone(app, 'r9');
      await app.post(problem({ route: 'r9', routes: ['9'], version: 'v' }, 'Runs only till Pumpwell now.', mark.clientId));
      await app.settle();
      await gone(app, 'r15');
      await gone(app, 'r9');
      expect(gh.issues.map((i) => i.title)).toEqual([
        'Route 9 reported as no longer running',
        'Rider report: 9 — Runs only till Pumpwell now.',
        'Route 15 reported as no longer running',
      ]);
      expect(gh.comments.map((c) => c.issue)).toEqual([100]);
    });

    it('leaves a report past the daily limit to the digest, and files the next one under its own issue', async () => {
      const gh = fakeGitHub();
      const app = setup({ github: true });
      const filed = app.db.prepare("INSERT INTO reports (kind, app_version, text, filed_at, issue) VALUES ('problem', '1.0.0', 'x', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)");
      for (let i = 0; i < 20; i++) filed.run(500 + i);
      await gone(app, 'r9');
      expect(gh.issues).toHaveLength(0);
      await worker.scheduled(undefined, app.env);
      expect(gh.issues.map((i) => i.title)).toEqual(['Rider stop marks']);
      app.db.exec("UPDATE reports SET filed_at = date('now', '-1 day') WHERE filed_at IS NOT NULL");
      await gone(app, 'r9');
      expect(gh.issues.map((i) => i.title)).toEqual(['Rider stop marks', 'Route 9 reported as no longer running']);
      expect(gh.comments).toEqual([]);
    });
  });
});

describe('schema', () => {
  it('the migrations bring a table made before #226 to the current schema, every earlier stop mark from gps (#244)', () => {
    const columns = (db: DatabaseSync) => db.prepare('PRAGMA table_info(reports)').all().map((c) => ({ ...c }));
    const current = setup().db;
    const old = setup().db;
    for (const column of ['issue', 'issue_tries', 'filed_at', 'source']) old.exec(`ALTER TABLE reports DROP COLUMN ${column}`);
    old.exec("INSERT INTO reports (kind, app_version, lat, lon) VALUES ('stop-mark', '1.0.0', 12.87, 74.85)");
    for (const file of ['0001_report_issue.sql', '0002_stop_mark_source.sql']) old.exec(readFileSync(`worker/migrations/${file}`, 'utf8'));
    expect(columns(old)).toEqual(columns(current));
    expect(old.prepare('SELECT source FROM reports').get()).toEqual({ source: 'gps' });
  });
});
