import type { VNode } from 'preact';
import { beforeAll, describe, expect, it } from 'vitest';
import type { NetworkData } from '../src/data';
import { setLang } from '../src/i18n/t';
import { plan, type TripOption } from '../src/routing/plan';
import { rides } from '../src/trip';
import type { Departures } from '../src/types';
import { RoutePlate } from '../src/ui/RoutePlate';
import { aboutMinutes, RidePlates, steps, stopLabel, timing, TripCard } from '../src/ui/TripCard';
import { route, toyNetwork } from './fixtures/toy-network';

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

describe('RidePlates', () => {
  const data: NetworkData = {
    network: toyNetwork,
    stopById: new Map(toyNetwork.stops.map((s) => [s.id, s])),
    routeById: new Map(toyNetwork.routes.map((r) => [r.id, r])),
  };
  const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
  type Node = VNode<Record<string, unknown>>;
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

describe('TripCard', () => {
  type Node = VNode<Record<string, unknown>>;
  const walkAside = (approx?: true) => {
    const stops = toyNetwork.stops.map((s) => (s.id === 'a' ? { ...s, approx } : s));
    const data = { network: toyNetwork, stopById: new Map(stops.map((s) => [s.id, s])), routeById: new Map(toyNetwork.routes.map((r) => [r.id, r])) };
    const trip = option([{ kind: 'walk', toStop: 'a', metres: 120 }, ride('r1', ['a', 'b'])]);
    const [, strip] = (TripCard({ option: trip, data, toName: 'Stop B' }) as Node).props.children as Node[];
    return ((strip.props.children as Node[])[0]).props.aside;
  };

  it('says "about" how far the walk is when it ends at an approximate stop, as search does', () => {
    expect(walkAside(true)).toBe('about 120 m · 2 min');
    expect(walkAside()).toBe('120 m · 2 min');
  });
});
