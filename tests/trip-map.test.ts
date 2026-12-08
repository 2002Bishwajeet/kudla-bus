import type { VNode } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import type { TripOption } from '../src/routing/plan';
import { Trip } from '../src/screens/Trip';
import { saveTrip } from '../src/trip';
import { toyNetwork } from './fixtures/toy-network';

const net = vi.hoisted(() => ({ online: false }));
const hooks = vi.hoisted(() => ({ slots: [] as unknown[], next: 0 }));

vi.mock('../src/map/support', () => ({ mapSupported: () => true }));
vi.mock('../src/map/offline', () => ({ mapReachable: () => false }));
vi.mock('../src/ui/Report', async (actual) => ({
  ...(await actual<typeof import('../src/ui/Report')>()),
  useOnline: () => net.online,
}));
vi.mock('../src/location', async (actual) => ({
  ...(await actual<typeof import('../src/location')>()),
  useLocation: () => ({ status: 'idle', request: () => {} }),
}));
vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T>(init: T | (() => T)) => {
    const slot = hooks.next++;
    if (!(slot in hooks.slots)) hooks.slots[slot] = typeof init === 'function' ? (init as () => T)() : init;
    return [hooks.slots[slot], (v: T) => (hooks.slots[slot] = v)];
  },
  useEffect: () => {},
}));

type Node = VNode<Record<string, unknown>>;

const data = indexNetwork(toyNetwork);
const direct: TripOption = {
  legs: [{ kind: 'ride', routeId: 'r1', boardStopId: 'a', alightStopId: 'd', stopIds: ['a', 'b', 'c', 'd'], stops: 3 }],
  changes: 0,
  walkMetres: 0,
  scoreMin: 20,
};

beforeEach(() => {
  hooks.slots = [];
  saveTrip({ option: direct, leg: 0, phase: 'toBoard', boarded: -1, passed: -1 });
});

function wideTrip(online: boolean) {
  net.online = online;
  hooks.next = 0;
  const onTrip = Trip({ data, wide: true }) as Node;
  return (onTrip.type as (props: unknown) => Node)(onTrip.props).props.class;
}

test('offline with no saved map, a trip on a wide screen falls back to its list layout (#139)', () => {
  expect(wideTrip(false)).toBe('page');
});

test('a trip started offline on a wide screen gets its map back once the connection returns (#155)', () => {
  expect(wideTrip(false)).toBe('page');
  expect(wideTrip(true)).toBe('trip-view');
});

test('a trip map already drawn stays when the connection drops (#155)', () => {
  expect(wideTrip(true)).toBe('trip-view');
  expect(wideTrip(false)).toBe('trip-view');
});
