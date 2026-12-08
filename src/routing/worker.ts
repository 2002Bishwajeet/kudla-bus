// Web Worker: loads network.json once and answers { id, from, to, operator } with { id, options } or { id, error }.
import type { Network, Operator } from '../types';
import { plan, type Endpoint } from './plan';

let network: Promise<Network> | undefined;

const load = () =>
  (network ??= fetch(import.meta.env.BASE_URL + 'data/network.json').then((r) => {
    if (!r.ok) throw new Error(`network.json: HTTP ${r.status}`);
    return r.json() as Promise<Network>;
  }));

self.onmessage = async (e: MessageEvent<{ id: number; from: Endpoint; to: Endpoint; operator?: Operator }>) => {
  const { id, from, to, operator } = e.data;
  try {
    postMessage({ id, options: plan(await load(), from, to, operator) });
  } catch (err) {
    network = undefined; // let the next request retry the fetch
    postMessage({ id, error: String(err) });
  }
};
