import { beforeEach, describe, expect, it, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import { spotId } from '../src/geocode';
import { setLang } from '../src/i18n/t';
import { labelOf, pinName, stopLabel } from '../src/names';
import { pinned } from '../src/storage';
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

describe('pinName (#204)', () => {
  beforeEach(() => {
    setLang('en');
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
  });

  it("is a stop's or a named spot's label", () => {
    expect(pinName(data, { kind: 'stop', id: 'a' }, 'en')).toBe('Stop A');
    expect(pinName(data, { kind: 'place', id: spotId({ lat: 12.9, lon: 74.86 }, 'Kadri Temple') }, 'en')).toBe('Kadri Temple');
  });

  it("carries an unnamed spot's point, so two pinned spots are both kept", () => {
    const pin = (at: { lat: number; lon: number }) => {
      const r = { kind: 'place' as const, id: spotId(at) };
      return pinned.toggle({ name: pinName(data, r, 'en'), ...r, ...at });
    };
    expect(pin({ lat: 12.8707, lon: 74.8475 })).toBe(true);
    expect(pin({ lat: 12.9, lon: 74.86 })).toBe(true);
    expect(pinned.get().map((p) => p.name)).toEqual(['Pinned location (12.87070, 74.84750)', 'Pinned location (12.90000, 74.86000)']);
  });
});
