// Promise wrapper around the routing worker; the worker (and network.json) load on the first call.
import type { Operator } from '../types';
import type { Endpoint, TripOption } from './plan';

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, { resolve: (o: TripOption[]) => void; reject: (e: Error) => void }>();

export function planTrip(from: Endpoint, to: Endpoint, operator?: Operator): Promise<TripOption[]> {
  if (!worker) {
    const w = (worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
    const fail = (message: string) => {
      if (worker === w) worker = undefined;
      w.terminate();
      const err = new Error(message);
      for (const p of pending.values()) p.reject(err);
      pending.clear();
    };
    w.onerror = () => fail('Routing worker failed to load');
    w.onmessageerror = () => fail('Routing worker sent an unreadable message');
    w.onmessage = (e: MessageEvent<{ id: number; options?: TripOption[]; error?: string }>) => {
      const { id, options, error } = e.data;
      const p = pending.get(id);
      pending.delete(id);
      if (error) p?.reject(new Error(error));
      else p?.resolve(options!);
    };
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker!.postMessage({ id, from, to, operator });
  });
}
