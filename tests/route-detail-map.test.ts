import { beforeAll, expect, test, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import { setLang } from '../src/i18n/t';
import { ShowMap } from '../src/map/ShowMap';
import { RouteDetail } from '../src/screens/RouteDetail';
import { RouteStops } from '../src/screens/RouteStops';
import { WrongBus } from '../src/ui/Report';
import { toyNetwork } from './fixtures/toy-network';
import { nodes, type Node } from './helpers/vnodes';

const screen = vi.hoisted(() => ({ inPane: false, ultrawide: false }));

vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useContext: () => screen.inPane,
  useState: <T>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => {}],
  useEffect: () => {},
}));

const data = indexNetwork(toyNetwork);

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

test('a route only the Mangalore India blog lists says so instead of "number may have changed" (#283)', () => {
  const notes = (route: Partial<(typeof toyNetwork.routes)[number]>) => {
    const routes = toyNetwork.routes.map((r) => (r.id === 'r1' ? { ...r, ...route } : r));
    return nodes(RouteDetail({ id: 'r1', data: indexNetwork({ ...toyNetwork, routes }) }) as Node)
      .filter((n) => n.type === 'span')
      .map((n) => n.props.children);
  };
  expect(notes({ numberConfidence: 'old' })).toContain('number may have changed');
  const blog = notes({ numberConfidence: 'old', source: 'blog' });
  expect(blog).toContain('From an older community list; check the board on the bus');
  expect(blog).not.toContain('number may have changed');
});
