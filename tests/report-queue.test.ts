import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerReport } from '../src/report';
import { clientId, firstStopMark, flush, pending, sendReport, startReportQueue } from '../src/report-queue';

const URL = 'https://reports.example/reports';
const DAY = 24 * 60 * 60 * 1000;
const report = (stopId: string): WorkerReport => ({ kind: 'stop-mark', appVersion: '1.0.0', clientId: 'c', lat: 12.9, lon: 74.8, stopId });
const problem: WorkerReport = { kind: 'problem', appVersion: '1.0.0', clientId: 'c', text: 'Wrong bus' };

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const blocked = () => ({
  getItem: () => null,
  setItem: () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  },
});

const answering = (status: number) => vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status }));
const offline = () =>
  vi.fn(async (_url: string, _init: RequestInit): Promise<Response> => {
    throw new TypeError('Failed to fetch');
  });
const hanging = () =>
  vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
  );
const sentStops = (post: ReturnType<typeof answering>) => post.mock.calls.map(([, init]) => JSON.parse(init.body as string).stopId);

beforeEach(() => vi.stubGlobal('localStorage', mem()));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('posts to the worker\'s /reports when given only its origin, as the deploy sets it', async () => {
  vi.stubGlobal('localStorage', mem());
  const post = answering(201);
  expect(await sendReport(report('state-bank'), 'https://api.example', post)).toBe('sent');
  expect(post.mock.calls[0][0]).toBe('https://api.example/reports');
  vi.unstubAllGlobals();
});

describe('sendReport', () => {
  it('POSTs the report as JSON to the worker and keeps nothing once it is in', async () => {
    const post = answering(201);
    expect(await sendReport(report('kadri'), URL, post)).toBe('sent');
    expect(post).toHaveBeenCalledWith(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report('kadri')),
      signal: expect.any(AbortSignal),
    });
    expect(pending()).toEqual([]);
  });

  it('keeps the report on the phone when offline, and sends it on the next flush', async () => {
    expect(await sendReport(report('kadri'), URL, offline())).toBe('queued');
    expect(pending().map((q) => q.report)).toEqual([report('kadri')]);

    const post = answering(201);
    await flush(URL, post);
    expect(sentStops(post)).toEqual(['kadri']);
    expect(pending()).toEqual([]);
  });

  it('sends queued reports oldest first, and stops at the first network error', async () => {
    await sendReport(report('a'), URL, offline());
    await sendReport(report('b'), URL, offline());
    const post = offline();
    await flush(URL, post);
    expect(post).toHaveBeenCalledTimes(1);
    expect(pending().map((q) => q.failures)).toEqual([0, 0]);

    const ok = answering(201);
    await flush(URL, ok);
    expect(sentStops(ok)).toEqual(['a', 'b']);
  });

  it.each([503, 429])('says queued, not failed, when the worker answers %i, and sends that one copy later', async (status) => {
    expect(await sendReport(report('kadri'), URL, answering(status))).toBe('queued');
    expect(pending().map((q) => q.failures)).toEqual([1]);

    const post = answering(201);
    await flush(URL, post);
    expect(sentStops(post)).toEqual(['kadri']);
    expect(pending()).toEqual([]);
  });

  it('drops a report the worker turns down as bad, since it can never go through', async () => {
    expect(await sendReport(report('kadri'), URL, answering(400))).toBe('failed');
    expect(pending()).toEqual([]);
  });

  it('says what became of its own report when older ones wait in the queue', async () => {
    await sendReport(report('old'), URL, offline());
    const post = vi.fn(async (_url: string, init: RequestInit) => new Response(null, { status: JSON.parse(init.body as string).stopId === 'old' ? 503 : 201 }));
    expect(await sendReport(report('new'), URL, post)).toBe('sent');
  });

  it('says sent when a flush already under way delivers its report', async () => {
    await sendReport(report('old'), URL, offline());
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const post = vi.fn(async (_url: string, init: RequestInit) => {
      if (JSON.parse(init.body as string).stopId === 'old') await gate;
      return new Response(null, { status: 201 });
    });
    const running = flush(URL, post);
    const sending = sendReport(report('new'), URL, post);
    release();
    expect(await sending).toBe('sent');
    await running;
    expect(sentStops(post)).toEqual(['old', 'new']);
  });

  it('POSTs straight away and says failed unless it went, when storage is blocked and nothing can wait', async () => {
    vi.stubGlobal('localStorage', blocked());
    const post = answering(201);
    expect(await sendReport(report('kadri'), URL, post)).toBe('sent');
    expect(sentStops(post)).toEqual(['kadri']);
    expect(await sendReport(report('kadri'), URL, offline())).toBe('failed');
    expect(await sendReport(report('kadri'), URL, answering(500))).toBe('failed');
  });

  it('says failed, not queued, when storage is blocked and there is no worker to send to', async () => {
    vi.stubGlobal('localStorage', blocked());
    const post = answering(201);
    expect(await sendReport(report('kadri'), '', post)).toBe('failed');
    expect(post).not.toHaveBeenCalled();
  });

  it('says queued when there is no worker yet but the report is kept', async () => {
    expect(await sendReport(report('kadri'), '')).toBe('queued');
    expect(pending().map((q) => q.report)).toEqual([report('kadri')]);
  });

  it('gives up on a POST that hangs after 15 s, keeps the report, and lets later sends through', async () => {
    vi.useFakeTimers();
    const sending = sendReport(report('kadri'), URL, hanging());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await sending).toBe('queued');
    expect(pending().map((q) => q.report)).toEqual([report('kadri')]);

    const post = answering(201);
    expect(await sendReport(report('bejai'), URL, post)).toBe('sent');
    expect(sentStops(post)).toEqual(['kadri', 'bejai']);
  });
});

describe('flush', () => {
  it('counts an answer other than 2xx as a failure and drops the report after 5', async () => {
    await sendReport(report('kadri'), URL, offline());
    const post = answering(429);
    for (let i = 1; i <= 4; i++) {
      await flush(URL, post);
      expect(pending().map((q) => q.failures)).toEqual([i]);
    }
    expect([...(await flush(URL, post)).values()]).toEqual(['failed']);
    expect(pending()).toEqual([]);
    expect(post).toHaveBeenCalledTimes(5);
  });

  it('drops a report older than 7 days without sending it', async () => {
    const now = Date.now();
    await sendReport(report('old'), URL, offline(), now - 7 * DAY);
    await sendReport(report('new'), URL, offline(), now - 6 * DAY);
    const post = answering(201);
    await flush(URL, post, now);
    expect(sentStops(post)).toEqual(['new']);
    expect(pending()).toEqual([]);
  });

  it('sends each report once when flushes overlap', async () => {
    await sendReport(report('kadri'), URL, offline());
    const post = answering(201);
    await Promise.all([flush(URL, post), flush(URL, post)]);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a worker URL', async () => {
    await sendReport(report('kadri'), URL, offline());
    const post = answering(201);
    await flush(undefined, post);
    expect(post).not.toHaveBeenCalled();
    expect(pending()).toHaveLength(1);
  });
});

describe('startReportQueue', () => {
  it('sends what waits at start and when the phone comes back online, until stopped', async () => {
    const events = new EventTarget();
    vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
    vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events));
    await sendReport(report('kadri'), URL, offline());

    const post = answering(201);
    const stop = startReportQueue(URL, post);
    await vi.waitFor(() => expect(pending()).toEqual([]));
    expect(sentStops(post)).toEqual(['kadri']);

    await sendReport(report('bejai'), URL, offline());
    events.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(pending()).toEqual([]));
    expect(sentStops(post)).toEqual(['kadri', 'bejai']);

    stop();
    await sendReport(report('urwa'), URL, offline());
    events.dispatchEvent(new Event('online'));
    await flush(URL, offline());
    expect(post).toHaveBeenCalledTimes(2);
    expect(pending()).toHaveLength(1);
  });
});

describe('clientId', () => {
  it('is made once at random and kept', () => {
    const id = clientId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(clientId()).toBe(id);
    vi.stubGlobal('localStorage', mem());
    expect(clientId()).not.toBe(id);
  });
});

describe('firstStopMark', () => {
  it('stays true after a problem report, and turns false once a stop mark is sent', async () => {
    expect(firstStopMark()).toBe(true);
    await sendReport(problem, URL, answering(201));
    expect(firstStopMark()).toBe(true);
    await sendReport(report('kadri'), URL, answering(201));
    expect(firstStopMark()).toBe(false);
  });
});
