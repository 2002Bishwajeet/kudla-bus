import type { ComponentChildren, VNode } from 'preact';
import { beforeAll, expect, test, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import { setLang } from '../src/i18n/t';
import { ShowMap } from '../src/map/ShowMap';
import { RouteDetail } from '../src/screens/RouteDetail';
import { RouteStops } from '../src/screens/RouteStops';
import { WrongBus } from '../src/ui/Report';
import { toyNetwork } from './fixtures/toy-network';

const screen = vi.hoisted(() => ({ inPane: false, ultrawide: false }));

vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useContext: () => screen.inPane,
  useState: <T>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => {}],
  useEffect: () => {},
}));

type Node = VNode<Record<string, unknown>>;

const data = indexNetwork(toyNetwork);
const nodes = (node: ComponentChildren): Node[] =>
  !node || typeof node !== 'object'
    ? []
    : [node as Node, ...([] as ComponentChildren[]).concat((node as Node).props?.children as ComponentChildren).flatMap(nodes)];

beforeAll(() => {
  setLang('en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1600px)' && screen.ultrawide }));
});

const order = (inPane: boolean, ultrawide: boolean) => {
  Object.assign(screen, { inPane, ultrawide });
  return nodes(RouteDetail({ id: 'r1', data }) as Node)
    .map((n) => n.type)
    .filter((type) => [ShowMap, RouteStops, WrongBus].includes(type as never));
};

test('below 1600 px the route map sits under the route header, above the stops (#208)', () => {
  expect(order(false, false)).toEqual([ShowMap, RouteStops, WrongBus]);
  expect(order(true, false)).toEqual([ShowMap, RouteStops, WrongBus]);
  expect(order(false, true)).toEqual([ShowMap, RouteStops, WrongBus]);
});

test('from 1600 px the pane map stands beside the stops, so focus reaches it last (#208)', () => {
  expect(order(true, true)).toEqual([RouteStops, WrongBus, ShowMap]);
});
