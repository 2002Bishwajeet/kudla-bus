import { describe, expect, it } from 'vitest';
import { boardsAtPoint, byDirection, headings, headsign, rideHeading } from '../src/direction';
import type { Ride } from '../src/trip';
import type { BoardingPoint, Route, Stop } from '../src/types';
import { route, stop } from './fixtures/toy-network';

const r1 = route('r1', '1', ['a', 'b', 'c', 'd']);
const r6 = route('r6', '6', ['a', 'b', 'c', 'd', 'e']);
const r9 = route('r9', '9', ['x', 'b', 'y']);
const oneWay = route('r4', '4', ['j', 'k', 'l'], undefined, true);

const ride = (routeId: string, stopIds: string[]): Ride => ({
  kind: 'ride',
  routeId,
  boardStopId: stopIds[0],
  alightStopId: stopIds[stopIds.length - 1],
  stopIds,
  stops: stopIds.length - 1,
});

const brief = (r: typeof r1, at: string) => headings(r, at).map((h) => ({ next: h.next, to: headsign(h) }));

describe('headings', () => {
  it('a two-way route leaves a middle stop both ways: on to its `to`, and back to its `from`', () => {
    expect(brief(r1, 'b')).toEqual([
      { next: 'c', to: 'd' },
      { next: 'a', to: 'a' },
    ]);
  });

  it('a one-way route only goes forward', () => {
    expect(brief(oneWay, 'k')).toEqual([{ next: 'l', to: 'l' }]);
  });

  it('at a terminus a two-way route only goes back, and a one-way route goes nowhere', () => {
    expect(brief(r1, 'a')).toEqual([{ next: 'b', to: 'd' }]);
    expect(brief(r1, 'd')).toEqual([{ next: 'c', to: 'a' }]);
    expect(brief(oneWay, 'l')).toEqual([]);
  });

  it('a route that passes a stop twice leaves it every way it goes, each next stop once', () => {
    const loop = route('r5', '5', ['a', 'k', 'm', 'n', 'k']);
    expect(brief(loop, 'k')).toEqual([
      { next: 'm', to: 'k' },
      { next: 'a', to: 'a' },
      { next: 'n', to: 'a' },
    ]);
    const back = rideHeading(loop, ride('r5', ['k', 'n']))!;
    expect([back.next, back.after]).toEqual(['n', ['n', 'm', 'k', 'a']]);
    expect(byDirection([loop], 'k').map((g) => g.next)).toEqual(['m', 'a', 'n']);
  });
});

describe('rideHeading', () => {
  it('names the end of the route in the direction of travel and the next stop', () => {
    const ahead = rideHeading(r1, ride('r1', ['b', 'c', 'd']))!;
    expect([ahead.next, headsign(ahead)]).toEqual(['c', 'd']);
    const back = rideHeading(r1, ride('r1', ['c', 'b', 'a']))!;
    expect([back.next, headsign(back)]).toEqual(['b', 'a']);
  });

  it('works on a one-way route and from a terminus', () => {
    const one = rideHeading(oneWay, ride('r4', ['j', 'k']))!;
    expect([one.next, headsign(one)]).toEqual(['k', 'l']);
    const fromEnd = rideHeading(r1, ride('r1', ['d', 'c']))!;
    expect([fromEnd.next, headsign(fromEnd)]).toEqual(['c', 'a']);
  });
});

describe('byDirection', () => {
  const ids = (groups: ReturnType<typeof byDirection>) =>
    groups.map((g) => ({ next: g.next, far: g.far, routes: g.routes.map((r) => r.id), back: [...g.back] }));

  it('groups a stop served both ways by next stop, a two-way route in both, biggest group first', () => {
    expect(ids(byDirection([r1, r6, r9], 'b'))).toEqual([
      { next: 'c', far: 'd', routes: ['r1', 'r6'], back: [] },
      { next: 'a', far: undefined, routes: ['r1', 'r6'], back: ['r1', 'r6'] },
      { next: 'y', far: undefined, routes: ['r9'], back: [] },
      { next: 'x', far: undefined, routes: ['r9'], back: ['r9'] },
    ]);
  });

  it('puts routes that end here last, under no next stop', () => {
    const groups = byDirection([oneWay, route('r7', '7', ['m', 'l', 'n'])], 'l');
    expect(ids(groups)).toEqual([
      { next: 'n', far: undefined, routes: ['r7'], back: [] },
      { next: 'm', far: undefined, routes: ['r7'], back: ['r7'] },
      { next: undefined, far: undefined, routes: ['r4'], back: [] },
    ]);
  });

  it('puts a direction only unconfirmed routes take after the confirmed ones, however many there are (#305)', () => {
    const old = (id: string, stopIds: string[]): Route => ({ ...route(id, id, stopIds, undefined, true), numberConfidence: 'old' });
    const groups = byDirection([route('r7', '7', ['l', 'n'], undefined, true), old('o1', ['l', 'm']), old('o2', ['l', 'm'])], 'l');
    expect(ids(groups).map((g) => [g.next, g.routes])).toEqual([
      ['n', ['r7']],
      ['m', ['o1', 'o2']],
    ]);
  });

  it('gives one group when every route goes the same way', () => {
    expect(ids(byDirection([oneWay], 'j'))).toEqual([{ next: 'k', far: 'l', routes: ['r4'], back: [] }]);
  });
});

describe('boardsAtPoint', () => {
  const point = (p: Partial<BoardingPoint>): BoardingPoint => ({ lat: 12.9, lon: 74.9, source: 'test', ...p });
  const at = (points: BoardingPoint[]): Stop => ({ ...stop('b', 0, 1), points });

  it('follows the boarding-point lookup order: this direction or this route, never another direction', () => {
    const r = ride('r1', ['b', 'c', 'd']);
    expect(boardsAtPoint(at([]), r)).toBe(false);
    expect(boardsAtPoint(at([point({ toward: 'a' })]), r)).toBe(false);
    expect(boardsAtPoint(at([point({ toward: 'c' })]), r)).toBe(true);
    expect(boardsAtPoint(at([point({ routes: ['r1'] })]), r)).toBe(true);
    expect(boardsAtPoint(at([point({ routes: ['r1'], toward: 'a' })]), r)).toBe(false);
    expect(boardsAtPoint(at([point({ routes: ['r2'], toward: 'c' })]), r)).toBe(false);
  });
});
