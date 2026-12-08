import { describe, expect, test } from 'vitest';
import { makeKey } from '../../scripts/data/match';
import { segmentDistance, snapStops, type SnapStop } from '../../scripts/data/snap';
import type { SlimElement } from '../../scripts/fetch-raw';

const node = (id: number, lat: number, lon: number, tags: Record<string, string>): SlimElement => ({ type: 'node', id, lat, lon, tags });
const stop = (id: string, lat: number, lon: number, exact = false): SnapStop => ({ id, lat, lon, keys: [id], exact });
const key = makeKey({});

// A road due north along lon 74.84 from A to B, 2.2 km; at this latitude 0.001° of longitude ≈ 108 m.
const A = stop('a', 12.86, 74.84, true);
const B = stop('b', 12.88, 74.84, true);
/** An area point 217 m east of the road. */
const X = stop('kadri', 12.87, 74.842);
const onRoad = node(1, 12.8705, 74.8401, { highway: 'bus_stop' }); // 11 m off the road, 213 m from X
const offRoad = node(2, 12.87, 74.8419, { highway: 'bus_stop' }); // 206 m off the road, 11 m from X
const snap = (stops: SnapStop[], elements: SlimElement[], routes = [{ stopIds: ['a', 'kadri', 'b'] }], maxHopM = 5000) =>
  snapStops(stops, routes, elements, key, maxHopM).map((s) => ({ stopId: s.stopId, id: s.el.id, reason: s.reason }));

describe('segmentDistance', () => {
  test('measures to the nearest point of the segment', () => {
    expect(segmentDistance({ lat: 12.87, lon: 74.841 }, A, B)).toBeCloseTo(108.4, 0);
    expect(segmentDistance({ lat: 12.85, lon: 74.84 }, A, B)).toBeCloseTo(1112, 0);
    expect(segmentDistance({ lat: 12.85, lon: 74.84 }, A, A)).toBeCloseTo(1112, 0);
  });
});

describe('snapStops', () => {
  test('moves an area stop to the unnamed bus stop on the road between its neighbours, not the nearer one off it', () => {
    expect(snap([A, X, B], [onRoad, offRoad])).toEqual([{ stopId: 'kadri', id: 1, reason: 'corridor' }]);
  });

  test('leaves the stop where it is when every candidate is more than 150 m off the road', () => {
    expect(snap([A, X, B], [offRoad])).toEqual([]);
  });

  test('takes the stop nearest the area among those about as close to the road', () => {
    const Y = stop('kadri', 12.87, 74.8406);
    const farAlong = node(3, 12.874, 74.8401, { highway: 'bus_stop' }); // 11 m off the road, 445 m from Y
    const near = node(4, 12.8702, 74.8404, { public_transport: 'platform' }); // 43 m off the road, 31 m from Y
    expect(snap([A, Y, B], [farAlong, near])).toEqual([{ stopId: 'kadri', id: 4, reason: 'corridor' }]);
  });

  test('a feature with the stop’s name wins outright within 600 m, even off the road', () => {
    const named = node(5, 12.873, 74.845, { name: 'Kadri Bus Stop', highway: 'bus_stop' }); // 466 m away
    expect(snap([A, X, B], [onRoad, named])).toEqual([{ stopId: 'kadri', id: 5, reason: 'name' }]);
    const tooFar = node(6, 12.876, 74.842, { name: 'Kadri', amenity: 'bus_station' }); // 667 m away
    expect(snap([A, X, B], [tooFar])).toEqual([]);
  });

  test('never moves an exact stop, and leaves alone the features within 50 m of one', () => {
    const E = stop('ekkur', 12.8707, 74.8401, true); // 22 m from onRoad
    expect(snap([A, X, B, E], [onRoad, node(7, 12.86, 74.8401, { highway: 'bus_stop' })], [{ stopIds: ['a', 'kadri', 'b'] }, { stopIds: ['ekkur', 'b'] }])).toEqual([]);
  });

  test('never takes a feature named after another stop', () => {
    const bejai = stop('bejai', 12.95, 74.84);
    const named = node(8, 12.8705, 74.8401, { name: 'Bejai Bus Stop', highway: 'bus_stop' });
    expect(snap([A, X, B, bejai], [named], [{ stopIds: ['a', 'kadri', 'b'] }, { stopIds: ['b', 'bejai'] }])).toEqual([]);
  });

  test('two stops never share one: the one that moves less keeps it and the other stays put', () => {
    const W = stop('w', 12.871, 74.8385); // 182 m from onRoad; X is 213 m from it
    const spare = node(9, 12.8675, 74.8401, { highway: 'bus_stop' }); // free, but X's second choice
    const routes = [{ stopIds: ['a', 'kadri', 'b'] }, { stopIds: ['a', 'w', 'b'] }];
    expect(snap([A, X, B, W], [onRoad, spare], routes)).toEqual([{ stopId: 'w', id: 1, reason: 'corridor' }]);
  });

  test('refuses a move that takes a stop farther from a route neighbour than the 5 km rule allows', () => {
    const north = node(10, 12.8712, 74.8401, { highway: 'bus_stop' }); // 1245 m from A
    expect(snap([A, X, B], [north], undefined, 1200)).toEqual([]);
    expect(snap([A, X, B], [north], undefined, 5000)).toEqual([{ stopId: 'kadri', id: 10, reason: 'corridor' }]);
  });

  test('ignores railway platforms', () => {
    expect(snap([A, X, B], [node(11, 12.8705, 74.8401, { public_transport: 'platform', train: 'yes' })])).toEqual([]);
  });
});
