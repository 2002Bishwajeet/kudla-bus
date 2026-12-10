import { h, type ComponentChildren } from 'preact';
import { beforeAll, describe, expect, it } from 'vitest';
import { indexNetwork } from '../src/data';
import { setLang } from '../src/i18n/t';
import { ShowMap } from '../src/map/ShowMap';
import { plan, type TripOption } from '../src/routing/plan';
import { rides, type Ride } from '../src/trip';
import { RideStop } from '../src/ui/RideStrip';
import { WrongBus } from '../src/ui/Report';
import { RoutePlate } from '../src/ui/RoutePlate';
import { aboutMinutes, BoardDirection, RidePlates, steps, TripCard, tripName, WalkCard } from '../src/ui/TripCard';
import { stop, toyNetwork } from './fixtures/toy-network';
import { nodes, type Node } from './helpers/vnodes';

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
  const data = indexNetwork(toyNetwork);

  it('names every bus, the time and the changes, so each select link reads differently', () => {
    const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
    expect(tripName(trip, data, 'en')).toBe(`Bus 1 then Bus 2, about ${aboutMinutes(trip.scoreMin)} min, 1 change`);
    const [direct] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'c' });
    expect(tripName(direct, data, 'en')).toBe(`Bus 1, about ${aboutMinutes(direct.scoreMin)} min, Direct`);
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

const is = (component: unknown) => (n: Node) => n.type === component;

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

  it('in the detail pane, does not repeat the list card: the walk to the stop is its title (#139)', () => {
    const card = WalkCard({ metres: 280, from, to, inPane: true, children: go });
    const title = nodes(card).find((n) => n.type === 'h3')!;
    expect(text(title)).toBe('Walk to Stop B');
    expect(text(card)).toContain('4 min · 280 m');
    expect(nodes(card).some(is(RideStop))).toBe(false);
    expect(nodes(card).find(is(ShowMap))!.props.answer).toEqual({ lines: [], stops: [from, to] });
    expect(nodes(card).some((n) => n.props.href === '#go')).toBe(true);
  });

  it('maps only the destination when the walk starts at my location', () => {
    const map = nodes(WalkCard({ metres: 280, to })).find(is(ShowMap))!;
    expect(map.props.answer).toEqual({ lines: [], stops: [to] });
  });
});

describe('RidePlates', () => {
  const data = indexNetwork(toyNetwork);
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

describe('TripCard', () => {
  const walkAside = (approx?: true) => {
    const stops = toyNetwork.stops.map((s) => (s.id === 'a' ? { ...s, approx } : s));
    const data = indexNetwork({ ...toyNetwork, stops });
    const trip = option([{ kind: 'walk', toStop: 'a', metres: 120 }, ride('r1', ['a', 'b'])]);
    const [, strip] = (TripCard({ option: trip, data, fromName: 'Stop A', toName: 'Stop B' }) as Node).props.children as Node[];
    return ((strip.props.children as Node[])[0]).props.aside;
  };

  it('says "about" how far the walk is when it ends at an approximate stop, as search does', () => {
    expect(walkAside(true)).toBe('about 120 m · 2 min');
    expect(walkAside()).toBe('120 m · 2 min');
  });
});

describe('TripCard with two buses', () => {
  const fare = { operator: 'private', minimumInr: 13, studentDiscountPct: 60, studentNote: '', source: '', checked: '' } as const;
  const data = indexNetwork({ ...toyNetwork, fares: [fare] });
  const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
  const start = h('button', { class: 'trip-start' }, 'Start trip');
  const card = TripCard({ option: trip, data, fromName: 'Stop A', toName: 'Stop F', children: start }) as Node;
  const byClass = (cls: string) => nodes(card).find((n) => n.props.class === cls)!;

  it('puts every bus fare on one line and the student discount once', () => {
    const fares = byClass('trip-fares');
    expect(nodes(fares).filter(is(RoutePlate)).map((p) => p.props.number)).toEqual(['1', '2']);
    expect(text(fares)).toBe(' from ₹13 ·  from ₹13Students: 60% off');
  });

  it('names the bus the student discount is for when the other bus has none', () => {
    const routes = toyNetwork.routes.map((r) => (r.id === 'r2' ? { ...r, operator: 'ksrtc' as const } : r));
    const ksrtc = { ...fare, operator: 'ksrtc', minimumInr: 15, studentDiscountPct: 0 } as const;
    const mixed = indexNetwork({ ...toyNetwork, routes, fares: [fare, ksrtc] });
    const fares = nodes(TripCard({ option: trip, data: mixed, fromName: 'Stop A', toName: 'Stop F' }) as Node).find(
      (n) => n.props.class === 'trip-fares',
    )!;
    const student = nodes(fares).find((n) => n.props.class === 'card-meta')!;
    expect(nodes(student).filter(is(RoutePlate)).map((p) => p.props.number)).toEqual(['1']);
    expect(text(student)).toBe(' Students: 60% off');
  });

  it('in a list, names where to board so options can be compared (#139)', () => {
    const select = TripCard({ option: trip, data, fromName: 'Stop A', toName: 'Stop F', select: { href: '#', current: false } });
    expect(text(select as Node)).toContain('Board at Stop A');
  });

  it('says in its meta that the time is an estimate', () => {
    expect(text(byClass('card-meta'))).toBe('1 change · Estimated time');
  });

  it('holds Start trip, then Show map and Wrong bus on one row', () => {
    const parts = (card.props.children as ComponentChildren[]).flat().filter((c): c is Node => !!c && typeof c === 'object');
    const actions = byClass('trip-actions');
    expect(parts.findIndex((n) => n.props.class === 'trip-start')).toBeLessThan(parts.indexOf(actions));
    expect(nodes(actions).map((n) => n.type)).toEqual(expect.arrayContaining([ShowMap, WrongBus]));
  });

  it('in the detail pane draws the map after Wrong bus, so focus reaches the map last (#208)', () => {
    const order = (inPane: boolean) =>
      nodes(TripCard({ option: trip, data, fromName: 'Stop A', toName: 'Stop F', inPane }) as Node)
        .filter((n) => is(ShowMap)(n) || is(WrongBus)(n))
        .map((n) => n.type);
    expect(order(false)).toEqual([ShowMap, WrongBus]);
    expect(order(true)).toEqual([WrongBus, ShowMap]);
  });
});

describe('BoardDirection (#297)', () => {
  const back = ride('r1', ['c', 'b', 'a']);
  const say = (net = toyNetwork) => text(BoardDirection({ data: indexNetwork(net), ride: back }) as Node);

  it('names where the bus is going, its next stop, and the side of the road to wait on', () => {
    expect(say()).toBe('Bus going to Stop A · next stop Stop BWait on the side where traffic goes toward Stop B.');
  });

  it('says to board at the marked spot when the stop has a boarding point for this direction', () => {
    const point = { lat: 12.85, lon: 74.851, toward: 'b', source: 'test' };
    const stops = toyNetwork.stops.map((s) => (s.id === 'c' ? { ...s, points: [point] } : s));
    expect(say({ ...toyNetwork, stops })).toContain('Board here: the spot marked on the map.');
  });

  it('sits under the board step of the plan', () => {
    const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
    const card = TripCard({ option: trip, data: indexNetwork(toyNetwork), fromName: 'Stop A', toName: 'Stop F' }) as Node;
    expect(nodes(card).filter(is(BoardDirection)).map((n) => (n.props.ride as Ride).boardStopId)).toEqual(['a', 'c']);
  });
});
