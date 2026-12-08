import { describe, expect, test } from 'vitest';
import { rideMin, scoreTrip } from '../src/routing/score';

describe('rideMin', () => {
  test('stops close together: stops × 2.5, plus half the headway', () => {
    expect(rideMin(3, 900, 10)).toBe(12.5);
  });

  test('stops far apart: the ridden distance at 18 km/h', () => {
    expect(rideMin(2, 6000, 10)).toBe(20 + 5);
  });

  test('waits 20 min when the headway is irregular or unknown', () => {
    expect(rideMin(1, 0)).toBe(2.5 + 20);
  });
});

describe('scoreTrip', () => {
  test('walk ÷ 75, each ride, + 10 per change', () => {
    expect(scoreTrip(0, [{ stops: 3, metres: 900, headwayMin: 10 }])).toBe(12.5);
    expect(scoreTrip(150, [{ stops: 4, metres: 1500, headwayMin: 10 }, { stops: 2, metres: 4500 }])).toBe(2 + 10 + (10 + 5) + (15 + 20));
  });
});
