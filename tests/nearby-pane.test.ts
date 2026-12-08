import type { ComponentChildren, VNode } from 'preact';
import { expect, test, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import type { LocationState } from '../src/location';
import { ShowMap } from '../src/map/ShowMap';
import { Nearby } from '../src/screens/Nearby';
import { TwoPane } from '../src/ui/TwoPane';
import { toyNetwork } from './fixtures/toy-network';

const location = vi.hoisted(() => ({ state: {} as LocationState }));
const map = vi.hoisted(() => ({ reachable: true }));

vi.mock('../src/map/support', () => ({ mapSupported: () => true }));
vi.mock('../src/map/offline', () => ({ mapReachable: () => map.reachable }));
vi.mock('../src/location', async (actual) => ({
  ...(await actual<typeof import('../src/location')>()),
  useLocation: () => ({ ...location.state, request: () => {} }),
}));
vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => {}],
  useRef: () => ({ current: null }),
}));

type Node = VNode<Record<string, unknown>>;

const data = indexNetwork(toyNetwork);
const a = toyNetwork.stops.find((s) => s.id === 'a')!;

function detailPane(status: LocationState['status'], reachable = true) {
  map.reachable = reachable;
  location.state = { status, fix: { lat: a.lat, lon: a.lon, t: 0 } };
  const page = Nearby({ data, wide: true, pins: [], onPins: () => {}, onSearch: () => {}, searchOverlay: () => null }) as Node;
  const panes = ([] as ComponentChildren[]).concat(page.props.children as ComponentChildren) as Node[];
  return panes.find((n) => n?.type === (TwoPane as unknown))!.props.detail as Node | false;
}

test('on desktop the detail pane maps the stops near me, and the wheel zooms that map (#139)', () => {
  const detail = detailPane('fresh') as Node;
  expect(detail.type).toBe(ShowMap);
  expect(detail.props.scrollZoom).toBe(true);
});

test('offline with no saved map, the detail pane falls back to its empty state (#139)', () => {
  expect(detailPane('fresh', false)).toBeFalsy();
});

const paneMap = (reachable: boolean) => {
  map.reachable = reachable;
  const consumer = ShowMap({ answer: { lines: [], stops: [a] }, title: '' }) as Node;
  return (consumer.props.children as (inPane: boolean) => Node | false)(true);
};

test('a map drawn in the detail pane lets the pane scroll past it (#139)', () => {
  expect((paneMap(true) as Node).props.scrollZoom).toBe(false);
});

test('offline with no saved map, the detail pane draws no map (#139)', () => {
  expect(paneMap(false)).toBe(false);
});

test('with location off, the detail pane maps no stops near an old fix (#139)', () => {
  expect(detailPane('off')).toBeFalsy();
});
