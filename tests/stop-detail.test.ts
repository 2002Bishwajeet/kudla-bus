import type { ComponentChildren } from 'preact';
import { beforeAll, describe, expect, it } from 'vitest';
import { indexNetwork } from '../src/data';
import { setLang } from '../src/i18n/t';
import { RouteList } from '../src/screens/Routes';
import { StopDetail } from '../src/screens/StopDetail';
import { route, toyNetwork } from './fixtures/toy-network';
import { nodes, type Node } from './helpers/vnodes';

beforeAll(() => setLang('en'));

const data = indexNetwork(toyNetwork);
const r1 = data.routeById.get('r1')!;
const r4 = data.routeById.get('r4')!;

const lists = (stopId: string, routes = [r1]) =>
  nodes(StopDetail({ stop: data.stopById.get(stopId)!, routes, data, map: null }) as ComponentChildren)
    .filter((n: Node) => n.type === (RouteList as unknown))
    .map((n) => ({
      label: n.props.label,
      routes: (n.props.routes as typeof r1[]).map((r) => r.id),
      back: [...(n.props.back as Set<string>)],
    }));

describe('StopDetail (#297)', () => {
  it('groups the buses by the way they go, each under the next stop', () => {
    const r6 = route('r6', '6', ['a', 'b', 'c', 'd']);
    expect(lists('b', [r1, r6])).toEqual([
      { label: 'Toward Stop C, then Stop D', routes: ['r1', 'r6'], back: [] },
      { label: 'Toward Stop A', routes: ['r1', 'r6'], back: ['r1', 'r6'] },
    ]);
  });

  it('keeps one list when every bus goes the same way', () => {
    expect(lists('j', [r4])).toEqual([{ label: 'Buses at Stop J', routes: ['r4'], back: [] }]);
  });
});
