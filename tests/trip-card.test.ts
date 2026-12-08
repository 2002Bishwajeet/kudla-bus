import { h, type ComponentChildren, type VNode } from 'preact';
import { beforeAll, describe, expect, it } from 'vitest';
import type { NetworkData } from '../src/data';
import { setLang } from '../src/i18n/t';
import { ShowMap } from '../src/map/ShowMap';
import { plan, type TripOption } from '../src/routing/plan';
import { rides } from '../src/trip';
import type { Departures } from '../src/types';
import { RideStop } from '../src/ui/RideStrip';
import { RoutePlate } from '../src/ui/RoutePlate';
import { aboutMinutes, RidePlates, steps, stopLabel, timing, tripName, WalkCard } from '../src/ui/TripCard';
import { route, stop, toyNetwork } from './fixtures/toy-network';

beforeAll(() => setLang('en'));

const option = (legs: TripOption['legs']): TripOption => ({ legs, changes: 0, walkMetres: 0, scoreMin: 0 });
const ride = (routeId: string, stopIds: string[]) =>
  ({ kind: 'ride', routeId, boardStopId: stopIds[0], alightStopId: stopIds[stopIds.length - 1], stopIds, stops: stopIds.length - 1 }) as const;

describe('steps', () => {
  it('walks to the stop, boards, gets off and walks on', () => {
    const trip = option([
      { kind: 'walk', toStop: 'a', metres: 120 },
      ride('r1', ['a', 'b', 'c', 'd']),
      { kind: 'walk', fromStop: 'd', metres: 300 },
    ]);
    expect(steps(trip)).toEqual([
      { kind: 'walk', stopId: 'a', metres: 120 },
      { kind: 'board', stopId: 'a', routeId: 'r1' },
      { kind: 'alight', stopId: 'd', stops: 3 },
      { kind: 'walk', stopId: undefined, metres: 300 },
    ]);
  });

  it('names the change stop of every bus but the last', () => {
    const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
    expect(steps(trip)).toEqual([
      { kind: 'board', stopId: 'a', routeId: 'r1' },
      { kind: 'change', stopId: 'c', stops: 2 },
      { kind: 'board', stopId: 'c', routeId: 'r2' },
      { kind: 'alight', stopId: 'f', stops: 2 },
    ]);
  });

  it('keeps the walk between two stops at a change', () => {
    const [trip] = plan(toyNetwork, { stopId: 'e' }, { stopId: 'i' });
    const kinds = steps(trip).map((s) => `${s.kind}:${s.stopId}`);
    expect(kinds).toEqual(['board:e', 'change:f', 'walk:g', 'board:g', 'alight:i']);
  });
});

describe('tripName', () => {
  const data = {
    network: toyNetwork,
    stopById: new Map(toyNetwork.stops.map((s) => [s.id, s])),
    routeById: new Map(toyNetwork.routes.map((r) => [r.id, r])),
  };

  it('names every bus, the time and the changes, so each select link reads differently', () => {
    const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
    expect(tripName(trip, data)).toBe(`Bus 1 then Bus 2, about ${aboutMinutes(trip.scoreMin)} min, 1 change`);
    const [direct] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'c' });
    expect(tripName(direct, data)).toBe(`Bus 1, about ${aboutMinutes(direct.scoreMin)} min, Direct`);
  });
});

describe('aboutMinutes', () => {
  it('rounds the score to 5 minutes, never below 5', () => {
    expect(aboutMinutes(40)).toBe(40);
    expect(aboutMinutes(42.4)).toBe(40);
    expect(aboutMinutes(42.5)).toBe(45);
    expect(aboutMinutes(7.5)).toBe(10);
    expect(aboutMinutes(1)).toBe(5);
  });
});

describe('timing', () => {
  const now = new Date('2026-12-07T10:30+05:30');
  const dep = (fromStopId: string, checked = '2026-11-01'): Departures => ({
    fromStopId,
    times: ['06:40', '10:40', '10:55'],
    days: 'daily',
    source: 'timing board',
    checked,
  });

  it('shows the frequency when there is no timetable', () => {
    expect(timing(route('r1', '1', ['a', 'b'], 10), 'a', now)).toBe('about every 10 min');
  });

  it('shows the published text for an irregular route', () => {
    expect(timing(route('r3', '3', ['a', 'b']), 'a', now)).toBe('Irregular');
  });

  it('shows the next departures from the boarding stop', () => {
    const r = { ...route('r1', '1', ['a', 'b'], 10), departures: [dep('a')] };
    expect(timing(r, 'a', now)).toBe('Next: 10:40, 10:55');
  });

  it('ignores departure times from another stop', () => {
    const r = { ...route('r1', '1', ['a', 'b'], 10), departures: [dep('b')] };
    expect(timing(r, 'a', now)).toBe('about every 10 min');
  });

  it('marks timings checked more than 6 months ago', () => {
    const r = { ...route('r1', '1', ['a', 'b'], 10), departures: [dep('a', '2026-05-01')] };
    expect(timing(r, 'a', now)).toBe('Next: 10:40, 10:55 · may have changed');
  });
});

type Node = VNode<Record<string, unknown>>;
const is = (component: unknown) => (n: Node) => n.type === component;

function nodes(tree: ComponentChildren): Node[] {
  if (tree == null || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  const v = tree as Node;
  return [v, ...nodes(v.props.children as ComponentChildren)];
}

function text(tree: ComponentChildren): string {
  if (tree == null || typeof tree === 'boolean') return '';
  if (typeof tree !== 'object') return String(tree);
  if (Array.isArray(tree)) return tree.map(text).join('');
  return text((tree as Node).props.children as ComponentChildren);
}

describe('WalkCard', () => {
  const from = stop('a', 0, 0);
  const to = stop('b', 0, 1);
  const go = h('a', { href: '#go' }, 'Go');

  it('in a list, links its time to the walk detail and holds nothing else', () => {
    const card = WalkCard({ metres: 280, from, to, select: { href: '#/plan?trip=walk', current: true }, children: go });
    const link = nodes(card).find((n) => n.props.class === 'card-link')!;
    expect(link.props.href).toBe('#/plan?trip=walk');
    expect(link.props['aria-current']).toBe('true');
    expect(link.props['aria-label']).toBe(`Walk, ${text(link)}`);
    expect(text(card)).toContain('Walk');
    expect(nodes(card).some((n) => is(ShowMap)(n) || is(RideStop)(n) || n.props.href === '#go')).toBe(false);
  });

  it('in detail, names the destination with distance and time, maps both ends and holds the action', () => {
    const card = WalkCard({ metres: 280, from, to, children: go });
    const row = nodes(card).find(is(RideStop))!;
    expect(row.props.kind).toBe('walk');
    expect(text(row.props.children as ComponentChildren)).toBe('Walk to Stop B');
    expect(text(card)).toContain('280 m');
    expect(text(card)).toContain('4 min');
    const map = nodes(card).find(is(ShowMap))!;
    expect(map.props.answer).toEqual({ lines: [], stops: [from, to] });
    expect(nodes(card).some((n) => n.props.href === '#go')).toBe(true);
  });

  it('maps only the destination when the walk starts at my location', () => {
    const map = nodes(WalkCard({ metres: 280, to })).find(is(ShowMap))!;
    expect(map.props.answer).toEqual({ lines: [], stops: [to] });
  });
});

describe('RidePlates', () => {
  const data: NetworkData = {
    network: toyNetwork,
    stopById: new Map(toyNetwork.stops.map((s) => [s.id, s])),
    routeById: new Map(toyNetwork.routes.map((r) => [r.id, r])),
  };
  const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
  const parts = (linked?: boolean) =>
    ((RidePlates({ data, rides: rides(trip), linked }) as Node).props.children as Node[]).map((f) => f.props.children as [Node | false, Node]);

  it('shows every bus in order, with "then" between them', () => {
    const [[none, first], [then, second]] = parts();
    expect(none).toBe(false);
    expect(then && then.props.children).toBe('then');
    expect([first, second].map((p) => [p.type, p.props.number, p.props.size])).toEqual([
      [RoutePlate, '1', 'large'],
      [RoutePlate, '2', 'large'],
    ]);
  });

  it('links each plate to its route only when asked', () => {
    expect(parts(true).map(([, a]) => [a.type, a.props.href])).toEqual([
      ['a', '#/route/r1'],
      ['a', '#/route/r2'],
    ]);
  });
});

describe('stopLabel', () => {
  it('names a stop, or falls back to its id', () => {
    const data = { network: toyNetwork, stopById: new Map(toyNetwork.stops.map((s) => [s.id, s])), routeById: new Map() } as NetworkData;
    expect(stopLabel(data, 'a')).toBe('Stop A');
    expect(stopLabel(data, 'gone')).toBe('gone');
  });
});
