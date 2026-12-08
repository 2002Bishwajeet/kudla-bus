import { beforeEach, describe, expect, it, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import { haversine, type LatLon } from '../src/routing/geo';
import { plan, type TripOption } from '../src/routing/plan';
import {
  advance,
  ALERT_METRES,
  alertDue,
  endTrip,
  fromRoute,
  loadTrip,
  OFF_ROUTE_METRES,
  passedStops,
  resumeTrip,
  saveTrip,
  startTrip,
  usable,
  type ActiveTrip,
} from '../src/trip';
import { toyNetwork } from './fixtures/toy-network';

const stops = new Map<string, LatLon>(toyNetwork.stops.map((s) => [s.id, s]));
const at = (id: string, dLat = 0, dLon = 0) => ({ lat: stops.get(id)!.lat + dLat, lon: stops.get(id)!.lon + dLon });
stops.set('p', at('a', 0, 0.0025)).set('q', at('a', 0, 0.0009));
const NEAR = 0.0018;
const KM = 0.009;

const direct: TripOption = {
  legs: [{ kind: 'ride', routeId: 'r1', boardStopId: 'a', alightStopId: 'd', stopIds: ['a', 'b', 'c', 'd'], stops: 3 }],
  changes: 0,
  walkMetres: 0,
  scoreMin: 20,
};
const oneStop: TripOption = {
  legs: [{ kind: 'ride', routeId: 'r1', boardStopId: 'a', alightStopId: 'b', stopIds: ['a', 'b'], stops: 1 }],
  changes: 0,
  walkMetres: 0,
  scoreMin: 8,
};
const [oneChange] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });

const begin = (option: TripOption): ActiveTrip => ({ option, leg: 0, phase: 'toBoard', boarded: -1, passed: -1 });

type Fix = LatLon & { accuracy?: number };

function track(option: TripOption, fixes: Fix[]) {
  let trip = begin(option);
  let alerts = 0;
  return fixes.map((fix) => {
    const next = advance(trip, fix, stops);
    if (alertDue(trip, next)) alerts++;
    trip = next;
    return { leg: trip.leg, phase: trip.phase, passed: trip.passed, alerts };
  });
}
const final = (option: TripOption, fixes: Fix[]) => track(option, fixes).at(-1);

describe('before boarding (direct a → b → c → d)', () => {
  it('a rider far from the route, nearest to the get-off stop, has passed nothing and gets no alert', () => {
    const home = at('d', KM);
    expect(final(direct, [home, home, home])).toEqual({ leg: 0, phase: 'toBoard', passed: -1, alerts: 0 });
    expect(fromRoute(begin(direct), home, stops)).toBeGreaterThan(OFF_ROUTE_METRES);
  });

  it('standing at the get-off stop is not boarding', () => {
    expect(final(direct, [at('d'), at('d')])).toEqual({ leg: 0, phase: 'toBoard', passed: -1, alerts: 0 });
  });

  it('boards within 150 m of the boarding stop', () => {
    expect(final(direct, [at('a', 0, -0.001)])).toEqual({ leg: 0, phase: 'onBoard', passed: 0, alerts: 0 });
  });

  it('boards at another stop of the ride', () => {
    expect(final(direct, [at('b')])).toEqual({ leg: 0, phase: 'onBoard', passed: 1, alerts: 0 });
  });

  it('measures the distance to the route line, not to a stop', () => {
    expect(fromRoute(begin(direct), at('b', 0, 0.005), stops)).toBeLessThan(1);
  });
});

describe('on board (direct a → b → c → d)', () => {
  it('passes stops one by one', () => {
    const fixes = [at('a'), at('a', 0, 0.004), at('b'), at('b', 0, 0.004)];
    expect(track(direct, fixes).map((s) => s.passed)).toEqual([0, 0, 1, 1]);
  });

  it('counts a stop passed once nearer the next stop, when no fix came within 150 m of it', () => {
    expect(final(direct, [at('a'), at('a', 0, 0.006)])).toMatchObject({ phase: 'onBoard', passed: 0 });
    expect(final(direct, [at('a'), at('b', 0, 0.004)])).toMatchObject({ phase: 'onBoard', passed: 0 });
    expect(final(direct, [at('a'), at('b', 0, 0.006)])).toMatchObject({ phase: 'onBoard', passed: 1 });
  });

  it('never moves backwards on GPS jitter', () => {
    expect(final(direct, [at('a'), at('b'), at('a'), at('a', 0, 0.004)])).toMatchObject({ phase: 'onBoard', passed: 1 });
  });

  it('keeps progress off the route and does not alert', () => {
    const boarded = advance(advance(begin(direct), at('a'), stops), at('b'), stops);
    const off = at('c', KM);
    expect(fromRoute(boarded, off, stops)).toBeGreaterThan(OFF_ROUTE_METRES);
    expect(advance(boarded, off, stops)).toEqual(boarded);
  });

  it('ignores fixes less accurate than 200 m', () => {
    expect([{}, { accuracy: 200 }, { accuracy: 201 }].map(usable)).toEqual([true, true, false]);
    const waiting = begin(direct);
    expect(advance(waiting, { ...at('a'), accuracy: 250 }, stops)).toBe(waiting);
    expect(final(direct, [at('a'), { ...at('b'), accuracy: 500 }])).toMatchObject({ passed: 0 });
    expect(final(direct, [at('a'), { ...at('b'), accuracy: 200 }])).toMatchObject({ passed: 1 });
  });

  it('alerts once, within 300 m of the stop before the exit, then arrives', () => {
    const fixes = [at('d', KM), at('a'), at('a'), at('b'), at('c', 0, -NEAR), at('c'), at('c', 0, -NEAR), at('d'), at('d', KM)];
    expect(track(direct, fixes)).toEqual([
      { leg: 0, phase: 'toBoard', passed: -1, alerts: 0 },
      { leg: 0, phase: 'onBoard', passed: 0, alerts: 0 },
      { leg: 0, phase: 'onBoard', passed: 0, alerts: 0 },
      { leg: 0, phase: 'onBoard', passed: 1, alerts: 0 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
      { leg: 0, phase: 'nearGetOff', passed: 2, alerts: 1 },
      { leg: 0, phase: 'nearGetOff', passed: 2, alerts: 1 },
      { leg: 0, phase: 'arrived', passed: 3, alerts: 1 },
      { leg: 0, phase: 'arrived', passed: 3, alerts: 1 },
    ]);
  });

  it('never alerts while waiting at a boarding stop next to the exit', () => {
    expect(final(direct, [at('c'), at('c'), at('c')])).toEqual({ leg: 0, phase: 'onBoard', passed: 2, alerts: 0 });
  });

  it('on a one-stop ride, does not alert while waiting at the boarding stop', () => {
    expect(final(oneStop, [at('a'), at('a'), at('a')])).toEqual({ leg: 0, phase: 'onBoard', passed: 0, alerts: 0 });
    expect(final(oneStop, [at('a'), at('b', 0, -NEAR)])).toEqual({ leg: 0, phase: 'nearGetOff', passed: 0, alerts: 1 });
  });
});

describe('a ride whose second stop is under 300 m from the boarding stop', () => {
  const via = (stop: string): TripOption => ({
    legs: [{ kind: 'ride', routeId: 'r1', boardStopId: 'a', alightStopId: 'c', stopIds: ['a', stop, 'c'], stops: 2 }],
    changes: 0,
    walkMetres: 0,
    scoreMin: 16,
  });

  it.each([
    ['p', 270],
    ['q', 100],
  ])('does not alert while waiting at the boarding stop (a → %s, %i m)', (stop, metres) => {
    expect(haversine(at('a'), at(stop))).toBeCloseTo(metres, -1);
    expect(final(via(stop), [at('a'), at('a'), at('a')])).toEqual({ leg: 0, phase: 'onBoard', passed: 0, alerts: 0 });
  });

  it.each([
    [54, 'q', 30, 0.0005],
    [160, 'p', 20, 0.00148],
    [160, 'p', 200, 0.00148],
  ])('does not alert on a fix %i m from the boarding stop towards %s with %i m accuracy', (metres, stop, accuracy, dLon) => {
    const jitter = { ...at('a', 0, dLon), accuracy };
    expect(haversine(at('a'), jitter)).toBeCloseTo(metres, -1);
    expect(haversine(at(stop), jitter)).toBeLessThan(150);
    expect(final(via(stop), [at('a'), at('a'), jitter, at('a'), jitter])).toEqual({ leg: 0, phase: 'onBoard', passed: 0, alerts: 0 });
  });

  it('alerts once after leaving the boarding stop', () => {
    const left = at('a', 0, 0.0016);
    expect(haversine(at('a'), left)).toBeGreaterThan(150);
    expect(haversine(at('p'), left)).toBeLessThan(ALERT_METRES);
    expect(track(via('p'), [at('a'), at('a'), left, at('p')]).map((s) => s.alerts)).toEqual([0, 0, 1, 1]);
  });
});

describe('a one-change trip a → b → c, change, c → e → f', () => {
  it('plans the expected two rides', () => {
    const rides = oneChange.legs.flatMap((l) => (l.kind === 'ride' ? [l.stopIds] : []));
    expect(rides).toEqual([
      ['a', 'b', 'c'],
      ['c', 'e', 'f'],
    ]);
  });

  it('treats the change stop as the exit of ride 1 and the boarding stop of ride 2, alerting once per ride', () => {
    expect(track(oneChange, [at('a'), at('b'), at('c'), at('c'), at('e'), at('f')])).toEqual([
      { leg: 0, phase: 'onBoard', passed: 0, alerts: 0 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
      { leg: 1, phase: 'toBoard', passed: -1, alerts: 1 },
      { leg: 1, phase: 'onBoard', passed: 0, alerts: 1 },
      { leg: 1, phase: 'nearGetOff', passed: 1, alerts: 2 },
      { leg: 1, phase: 'arrived', passed: 2, alerts: 2 },
    ]);
  });

  it('does not board the first ride at a stop of the second', () => {
    expect(final(oneChange, [at('e')])).toEqual({ leg: 0, phase: 'toBoard', passed: -1, alerts: 0 });
  });

  it('tracks ride 2 after a quick change with no fix at the change stop, alerting once for the final exit', () => {
    const onRide2 = at('e', -NEAR);
    expect(haversine(onRide2, at('c'))).toBeGreaterThan(150);
    expect(track(oneChange, [at('a'), at('b'), onRide2, at('f', -0.004), at('f'), at('f')])).toEqual([
      { leg: 0, phase: 'onBoard', passed: 0, alerts: 0 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
      { leg: 1, phase: 'nearGetOff', passed: 0, alerts: 2 },
      { leg: 1, phase: 'nearGetOff', passed: 1, alerts: 2 },
      { leg: 1, phase: 'arrived', passed: 2, alerts: 2 },
      { leg: 1, phase: 'arrived', passed: 2, alerts: 2 },
    ]);
  });

  it('tracks ride 2 when the only fix at the change stop ended ride 1', () => {
    expect(track(oneChange, [at('a'), at('b'), at('c'), at('f', -NEAR), at('f')])).toEqual([
      { leg: 0, phase: 'onBoard', passed: 0, alerts: 0 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
      { leg: 1, phase: 'toBoard', passed: -1, alerts: 1 },
      { leg: 1, phase: 'nearGetOff', passed: 1, alerts: 2 },
      { leg: 1, phase: 'arrived', passed: 2, alerts: 2 },
    ]);
  });

  it.each([
    ['away from the change stop along ride 1', [at('c', 0, 0.0018), at('c', 0, 0.003)]],
    ['beside the first stretch of ride 2', [at('c', 0.003, 0.0023), at('e', -0.004, 0.0023)]],
  ])('does not board ride 2 while walking %s', (_, walk) => {
    expect(final(oneChange, [at('a'), at('b'), ...walk])).toMatchObject({ leg: 0, phase: 'nearGetOff', alerts: 1 });
    expect(final(oneChange, [at('a'), at('b'), at('c'), ...walk])).toMatchObject({ leg: 1, phase: 'toBoard', alerts: 1 });
  });
});

describe('a change on a shared trunk road: a → b → c, change, c → u → d → h', () => {
  stops.set('u', at('c', 0, 0.0005));
  const trunk: TripOption = {
    legs: [
      { kind: 'ride', routeId: 'r1', boardStopId: 'a', alightStopId: 'c', stopIds: ['a', 'b', 'c'], stops: 2 },
      { kind: 'ride', routeId: 'r9', boardStopId: 'c', alightStopId: 'h', stopIds: ['c', 'u', 'd', 'h'], stops: 3 },
    ],
    changes: 1,
    walkMetres: 0,
    scoreMin: 40,
  };
  const approaching = at('c', 0, -NEAR);
  const past = at('c', 0, NEAR);

  it('stays on ride 1 while still approaching the change stop beside ride 2, and alerts for it', () => {
    expect(haversine(approaching, at('c'))).toBeGreaterThan(150);
    expect(haversine(approaching, at('u'))).toBeLessThan(300);
    expect(track(trunk, [at('a'), approaching, approaching])).toEqual([
      { leg: 0, phase: 'onBoard', passed: 0, alerts: 0 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
    ]);
    expect(final(trunk, [at('a'), at('b'), approaching, at('c')])).toEqual({ leg: 1, phase: 'toBoard', passed: -1, alerts: 1 });
  });

  it('moves to ride 2 once past the change stop on its corridor', () => {
    expect(track(trunk, [at('a'), at('b'), approaching, past])).toEqual([
      { leg: 0, phase: 'onBoard', passed: 0, alerts: 0 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
      { leg: 1, phase: 'onBoard', passed: 1, alerts: 1 },
    ]);
  });
});

describe('a trip started on the bus (direct a → b → c → d)', () => {
  it('tracks from the first fix on the route past the boarding stop', () => {
    expect(track(direct, [at('b', 0, 0.006), at('c', 0, -NEAR), at('d')])).toEqual([
      { leg: 0, phase: 'onBoard', passed: 1, alerts: 0 },
      { leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 },
      { leg: 0, phase: 'arrived', passed: 3, alerts: 1 },
    ]);
  });

  it('alerts at once when the first fix is already near the stop before the exit', () => {
    expect(final(direct, [at('c', 0, -NEAR)])).toEqual({ leg: 0, phase: 'nearGetOff', passed: 1, alerts: 1 });
  });

  it('does not count a fix on the first stretch, before the next stop', () => {
    expect(final(direct, [at('a', 0, 0.004)])).toEqual({ leg: 0, phase: 'toBoard', passed: -1, alerts: 0 });
  });
});

describe('stops passed over the whole trip, folded into one row of the stop list (#137)', () => {
  it('counts none before boarding the first bus', () => {
    expect(passedStops(begin(direct))).toBe(0);
  });

  it('counts the boarding stop and every stop behind the bus', () => {
    expect(passedStops({ ...begin(direct), phase: 'onBoard', boarded: 0, passed: 0 })).toBe(1);
    expect(passedStops({ ...begin(direct), phase: 'onBoard', boarded: 0, passed: 2 })).toBe(3);
  });

  it("counts every stop of the earlier rides, then this ride's", () => {
    const first = oneChange.legs.flatMap((l) => (l.kind === 'ride' ? [l.stopIds.length] : []))[0];
    expect(passedStops({ ...begin(oneChange), leg: 1 })).toBe(first);
    expect(passedStops({ ...begin(oneChange), leg: 1, phase: 'onBoard', boarded: 0, passed: 1 })).toBe(first + 2);
  });
});

describe('the saved trip', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  beforeEach(() => {
    vi.stubGlobal('localStorage', mem());
    endTrip();
  });

  it('starts before boarding', async () => {
    await startTrip(direct);
    expect(loadTrip()).toEqual(begin(direct));
  });

  it('is saved as mb:v1:trip with its phase and furthest stop, and cleared on end', () => {
    const trip: ActiveTrip = { option: direct, leg: 0, phase: 'onBoard', boarded: 0, passed: 2 };
    saveTrip(trip);
    expect(JSON.parse(localStorage.getItem('mb:v1:trip')!)).toEqual(trip);
    expect(loadTrip()).toEqual(trip);
    endTrip();
    expect(localStorage.getItem('mb:v1:trip')).toBe('null');
    expect(loadTrip()).toBeUndefined();
  });

  it('undoes an ended trip, but not over a trip started since', () => {
    expect(resumeTrip()).toBe(false);
    const ended: ActiveTrip = { option: direct, leg: 0, phase: 'onBoard', boarded: 0, passed: 1 };
    saveTrip(ended);
    endTrip();
    expect(resumeTrip()).toBe(true);
    expect(loadTrip()).toEqual(ended);
    endTrip();
    saveTrip(begin(oneChange));
    expect(resumeTrip()).toBe(false);
    expect(loadTrip()).toEqual(begin(oneChange));
  });

  it('undoes the trip ended last, not one ended before it', () => {
    saveTrip(begin(direct));
    endTrip();
    const last: ActiveTrip = { option: oneChange, leg: 0, phase: 'onBoard', boarded: 0, passed: 1 };
    saveTrip(last);
    endTrip();
    expect(resumeTrip()).toBe(true);
    expect(loadTrip()).toEqual(last);
  });

  it('drops a trip saved before progress phases or the boarding stop', () => {
    localStorage.setItem('mb:v1:trip', JSON.stringify({ option: direct, alerted: [0] }));
    expect(loadTrip()).toBeUndefined();
    localStorage.setItem('mb:v1:trip', JSON.stringify({ option: direct, leg: 0, phase: 'onBoard', passed: 0 }));
    expect(loadTrip()).toBeUndefined();
  });

  it('works for this page when storage is blocked', () => {
    const boom = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: boom, setItem: boom });
    saveTrip(begin(direct));
    expect(loadTrip()).toEqual(begin(direct));
    endTrip();
    expect(loadTrip()).toBeUndefined();
  });

  describe('against a newer network', () => {
    const without = ({ stop, route }: { stop?: string; route?: string }) =>
      indexNetwork({ ...toyNetwork, stops: toyNetwork.stops.filter((s) => s.id !== stop), routes: toyNetwork.routes.filter((r) => r.id !== route) });

    it('keeps a trip whose routes and stops are all still there', () => {
      saveTrip(begin(oneChange));
      expect(loadTrip(without({}))).toEqual(begin(oneChange));
    });

    it('keeps a trip whose route and stop ids moved, and follows it under the new ids', () => {
      const renamed = indexNetwork({
        ...toyNetwork,
        stops: toyNetwork.stops.map((s) => (s.id === 'a' ? { ...s, id: 'a-new' } : s)),
        routes: toyNetwork.routes.map((r) => (r.id === 'r1' ? { ...r, id: 'r1-new', from: 'a-new', stopIds: ['a-new', 'b', 'c', 'd'] } : r)),
        moved: { stop: { a: 'a-new' }, place: {}, route: { r1: 'r1-new' } },
      });
      saveTrip(begin(direct));
      const trip = loadTrip(renamed)!;
      expect(trip).toEqual(begin(direct));
      expect(advance(trip, at('a'), renamed.stopById)).toMatchObject({ phase: 'onBoard', boarded: 0 });
      expect(renamed.routeById.get('r1')!.number).toBe('1');
    });

    it.each([
      ['route', { route: 'r1' }],
      ['stop on the ride', { stop: 'c' }],
    ])('ends a trip whose %s is gone', (_, gone) => {
      saveTrip(begin(direct));
      expect(loadTrip(without(gone))).toBeUndefined();
      expect(localStorage.getItem('mb:v1:trip')).toBe('null');
      expect(loadTrip()).toBeUndefined();
    });
  });
});
