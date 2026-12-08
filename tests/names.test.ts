import { describe, expect, it } from 'vitest';
import { indexNetwork } from '../src/data';
import { labelOf, stopLabel } from '../src/names';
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
