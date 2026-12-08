import { beforeEach, describe, expect, it, vi } from 'vitest';
import { plan, type TripOption } from '../src/routing/plan';
import { alertDue, endTrip, loadTrip, progress, saveTrip } from '../src/trip';
import { toyNetwork } from './fixtures/toy-network';

const stops = new Map(toyNetwork.stops.map((s) => [s.id, s]));
const at = (id: string, dLat = 0, dLon = 0) => ({ lat: stops.get(id)!.lat + dLat, lon: stops.get(id)!.lon + dLon });
// 0.0018° ≈ 195 m of longitude and ≈ 200 m of latitude at this latitude.
const NEAR = 0.0018;

const direct: TripOption = {
  legs: [{ kind: 'ride', routeId: 'r1', boardStopId: 'a', alightStopId: 'd', stopIds: ['a', 'b', 'c', 'd'], stops: 3 }],
  changes: 0,
  walkMetres: 0,
  scoreMin: 20,
};
const [oneChange] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });

describe('progress on a direct trip a → b → c → d', () => {
  it('is not near the exit at b: the stop before the exit is c, over a km on', () => {
    const p = progress(direct, at('b'), stops);
    expect(p).toEqual({ leg: 0, passed: 1, reached: false });
    expect(alertDue({ option: direct, alerted: [] }, p)).toBe(false);
  });

  it('reaches the threshold within 300 m of c, before passing it', () => {
    const p = progress(direct, at('c', 0, -NEAR), stops);
    expect(p).toEqual({ leg: 0, passed: 1, reached: true });
    expect(alertDue({ option: direct, alerted: [] }, p)).toBe(true);
  });

  it('still alerts once past c when no fix came near it', () => {
    expect(progress(direct, at('d', 0, -NEAR), stops)).toEqual({ leg: 0, passed: 2, reached: true });
  });

  it('fires once per leg', () => {
    const p = progress(direct, at('c'), stops);
    expect(p.reached).toBe(true);
    expect(alertDue({ option: direct, alerted: [0] }, p)).toBe(false);
  });
});

describe('progress on a one-change trip a → b → c, change, c → e → f', () => {
  it('plans the expected two rides', () => {
    const rides = oneChange.legs.flatMap((l) => (l.kind === 'ride' ? [l.stopIds] : []));
    expect(rides).toEqual([
      ['a', 'b', 'c'],
      ['c', 'e', 'f'],
    ]);
  });

  it('alerts before the change stop on the first ride', () => {
    expect(progress(oneChange, at('a', 0, NEAR), stops)).toEqual({ leg: 0, passed: 0, reached: false });
    const p = progress(oneChange, at('b', 0, -NEAR), stops);
    expect(p).toEqual({ leg: 0, passed: 0, reached: true });
    expect(alertDue({ option: oneChange, alerted: [] }, p)).toBe(true);
  });

  it('stays on the first ride at the change stop', () => {
    const p = progress(oneChange, at('c'), stops);
    expect(p).toEqual({ leg: 0, passed: 2, reached: true });
    expect(alertDue({ option: oneChange, alerted: [0] }, p)).toBe(false);
  });

  it('alerts again before the final exit on the second ride', () => {
    const far = progress(oneChange, at('e', -0.0045), stops);
    expect(far).toEqual({ leg: 1, passed: 0, reached: false });
    expect(alertDue({ option: oneChange, alerted: [0] }, far)).toBe(false);

    const near = progress(oneChange, at('e', -NEAR), stops);
    expect(near).toEqual({ leg: 1, passed: 0, reached: true });
    expect(alertDue({ option: oneChange, alerted: [0] }, near)).toBe(true);
    expect(alertDue({ option: oneChange, alerted: [0, 1] }, near)).toBe(false);
  });
});

describe('the saved trip', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  beforeEach(() => vi.stubGlobal('localStorage', mem()));

  it('is saved as mb:v1:trip and cleared on end', () => {
    saveTrip({ option: direct, alerted: [0] });
    expect(JSON.parse(localStorage.getItem('mb:v1:trip')!)).toEqual({ option: direct, alerted: [0] });
    expect(loadTrip()).toEqual({ option: direct, alerted: [0] });
    endTrip();
    expect(localStorage.getItem('mb:v1:trip')).toBe('null');
    expect(loadTrip()).toBeUndefined();
  });

  it('works for this page when storage is blocked', () => {
    const boom = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: boom, setItem: boom });
    saveTrip({ option: direct, alerted: [] });
    expect(loadTrip()).toEqual({ option: direct, alerted: [] });
    endTrip();
    expect(loadTrip()).toBeUndefined();
  });
});
