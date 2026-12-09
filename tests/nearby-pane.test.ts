import { readFileSync } from 'node:fs';
import type { ComponentChildren, VNode } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import type { LocationState } from '../src/location';
import { ShowMap } from '../src/map/ShowMap';
import { Nearby } from '../src/screens/Nearby';
import { StopCard } from '../src/ui/StopCard';
import { TwoPane } from '../src/ui/TwoPane';
import { toyNetwork } from './fixtures/toy-network';

const location = vi.hoisted(() => ({ state: {} as LocationState }));
const map = vi.hoisted(() => ({ reachable: true }));
const net = vi.hoisted(() => ({ online: false }));
const hooks = vi.hoisted(() => ({ state: [] as unknown[], i: 0 }));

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
  useState: <T>(init: T | (() => T)) => {
    const i = hooks.i++;
    if (!(i in hooks.state)) hooks.state[i] = typeof init === 'function' ? (init as () => T)() : init;
    return [hooks.state[i], (v: T) => (hooks.state[i] = v)];
  },
  useRef: () => ({ current: null }),
}));

type Node = VNode<Record<string, unknown>>;

const data = indexNetwork(toyNetwork);
const a = toyNetwork.stops.find((s) => s.id === 'a')!;

beforeEach(() => {
  hooks.state = [];
  hooks.i = 0;
});

interface Render {
  wide?: boolean;
  status?: LocationState['status'];
  reachable?: boolean;
  online?: boolean;
  selected?: string;
}

function renderNearby({ wide = true, status = 'fresh', reachable = true, online = false, selected }: Render = {}) {
  map.reachable = reachable;
  net.online = online;
  location.state = { status, fix: { lat: a.lat, lon: a.lon, t: 0 } };
  hooks.i = 0;
  const page = Nearby({ data, wide, selected, pins: [], onPins: () => {}, onSearch: () => {}, searchOverlay: () => null }) as Node;
  const panes = ([] as ComponentChildren[]).concat(page.props.children as ComponentChildren) as Node[];
  const twoPane = panes.find((n) => n?.type === (TwoPane as unknown));
  return { list: (twoPane ? twoPane.props.list : panes[0]) as Node, detail: twoPane?.props.detail as Node | false };
}

const detailPane = (status: LocationState['status'], reachable = true, online = false) => renderNearby({ status, reachable, online }).detail;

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

const nodes = (node: ComponentChildren): Node[] =>
  !node || typeof node !== 'object'
    ? []
    : [node as Node, ...([] as ComponentChildren[]).concat((node as Node).props?.children as ComponentChildren).flatMap(nodes)];
const hasLocateMe = (node: Node) => nodes(node).some((n) => n.props?.class === 'fab nearby-fab');
const fabHidden = /([^{}]*)\{\s*display:\s*none;?\s*\}/g;

test('Locate me stays in the list; only the pane map\'s own Locate button, once drawn, hides it, so a reloading or failed map never leaves Nearby without one (#208)', () => {
  expect(hasLocateMe(renderNearby().list)).toBe(true);
  expect(hasLocateMe(renderNearby({ selected: 'a' }).list)).toBe(true);
  const hiders = [...readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8').matchAll(fabHidden)]
    .map(([, selector]) => selector.trim())
    .filter((selector) => selector.includes('.nearby-fab'));
  expect(hiders).toEqual(['.two-pane:has(.pane-detail .map-locate) .nearby-fab']);
});

test('hovering or focusing a stop card rings its pin on the map, and leaving clears it (#208)', () => {
  const cards = () => nodes(renderNearby().list).find((n) => n.props.class === 'stop-cards')!;
  const card = nodes(cards()).find((n) => n.type === (StopCard as unknown))!;
  const li = StopCard(card.props as unknown as Parameters<typeof StopCard>[0]) as Node;
  const event = { target: { closest: (sel: string) => (sel === '[data-stop]' ? { dataset: { stop: li.props['data-stop'] } } : null) } };
  const lit = () => ((renderNearby().detail as Node).props.focus as { next?: { id: string } }).next?.id;

  for (const [enter, leave] of [
    ['onMouseOver', 'onMouseLeave'],
    ['onFocusIn', 'onFocusOut'],
  ] as const) {
    (cards().props[enter] as (e: unknown) => void)(event);
    expect(lit(), enter).toBe((card.props.stop as { id: string }).id);
    (cards().props[leave] as () => void)();
    expect(lit(), leave).toBeUndefined();
  }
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
