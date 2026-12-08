import { describe, expect, test } from 'vitest';
import { jaroWinkler } from '../../scripts/data/jaro-winkler';

describe('jaroWinkler', () => {
  test('matches the textbook values', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.9611, 4);
    expect(jaroWinkler('dwayne', 'duane')).toBeCloseTo(0.84, 4);
    expect(jaroWinkler('dixon', 'dicksonx')).toBeCloseTo(0.8133, 4);
  });

  test('is 1 for equal strings and 0 when nothing matches or a side is empty', () => {
    expect(jaroWinkler('kadri', 'kadri')).toBe(1);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
    expect(jaroWinkler('', 'kadri')).toBe(0);
    expect(jaroWinkler('', '')).toBe(1);
  });

  test('is symmetric', () => {
    expect(jaroWinkler('kankanady', 'kankanadi')).toBe(jaroWinkler('kankanadi', 'kankanady'));
  });

  test('spelling variants of stop names pass the 0.92 threshold; different places do not', () => {
    expect(jaroWinkler('kankanady', 'kankanadi')).toBeGreaterThanOrEqual(0.92);
    expect(jaroWinkler('urwa store', 'urva store')).toBeGreaterThanOrEqual(0.92);
    expect(jaroWinkler('bajal', 'bajpe')).toBeLessThan(0.92);
    expect(jaroWinkler('kadri', 'kodikal')).toBeLessThan(0.92);
  });
});
