import { beforeEach, describe, expect, test, vi } from 'vitest';

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  onmessageerror: ((e: Event) => void) | null = null;
  posted: { id: number }[] = [];
  terminated = false;
  constructor() {
    FakeWorker.instances.push(this);
  }
  postMessage(m: { id: number }) {
    this.posted.push(m);
  }
  terminate() {
    this.terminated = true;
  }
}

const ep = { stopId: 'a' };

describe('planTrip', () => {
  beforeEach(() => {
    vi.resetModules();
    FakeWorker.instances = [];
    vi.stubGlobal('Worker', FakeWorker);
  });

  test.each(['onerror', 'onmessageerror'] as const)('%s rejects pending and the next call gets a fresh worker', async (hook) => {
    const { planTrip } = await import('../src/routing/client');
    const p1 = planTrip(ep, ep);
    const p2 = planTrip(ep, ep);
    const [w] = FakeWorker.instances;
    w[hook]!(new Event('error'));
    await expect(p1).rejects.toBeInstanceOf(Error);
    await expect(p2).rejects.toBeInstanceOf(Error);
    expect(w.terminated).toBe(true);

    const p3 = planTrip(ep, ep);
    expect(FakeWorker.instances).toHaveLength(2);
    const w2 = FakeWorker.instances[1];
    w2.onmessage!({ data: { id: w2.posted[0].id, options: [] } } as MessageEvent);
    await expect(p3).resolves.toEqual([]);
  });

  test('sends the operator filter with the request', async () => {
    const { planTrip } = await import('../src/routing/client');
    void planTrip(ep, ep, 'ksrtc');
    void planTrip(ep, ep);
    expect(FakeWorker.instances[0].posted).toMatchObject([{ operator: 'ksrtc' }, { operator: undefined }]);
  });
});
