import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerReport } from '../src/report';
import { clientId, firstReport, flush, pending, sendReport } from '../src/report-queue';

const URL = 'https://reports.example/reports';
const DAY = 24 * 60 * 60 * 1000;
const report = (stopId: string): WorkerReport => ({ kind: 'stop-mark', appVersion: '1.0.0', clientId: 'c', lat: 12.9, lon: 74.8, stopId });

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

const answering = (status: number) => vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status }));
const offline = () =>
  vi.fn(async (_url: string, _init: RequestInit): Promise<Response> => {
    throw new TypeError('Failed to fetch');
  });
const sentStops = (post: ReturnType<typeof answering>) => post.mock.calls.map(([, init]) => JSON.parse(init.body as string).stopId);

beforeEach(() => vi.stubGlobal('localStorage', mem()));

describe('sendReport', () => {
  it('POSTs the report as JSON to the worker and keeps nothing once it is in', async () => {
    const post = answering(201);
    expect(await sendReport(report('kadri'), URL, post)).toBe(true);
    expect(post).toHaveBeenCalledWith(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report('kadri')),
    });
    expect(pending()).toEqual([]);
  });

  it('keeps the report on the phone when offline, and sends it on the next flush', async () => {
    expect(await sendReport(report('kadri'), URL, offline())).toBe(false);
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
});

describe('flush', () => {
  it('counts an answer other than 2xx as a failure and drops the report after 5', async () => {
    await sendReport(report('kadri'), URL, offline());
    const post = answering(429);
    for (let i = 1; i <= 4; i++) {
      await flush(URL, post);
      expect(pending().map((q) => q.failures)).toEqual([i]);
    }
    await flush(URL, post);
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

describe('clientId', () => {
  it('is made once at random and kept', () => {
    expect(firstReport()).toBe(true);
    const id = clientId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(clientId()).toBe(id);
    expect(firstReport()).toBe(false);
    vi.stubGlobal('localStorage', mem());
    expect(clientId()).not.toBe(id);
  });
});
