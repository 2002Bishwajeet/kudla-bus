import { describe, expect, it } from 'vitest';
import { indexNetwork } from '../src/data';
import { mapsLink } from '../src/maps-link';
import { walkEnds } from '../src/walk-ends';
import { stop, toyNetwork } from './fixtures/toy-network';

const approx = { ...stop('q', 0, 0.2), approx: true as const };
const mall = { id: 'city-centre-mall', name: 'City Centre Mall', lat: 12.87, lon: 74.84, nearStopIds: [] };
const network = { ...toyNetwork, stops: [...toyNetwork.stops, approx], places: [mall] };
const data = indexNetwork(network);
const a = data.stopById.get('a')!;

describe('walkEnds', () => {
  it('walks between two stops', () => {
    expect(walkEnds(data, { from: { kind: 'stop', id: 'a' }, to: { kind: 'stop', id: 'q' } })).toEqual({ from: a, to: approx });
  });

  it('leaves the origin to Maps when From is My location', () => {
    const walk = walkEnds(data, { to: { kind: 'stop', id: 'a' } });
    expect(walk).toEqual({ from: undefined, to: a });
    expect(mapsLink(walk.to, 'directions', walk.from)).not.toContain('origin=');
  });

  it('walks to a place by its name and coordinates', () => {
    const walk = walkEnds(data, { from: { kind: 'stop', id: 'q' }, to: { kind: 'place', id: 'city-centre-mall' } });
    expect(walk.from).toBe(approx);
    expect(walk.to).toMatchObject({ id: 'place:city-centre-mall', name: { en: 'City Centre Mall' }, lat: 12.87, lon: 74.84 });
    expect(mapsLink(walk.to, 'directions', walk.from)).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=Stop+Q+bus+stop+Mangaluru&destination=12.870000,74.840000&travelmode=walking',
    );
  });

  it('starts at a place when From is a place', () => {
    const walk = walkEnds(data, { from: { kind: 'place', id: 'city-centre-mall' }, to: { kind: 'stop', id: 'a' } });
    expect(walk.from).toMatchObject({ name: { en: 'City Centre Mall' }, lat: 12.87, lon: 74.84 });
    expect(walk.to).toBe(a);
  });
});
