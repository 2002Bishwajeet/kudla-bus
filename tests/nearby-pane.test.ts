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
const net = vi.hoisted(() => ({ online: false }));

vi.mock('../src/map/support', () => ({ mapSupported: () => true }));
vi.mock('../src/map/offline', () => ({ mapReachable: () => map.reachable }));
vi.mock('../src/ui/Report', async (actual) => ({
  ...(await actual<typeof import('../src/ui/Report')>()),
  useOnline: () => net.online,
}));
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

function detailPane(status: LocationState['status'], reachable = true, online = false) {
  map.reachable = reachable;
  net.online = online;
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

const paneMap = (reachable: boolean, online = false) => {
  map.reachable = reachable;
  net.online = online;
  const consumer = ShowMap({ answer: { lines: [], stops: [a] }, title: '' }) as Node;
  return (consumer.props.children as (inPane: boolean) => Node)(true);
};
const drawn = (inline: Node) => (inline.type as (props: unknown) => Node | null)(inline.props);

test('a map drawn in the detail pane lets the pane scroll past it (#139)', () => {
  expect(paneMap(true).props.scrollZoom).toBe(false);
});

test('offline with no saved map, the detail pane draws no map (#139)', () => {
  expect(drawn(paneMap(false))).toBeNull();
});

test('with location off, the detail pane maps no stops near an old fix (#139)', () => {
  expect(detailPane('off')).toBeFalsy();
});

test('back online with no saved map, the Nearby pane maps the stops near me again (#155)', () => {
  expect((detailPane('fresh', false, true) as Node).type).toBe(ShowMap);
});

test('back online with no saved map, a map in the detail pane is drawn again (#155)', () => {
  expect(drawn(paneMap(false, true))).not.toBeNull();
});

function listPane(wide: boolean, reachable = true) {
  map.reachable = reachable;
  net.online = false;
  location.state = { status: 'fresh', fix: { lat: a.lat, lon: a.lon, t: 0 } };
  const page = Nearby({ data, wide, pins: [], onPins: () => {}, onSearch: () => {}, searchOverlay: () => null }) as Node;
  const panes = ([] as ComponentChildren[]).concat(page.props.children as ComponentChildren) as Node[];
  return wide ? (panes.find((n) => n?.type === (TwoPane as unknown))!.props.list as Node) : panes[0];
}

const hasLocateMe = (node: ComponentChildren): boolean =>
  !!node &&
  typeof node === 'object' &&
  ((node as Node).props?.class === 'fab nearby-fab' ||
    ([] as ComponentChildren[]).concat((node as Node).props?.children as ComponentChildren).some(hasLocateMe));

test('on desktop the map in the pane has the Locate button, so none floats over the cards (#208)', () => {
  expect(hasLocateMe(listPane(true))).toBe(false);
  expect(hasLocateMe(listPane(false))).toBe(true);
});

test('on desktop with no map in the pane, Locate me stays in the list (#208)', () => {
  expect(hasLocateMe(listPane(true, false))).toBe(true);
});

test('a click on a pin in the Nearby map opens that stop beside the list (#208)', () => {
  vi.stubGlobal('location', { hash: '' });
  const detail = detailPane('fresh') as Node;
  let tap: (stop: typeof a) => void = () => {};
  (detail.props.onReady as (view: { onPinTap: (cb: typeof tap) => void }) => void)({ onPinTap: (cb) => (tap = cb) });
  tap(a);
  expect(globalThis.location.hash).toBe('#/nearby?stop=a');
  vi.unstubAllGlobals();
});
