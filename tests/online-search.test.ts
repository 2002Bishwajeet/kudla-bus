import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { findNamed, isNamingLink, linkTarget, lookUpLater, type OnlineAnswer } from '../src/online-search';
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
  const find = async (name: string, results: SearchResult[], gate = { last: 0 }) => {
    const found = findNamed(name, offline(results), undefined, gate);
    await vi.advanceTimersByTimeAsync(2000);
    return found;
  };

  test('one exact offline match is used without asking Photon', async () => {
    const get = photon(['Kadri Park']);
    const results: SearchResult[] = [
      { kind: 'place', id: 'kadri-park', score: 3 },
      { kind: 'stop', id: 'kadri', score: 2 },
    ];
    expect(await find('Kadri Park', results)).toEqual({ kind: 'place', id: 'kadri-park' });
    expect(get).not.toHaveBeenCalled();
  });

  test('two exact offline matches leave the choice to the rider', async () => {
    const get = photon(['Valencia']);
    const results: SearchResult[] = [
      { kind: 'stop', id: 'valencia', score: 3 },
      { kind: 'place', id: 'valencia-church', score: 3 },
    ];
    expect(await find('Valencia', results)).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });

  test('a route number is not a destination', async () => {
    photon([]);
    expect(await find('15', [{ kind: 'route', id: '15', score: 3 }])).toBeUndefined();
  });

  test('with nothing offline, one place Photon names exactly becomes a spot', async () => {
    photon(['Anmol', 'Anmol Residency']);
    expect(await find('anmol', [])).toEqual({ kind: 'place', id: '@12.88000,74.86000,Anmol' });
  });

  test('Photon with no exact match, two, or no answer finds nothing', async () => {
    photon(['Anmol Residency']);
    expect(await find('Anmol', [])).toBeUndefined();
    photon(['Anmol', 'Anmol']);
    expect(await find('Anmol', [])).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    expect(await find('Anmol', [])).toBeUndefined();
  });

  test('keeps the 1 s Photon gap that typed searches keep', async () => {
    const get = photon(['Anmol']);
    const gate = { last: Date.now() };
    const found = findNamed('Anmol', offline([]), undefined, gate);
    await vi.advanceTimersByTimeAsync(999);
    expect(get).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(get).toHaveBeenCalledOnce();
    expect(gate.last).toBe(Date.now());
    expect(await found).toEqual({ kind: 'place', id: '@12.88000,74.86000,Anmol' });
  });
});

describe('linkTarget: where a resolved link leads', () => {
  const KADRI = { kind: 'place' as const, id: 'kadri-park' };

  test('a point becomes a spot without searching', async () => {
    const find = vi.fn();
    expect(await linkTarget({ lat: 12.88, lon: 74.86 }, find)).toEqual({ kind: 'place', id: '@12.88000,74.86000' });
    expect(find).not.toHaveBeenCalled();
  });

  test('a destination name with one match goes to that match', async () => {
    const find = vi.fn(async () => KADRI);
    expect(await linkTarget({ name: 'Kadri Park, Mangaluru, Karnataka' }, find)).toEqual(KADRI);
    expect(find).toHaveBeenCalledWith('Kadri Park');
  });

  test('a destination name with no single match is searched for by name', async () => {
    expect(await linkTarget({ name: 'Anmol, Kapikad, Mangaluru, Karnataka 575001' }, async () => undefined)).toBe('Anmol');
  });
});

describe('isNamingLink: links read for a destination', () => {
  test.each([
    ['https://maps.app.goo.gl/AbCd', true],
    ['https://www.google.com/maps/dir/Valencia,+Mangaluru/Anmol,+Kapikad,+Mangaluru/', true],
    ['https://www.google.com/maps/dir/Kadri+Park/My+Location/', false],
    ['https://www.google.com/maps/place/Kadri+Park', false],
    ['kadri', false],
  ])('%s → %s', (text, reads) => expect(isNamingLink(text)).toBe(reads));
});
