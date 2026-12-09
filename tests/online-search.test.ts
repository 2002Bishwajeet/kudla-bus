import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { findNamed, lookUpLater, type OnlineAnswer } from '../src/online-search';
import type { SearchResult } from '../src/routing/search';

const TEMPLE = { geometry: { coordinates: [74.8561, 12.8889] }, properties: { name: 'Kadri Temple' } };

const ANSWER_MS = 100;

function fakePhoton(status = 200) {
  const body = JSON.stringify(status === 200 ? { features: [TEMPLE] } : { message: 'busy' });
  const get = vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((answer, fail) => {
        const timer = setTimeout(() => answer(new Response(body, { status })), ANSWER_MS);
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          fail(new DOMException('aborted', 'AbortError'));
        });
      }),
  );
  vi.stubGlobal('fetch', get);
  return get;
}

const settle = () => vi.advanceTimersByTimeAsync(ANSWER_MS);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('lookUpLater', () => {
  test('asks once typing has paused 400 ms', async () => {
    const get = fakePhoton();
    const answer = vi.fn();
    lookUpLater('kadri', { last: 0 }, answer);
    await vi.advanceTimersByTimeAsync(399);
    expect(get).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(get).toHaveBeenCalledOnce();
    expect(answer).toHaveBeenCalledWith([{ name: 'Kadri Temple', lat: 12.8889, lon: 74.8561 }]);
  });

  test('waits a second after the last call, and a newer query aborts the older one', async () => {
    const get = fakePhoton();
    const gate = { last: 0 };
    const first = vi.fn();
    const cancel = lookUpLater('kad', gate, first);
    await vi.advanceTimersByTimeAsync(400);
    expect(get).toHaveBeenCalledOnce();
    const asked = get.mock.calls[0][1]!.signal!;
    cancel();
    expect(asked.aborted).toBe(true);

    const second = vi.fn();
    lookUpLater('kadri', gate, second);
    await vi.advanceTimersByTimeAsync(999);
    expect(get).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(get).toHaveBeenCalledTimes(2);
    await settle();
    expect(second).toHaveBeenCalledOnce();
  });

  test('a cancelled wait never asks', async () => {
    const get = fakePhoton();
    lookUpLater('kadri', { last: 0 }, vi.fn())();
    await vi.advanceTimersByTimeAsync(2000);
    expect(get).not.toHaveBeenCalled();
  });

  test.each([
    ['Photon refuses', () => fakePhoton(429)],
    ['the network fails', () => vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))],
  ])('answers "failed", not "nothing found", when %s', async (_, fail) => {
    fail();
    const answer = vi.fn<(found: OnlineAnswer) => void>();
    lookUpLater('kadri', { last: 0 }, answer);
    await vi.advanceTimersByTimeAsync(400);
    await settle();
    expect(answer).toHaveBeenCalledExactlyOnceWith('failed');
  });
});

describe('findNamed: the place a directions link names', () => {
  const offline = (results: SearchResult[]) => () => results;
  const photon = (names: string[]) => {
    const get = vi.fn(async () =>
      Response.json({ features: names.map((name, i) => ({ geometry: { coordinates: [74.86 + i / 100, 12.88] }, properties: { name } })) }),
    );
    vi.stubGlobal('fetch', get);
    return get;
  };

  test('one exact offline match is used without asking Photon', async () => {
    const get = photon(['Kadri Park']);
    const found = offline([
      { kind: 'place', id: 'kadri-park', score: 3 },
      { kind: 'stop', id: 'kadri', score: 2 },
    ]);
    expect(await findNamed('Kadri Park', found)).toEqual({ kind: 'place', id: 'kadri-park' });
    expect(get).not.toHaveBeenCalled();
  });

  test('two exact offline matches leave the choice to the rider', async () => {
    const get = photon(['Valencia']);
    const found = offline([
      { kind: 'stop', id: 'valencia', score: 3 },
      { kind: 'place', id: 'valencia-church', score: 3 },
    ]);
    expect(await findNamed('Valencia', found)).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });

  test('a route number is not a destination', async () => {
    photon([]);
    expect(await findNamed('15', offline([{ kind: 'route', id: '15', score: 3 }]))).toBeUndefined();
  });

  test('with nothing offline, one place Photon names exactly becomes a spot', async () => {
    photon(['Anmol', 'Anmol Residency']);
    expect(await findNamed('anmol', offline([]))).toEqual({ kind: 'place', id: '@12.88000,74.86000,Anmol' });
  });

  test('Photon with no exact match, two, or no answer finds nothing', async () => {
    photon(['Anmol Residency']);
    expect(await findNamed('Anmol', offline([]))).toBeUndefined();
    photon(['Anmol', 'Anmol']);
    expect(await findNamed('Anmol', offline([]))).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    expect(await findNamed('Anmol', offline([]))).toBeUndefined();
  });
});
