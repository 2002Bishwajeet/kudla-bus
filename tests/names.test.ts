import { describe, expect, it } from 'vitest';
import { indexNetwork } from '../src/data';
import { labelOf, stopLabel } from '../src/names';
import type { NamedPlace } from '../src/types';
import { toyNetwork } from './fixtures/toy-network';

const data = indexNetwork(toyNetwork);

describe('stopLabel', () => {
  it('names a stop, or falls back to its id', () => {
    expect(stopLabel(data, 'a', 'en')).toBe('Stop A');
    expect(stopLabel(data, 'gone', 'en')).toBe('gone');
  });

  it('falls back to the English name', () => {
    expect(stopLabel(data, 'a', 'kn')).toBe('Stop A');
  });
});

describe('labelOf', () => {
  it('names a stop or a route, undefined when unknown', () => {
    expect(labelOf(data, 'stop', 'b', 'en')).toBe('Stop B');
    expect(labelOf(data, 'route', 'r1', 'en')).toBe('1');
    expect(labelOf(data, 'route', 'nope', 'en')).toBeUndefined();
  });
});

describe('labelOf a place from places.json (#203)', () => {
  const withPlace = indexNetwork(toyNetwork);
  withPlace.placeById.set('w1', { id: 'w1', name: 'Wenlock Hospital', kind: 'hospital', kn: 'ವೆನ್ಲಾಕ್ ಆಸ್ಪತ್ರೆ', lat: 0, lon: 0, nearStopIds: ['a'] } as NamedPlace);

  it('uses the OSM name in the UI language when there is one, else the English name', () => {
    expect(labelOf(withPlace, 'place', 'w1', 'kn')).toBe('ವೆನ್ಲಾಕ್ ಆಸ್ಪತ್ರೆ');
    expect(labelOf(withPlace, 'place', 'w1', 'hi')).toBe('Wenlock Hospital');
    expect(labelOf(withPlace, 'place', 'w1', 'en')).toBe('Wenlock Hospital');
  });
});
