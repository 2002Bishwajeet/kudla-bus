import type { ComponentChildren, VNode } from 'preact';
import { afterEach, expect, test, vi } from 'vitest';
import { ShowMap } from '../src/map/ShowMap';
import { Flag, MapIcon } from '../src/ui/icons';
import { WrongBus } from '../src/ui/Report';

vi.mock('../src/map/support', () => ({ mapSupported: () => true }));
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

test('Show map leads with the map icon (#133)', () => {
  const button = ShowMap({ answer: { lines: [], stops: [] }, title: 'Route 2' }) as Node;
  expect(button.props.class).toBe('btn-text map-toggle');
  expect(leadIcon(button)).toBe(MapIcon);
});

test('the route page shows the map as an outlined button with the map icon (#136)', () => {
  const button = ShowMap({ answer: { lines: [], stops: [] }, title: 'Route 2', outlined: true }) as Node;
  expect(button.props.class).toBe('btn-secondary map-toggle');
  expect(leadIcon(button)).toBe(MapIcon);
});
