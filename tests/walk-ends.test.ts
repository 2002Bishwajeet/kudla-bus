import { describe, expect, it } from 'vitest';
import { mapsLink } from '../src/maps-link';
import { walkEnds } from '../src/walk-ends';
import { stop, toyNetwork } from './fixtures/toy-network';

const approx = { ...stop('q', 0, 0.2), approx: true as const };
const mall = { name: 'City Centre Mall', lat: 12.87, lon: 74.84, nearStopIds: [] };
const network = { ...toyNetwork, stops: [...toyNetwork.stops, approx], places: [mall] };
const data = { network, stopById: new Map(network.stops.map((s) => [s.id, s])) };
const here = { name: 'My location', at: { lat: 12.86, lon: 74.83 } };
const a = data.stopById.get('a')!;

describe('walkEnds', () => {
  it('walks between two stops', () => {
    expect(walkEnds(data, { from: { kind: 'stop', id: 'a' }, to: { kind: 'stop', id: 'q' } }, here)).toEqual({ from: a, to: approx });
  });

  it('leaves the origin to Maps when From is My location', () => {
    const walk = walkEnds(data, { to: { kind: 'stop', id: 'a' } }, here);
    expect(walk).toEqual({ from: undefined, to: a });
    expect(mapsLink(walk.to, 'directions', walk.from)).not.toContain('origin=');
  });

  it('walks to the live fix, named My location, when To is My location', () => {
    const walk = walkEnds(data, { from: { kind: 'stop', id: 'a' } }, here);
    expect(walk.from).toBe(a);
    expect(walk.to).toMatchObject({ id: 'here', name: { en: 'My location' }, lat: 12.86, lon: 74.83 });
    expect(walk.to.approx).toBeUndefined();
  });

  it('walks to a place by its name and coordinates', () => {
    const walk = walkEnds(data, { from: { kind: 'stop', id: 'q' }, to: { kind: 'place', id: '0' } }, here);
    expect(walk.from).toBe(approx);
    expect(walk.to).toMatchObject({ id: 'place:0', name: { en: 'City Centre Mall' }, lat: 12.87, lon: 74.84 });
    expect(mapsLink(walk.to, 'directions', walk.from)).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=Stop+Q+bus+stop+Mangaluru&destination=12.870000,74.840000&travelmode=walking',
    );
  });

  it('starts at a place when From is a place', () => {
    const walk = walkEnds(data, { from: { kind: 'place', id: '0' }, to: { kind: 'stop', id: 'a' } }, here);
    expect(walk.from).toMatchObject({ name: { en: 'City Centre Mall' }, lat: 12.87, lon: 74.84 });
    expect(walk.to).toBe(a);
  });
});
