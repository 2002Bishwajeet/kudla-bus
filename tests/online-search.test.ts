import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { lookUpLater, type OnlineAnswer } from '../src/online-search';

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
