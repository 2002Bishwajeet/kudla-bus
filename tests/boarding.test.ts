import type { ComponentChildren, VNode } from 'preact';
import { beforeAll, describe, expect, it } from 'vitest';
import { indexNetwork } from '../src/data';
import { setLang } from '../src/i18n/t';
import { tripAnswer, tripFocus } from '../src/map/answer';
import { boardingPoint, placed, rideEnds, towardAfter } from '../src/routing/boarding';
import { walkMetres } from '../src/routing/geo';
import { plan, type TripOption } from '../src/routing/plan';
import { advance, rides, type ActiveTrip } from '../src/trip';
import type { BoardingPoint, Network, Stop } from '../src/types';
import { MapsLink } from '../src/ui/MapsLink';
import { TripCard } from '../src/ui/TripCard';
import { route, toyNetwork } from './fixtures/toy-network';

beforeAll(() => setLang('en'));

// Kankanady on an east–west road: Pumpwell to the east, Falnir to the west, one side of the road per direction.
const towardPumpwell: BoardingPoint = { lat: 12.8703, lon: 74.85, toward: 'pumpwell', source: 'test' };
const towardFalnir: BoardingPoint = { lat: 12.8697, lon: 74.85, toward: 'falnir', source: 'test' };
const place = (id: string, lat: number, lon: number, points?: BoardingPoint[]): Stop => ({
  id,
  name: { en: id[0].toUpperCase() + id.slice(1) },
  lat,
  lon,
  aliases: [],
  ...(points && { points }),
});
const pumpwell = place('pumpwell', 12.87, 74.865);
const kankanady = place('kankanady', 12.87, 74.85, [towardPumpwell, towardFalnir]);
const falnir = place('falnir', 12.87, 74.835);
const net: Network = { ...toyNetwork, stops: [pumpwell, kankanady, falnir], routes: [route('r3', '3', ['pumpwell', 'kankanady', 'falnir'], 10)] };
const data = indexNetwork(net);
const north = { lat: 12.873, lon: 74.85 };

const ride = (stopIds: string[]) =>
  ({ kind: 'ride', routeId: 'r3', boardStopId: stopIds[0], alightStopId: stopIds[stopIds.length - 1], stopIds, stops: stopIds.length - 1 }) as const;

describe('boardingPoint', () => {
  const forRoute = (routes: string[], toward?: string): BoardingPoint => ({ lat: 1, lon: 1, routes, toward, source: 'test' });

  it('without points, is the stop itself', () => {
    expect(boardingPoint(pumpwell, 'r3', 'kankanady')).toBe(pumpwell);
  });

  it('picks the side of the road the bus is heading for', () => {
    expect(boardingPoint(kankanady, 'r3', 'falnir')).toBe(towardFalnir);
    expect(boardingPoint(kankanady, 'r3', 'pumpwell')).toBe(towardPumpwell);
  });

  it('prefers the route and direction, then the direction, then the route, then the stop', () => {
    const both = forRoute(['r3'], 'falnir');
    const routeOnly = forRoute(['r3']);
    const stop = { ...kankanady, points: [routeOnly, towardFalnir, both] };
    expect(boardingPoint(stop, 'r3', 'falnir')).toBe(both);
    expect(boardingPoint(stop, 'r9', 'falnir')).toBe(towardFalnir);
    expect(boardingPoint(stop, 'r3', 'pumpwell')).toBe(routeOnly);
    expect(boardingPoint(stop, 'r9', 'pumpwell')).toBe(stop);
  });

  it('never sends a bus to a point for its route in the other direction', () => {
    const stop = { ...kankanady, points: [forRoute(['r3'], 'pumpwell')] };
    expect(boardingPoint(stop, 'r3', 'falnir')).toBe(stop);
  });

  it('never sends a bus to a point in its direction for other routes', () => {
    const ksrtcOnly = forRoute(['ksrtc-1'], 'falnir');
    expect(boardingPoint({ ...kankanady, points: [ksrtcOnly, towardFalnir] }, 'r3', 'falnir')).toBe(towardFalnir);
    const ksrtcStop = { ...kankanady, points: [ksrtcOnly] };
    expect(boardingPoint(ksrtcStop, 'r3', 'falnir')).toBe(ksrtcStop);
  });
});

describe('towardAfter', () => {
  const r3 = data.routeById.get('r3')!;

  it('is the stop after the last one ridden, either way along a two-way route', () => {
    expect(towardAfter(r3, ride(['pumpwell', 'kankanady']))).toBe('falnir');
    expect(towardAfter(r3, ride(['falnir', 'kankanady']))).toBe('pumpwell');
  });

  it('is nothing at the end of the route or without the route', () => {
    expect(towardAfter(r3, ride(['kankanady', 'falnir']))).toBeUndefined();
    expect(towardAfter(undefined, ride(['pumpwell', 'kankanady']))).toBeUndefined();
  });

  it('places the ends of a ride by its direction', () => {
    expect(rideEnds(data.stopById, ride(['pumpwell', 'kankanady']), r3)).toEqual({ board: pumpwell, alight: towardFalnir });
    expect(rideEnds(data.stopById, ride(['kankanady', 'pumpwell']), r3)).toEqual({ board: towardPumpwell, alight: pumpwell });
  });
});

describe('placed', () => {
  it('moves the stop to the point, exactly, and leaves it alone without one', () => {
    const approx = { ...kankanady, approx: true as const };
    expect(placed(approx, towardFalnir)).toEqual({ ...kankanady, lat: towardFalnir.lat, lon: towardFalnir.lon });
    expect(placed(pumpwell, pumpwell)).toBe(pumpwell);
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

describe('Plan with a two-sided Kankanady (#183)', () => {
  const trip = (to: string) => plan(net, north, { stopId: to })[0];
  const mapsStop = (option: TripOption) =>
    nodes(TripCard({ option, data, fromName: 'Here', toName: 'There' })).find(is(MapsLink))!.props.stop as Stop;

  it('for a bus toward Falnir, walks to the Falnir-side point and links Maps there', () => {
    const option = trip('falnir');
    expect(option.legs[0]).toMatchObject({ kind: 'walk', toStop: 'kankanady', metres: walkMetres(north, towardFalnir) });
    expect(option.walkMetres).toBe(walkMetres(north, towardFalnir));
    expect(mapsStop(option)).toMatchObject({ id: 'kankanady', lat: towardFalnir.lat, lon: towardFalnir.lon });
  });

  it('for a bus toward Pumpwell, walks to the other side', () => {
    const option = trip('pumpwell');
    expect(option.legs[0]).toMatchObject({ kind: 'walk', toStop: 'kankanady', metres: walkMetres(north, towardPumpwell) });
    expect(mapsStop(option)).toMatchObject({ lat: towardPumpwell.lat, lon: towardPumpwell.lon });
  });

  it('starting at the stop itself, walks to the side the bus stops at (#190)', () => {
    const [option] = plan(net, { stopId: 'kankanady' }, { stopId: 'falnir' });
    expect(option.legs[0]).toEqual({ kind: 'walk', toStop: 'kankanady', metres: walkMetres(kankanady, towardFalnir) });
  });

  it('measures the walk on from where the bus lets you off', () => {
    const [option] = plan(net, { stopId: 'pumpwell' }, north);
    expect(option.legs.at(-1)).toEqual({ kind: 'walk', fromStop: 'kankanady', metres: walkMetres(towardFalnir, north) });
  });
});

describe('Trip with a two-sided Kankanady (#183)', () => {
  const option = plan(net, { stopId: 'falnir' }, { stopId: 'kankanady' })[0];
  const onBoard: ActiveTrip = { option, leg: 0, phase: 'onBoard', boarded: 0, passed: 0 };
  const bejai = place('bejai', 12.88, 74.85);
  const corner: BoardingPoint = { lat: 12.8705, lon: 74.8502, toward: 'bejai', source: 'test' };
  const change = indexNetwork({
    ...net,
    stops: [pumpwell, { ...kankanady, points: [towardPumpwell, towardFalnir, corner] }, falnir, bejai],
    routes: [...net.routes, route('r4', '4', ['kankanady', 'bejai'], 10)],
  });
  const twoRides = plan(change.network, { stopId: 'pumpwell' }, { stopId: 'bejai' })[0];

  it('marks the exit on the side the bus stops at, and draws the ride to it', () => {
    expect(rides(option)[0].stopIds).toEqual(['falnir', 'kankanady']);
    expect(tripFocus(data, onBoard).exit).toMatchObject({ id: 'kankanady', lat: towardPumpwell.lat, lon: towardPumpwell.lon });
    const answer = tripAnswer(data, option);
    expect(answer.lines[0][1]).toMatchObject({ lat: towardPumpwell.lat });
    expect(answer.stops.map((s) => s.lat)).toEqual([falnir.lat, towardPumpwell.lat]);
  });

  it('gives the map the same placed stops on every render, so it does not re-fit (#183)', () => {
    const toBoard: ActiveTrip = { ...onBoard, phase: 'toBoard' };
    const back = plan(net, { stopId: 'kankanady' }, { stopId: 'falnir' })[0];
    const walking: ActiveTrip = { option: back, leg: 0, phase: 'toBoard', boarded: 0, passed: 0 };
    expect(tripFocus(data, walking).walkTo).toMatchObject({ lat: towardFalnir.lat });
    expect(tripFocus(data, walking).walkTo).toBe(tripFocus(data, walking).walkTo);
    expect(tripFocus(data, toBoard).exit).toBe(tripFocus(data, toBoard).exit);
  });

  it('marks both sides at a change at Kankanady: where one bus lets you off and where the next one boards', () => {
    expect(rides(twoRides).map((r) => r.routeId)).toEqual(['r3', 'r4']);
    expect(tripAnswer(change, twoRides).stops.map((s) => [s.id, s.lat])).toEqual([
      ['pumpwell', pumpwell.lat],
      ['kankanady', towardFalnir.lat],
      ['kankanady', corner.lat],
      ['bejai', bejai.lat],
    ]);
  });

  it('walks from where one bus lets you off to where the next one boards at the same stop (#190)', () => {
    const metres = walkMetres(towardFalnir, corner);
    expect(twoRides.legs.map((l) => l.kind)).toEqual(['ride', 'walk', 'ride']);
    expect(twoRides.legs[1]).toEqual({ kind: 'walk', fromStop: 'kankanady', toStop: 'kankanady', metres });
    expect(twoRides.walkMetres).toBe(metres);
  });

  it('times the get-off alert from that side', () => {
    const fix = { lat: towardPumpwell.lat + 0.0026, lon: 74.85 };
    expect(advance(onBoard, fix, data.stopById, data.routeById).phase).toBe('nearGetOff');
    expect(advance(onBoard, fix, data.stopById).phase).toBe('onBoard');
  });
});
