import { describe, expect, it } from 'vitest';
import { mapsLink } from '../src/maps-link';

const stop = { lat: 12.8631712, lon: 74.8373456 };

describe('mapsLink', () => {
  it('builds walking directions to the coordinates', () => {
    expect(mapsLink(stop, 'directions')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=12.863171,74.837346&travelmode=walking',
    );
  });

  it('builds a show-this-place link', () => {
    expect(mapsLink(stop, 'place')).toBe('https://www.google.com/maps/search/?api=1&query=12.863171,74.837346');
  });

  it('pads to 6 decimals and keeps the sign', () => {
    expect(mapsLink({ lat: 12.5, lon: -74 }, 'place')).toBe(
      'https://www.google.com/maps/search/?api=1&query=12.500000,-74.000000',
    );
  });

  it('carries no stop name', () => {
    const named = { ...stop, name: { en: 'State Bank' } };
    expect(mapsLink(named, 'directions')).not.toContain('State');
  });

  it('is null for a stop without coordinates', () => {
    expect(mapsLink(undefined, 'directions')).toBeNull();
    expect(mapsLink({ lat: NaN, lon: 74.8 }, 'place')).toBeNull();
    expect(mapsLink({ lat: 12.8, lon: undefined as unknown as number }, 'place')).toBeNull();
  });
});
