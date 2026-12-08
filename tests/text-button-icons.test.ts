import type { ComponentChildren, VNode } from 'preact';
import { afterEach, expect, test, vi } from 'vitest';
import { ShowMap } from '../src/map/ShowMap';
import { Flag, MapIcon } from '../src/ui/icons';
import { WrongBus } from '../src/ui/Report';

vi.mock('../src/map/support', () => ({ mapSupported: () => true }));
vi.mock('../src/map/offline', () => ({ mapReachable: () => true }));
vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => {}],
  useEffect: () => {},
  useId: () => 'hint',
}));

type Node = VNode<Record<string, unknown>>;

const children = (v: Node) => ([] as ComponentChildren[]).concat(v.props.children as ComponentChildren) as Node[];
const leadIcon = (v: Node) => children(v)[0].type;

afterEach(() => vi.unstubAllGlobals());

test.each([true, false])('the wrong-bus report leads with the flag icon, online %s (#133)', (onLine) => {
  vi.stubGlobal('navigator', { onLine });
  const report = WrongBus({ report: { shown: [], version: 'v1' } }) as Node;
  const [button] = children(children(report)[0]);
  expect(button.props.class).toBe('btn-text');
  expect(leadIcon(button)).toBe(Flag);
});

const inDetailPane = (v: Node, inPane: boolean) => (v.props.children as (inPane: boolean) => Node)(inPane);

test('Show map leads with the map icon (#133)', () => {
  const button = inDetailPane(ShowMap({ answer: { lines: [], stops: [] }, title: 'Route 2' }) as Node, false);
  expect(button.props.class).toBe('btn-text map-toggle');
  expect(leadIcon(button)).toBe(MapIcon);
});

test('in the detail pane the map is drawn in place, with no button to open it (#139)', () => {
  const answer = { lines: [], stops: [] };
  const map = inDetailPane(ShowMap({ answer, title: 'Route 2' }) as Node, true);
  expect(map.type).not.toBe('button');
  expect(map.props.answer).toBe(answer);
});

test('the inline map is kept when the same stops come in another order, so GPS jitter does not reload it (#139)', () => {
  const stop = (id: string) => ({ id, name: { en: id }, lat: 0, lon: 0, aliases: [] });
  const key = (ids: string[]) => inDetailPane(ShowMap({ answer: { lines: [], stops: ids.map(stop) }, title: 'Nearby' }) as Node, true).key;
  expect(key(['a', 'b'])).toBe(key(['b', 'a']));
  expect(key(['a', 'b'])).not.toBe(key(['a', 'c']));
});

test('the route page shows the map as an outlined button with the map icon (#136)', () => {
  const button = inDetailPane(ShowMap({ answer: { lines: [], stops: [] }, title: 'Route 2', outlined: true }) as Node, false);
  expect(button.props.class).toBe('btn-secondary map-toggle');
  expect(leadIcon(button)).toBe(MapIcon);
});
