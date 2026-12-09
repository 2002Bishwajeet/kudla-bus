import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { version } from '../package.json';
import {
  canEmail,
  correctionHref,
  correctionMailto,
  isRough,
  problem,
  stopLocationHref,
  stopLocationMailto,
  stopMark,
  towards,
} from '../src/report';
import type { Route } from '../src/types';

const here = { stop: 'Balebail', route: '9', lat: 12.8912345, lon: 74.8567891, accuracy: 12.4, version: '2026-12-08' };
const body = [
  'Stop: Balebail',
  'Route: 9',
  'Coordinates: 12.89123, 74.85679',
  'Accuracy: 12 m',
  'Data version: 2026-12-08',
  'I was standing at this stop when I sent this.',
].join('\n');

describe('stopLocationHref', () => {
  it('opens the stop-location issue form, prefilled with the name, route, coordinates and accuracy', () => {
    const url = new URL(stopLocationHref(here));
    expect(url.origin + url.pathname).toBe('https://github.com/2002Bishwajeet/mangalore-bus/issues/new');
    const q = Object.fromEntries(url.searchParams);
    expect(q).toEqual({
      template: 'stop-location.yml',
      title: 'Stop location: Balebail',
      stop: 'Balebail',
      route: '9',
      coordinates: '12.89123, 74.85679',
      details: body,
    });
  });

  it('names the direction the rider picked', () => {
    const q = new URL(stopLocationHref({ ...here, toward: 'Pumpwell' })).searchParams;
    expect(q.get('details')).toBe(body.replace('Route: 9\n', 'Route: 9\nToward: Pumpwell\n'));
  });

  it('leaves the route out when the stop was found away from a route, on a map', () => {
    const { route: _, ...noRoute } = here;
    const q = Object.fromEntries(new URL(stopLocationHref(noRoute)).searchParams);
    expect(q).not.toHaveProperty('route');
    expect(q.details).toBe(body.replace('Route: 9\n', ''));
  });
});

describe('stopLocationMailto', () => {
  it('carries the same title and text for riders without GitHub', () => {
    const url = stopLocationMailto(here);
    expect(url.startsWith('mailto:?')).toBe(true);
    const q = new URLSearchParams(url.slice('mailto:?'.length));
    expect(q.get('subject')).toBe('Stop location: Balebail');
    expect(q.get('body')).toBe(body);
  });
});

describe('isRough', () => {
  it('flags a fix worse than 50 m', () => {
    expect(isRough(50)).toBe(false);
    expect(isRough(51)).toBe(true);
  });
});

const trip = {
  shown: [
    { route: '41', stops: ['Kinya', 'Talapady', 'Pumpwell'] },
    { route: '15', stops: ['Pumpwell', 'Valencia'] },
  ],
  trip: { from: 'Kinya', to: 'Valencia' },
  version: '2026-12-08',
};
const shown = ['41: Kinya → Pumpwell', 'Stops: Kinya, Talapady, Pumpwell', '', '15: Pumpwell → Valencia', 'Stops: Pumpwell, Valencia'].join('\n');

describe('correctionHref', () => {
  it('opens the route-correction form, prefilled with what the app showed, the trip searched and the data version', () => {
    const url = new URL(correctionHref(trip));
    expect(url.origin + url.pathname).toBe('https://github.com/2002Bishwajeet/mangalore-bus/issues/new');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      template: 'route-correction.yml',
      title: 'Wrong bus: 41 + 15 from Kinya to Valencia',
      shown,
      trip: 'Kinya → Valencia',
      version: '2026-12-08',
    });
  });

  it('leaves out the trip on a route page', () => {
    const q = new URL(correctionHref({ shown: [{ route: '37A', stops: ['State Bank', 'Surathkal', 'Kaikamba'] }], version: 'v' })).searchParams;
    expect(q.get('title')).toBe('Wrong bus: 37A');
    expect(q.get('shown')).toBe('37A: State Bank → Kaikamba\nStops: State Bank, Surathkal, Kaikamba');
    expect(q.has('trip')).toBe(false);
  });

  it('opens a blank correction from the data notice', () => {
    const q = new URL(correctionHref({ shown: [], version: 'v' })).searchParams;
    expect(Object.fromEntries(q)).toEqual({ template: 'route-correction.yml', title: 'Route correction', version: 'v' });
  });

  it('prefills only fields the form has', () => {
    const form = readFileSync(new URL('../.github/ISSUE_TEMPLATE/route-correction.yml', import.meta.url), 'utf8');
    const ids = Array.from(form.matchAll(/^\s+id: ([\w-]+)$/gm), (m) => m[1]);
    for (const k of new URL(correctionHref(trip)).searchParams.keys()) if (k !== 'template' && k !== 'title') expect(ids).toContain(k);
    expect(ids).toEqual(expect.arrayContaining(['bus', 'stops', 'how', 'photo']));
  });
});

describe('correctionMailto', () => {
  it('carries the same title, what the app showed and the empty questions for riders without GitHub', () => {
    const q = new URLSearchParams(correctionMailto(trip).slice('mailto:?'.length));
    expect(q.get('subject')).toBe('Wrong bus: 41 + 15 from Kinya to Valencia');
    const body = q.get('body')!;
    expect(body).toContain(`What the app showed:\n${shown}`);
    expect(body).toContain('My trip: Kinya → Valencia');
    expect(body).toContain('Data version: 2026-12-08');
    expect(body).toContain('Which bus actually goes there?');
    expect(body).toContain('Its stops, in order, as far as you know:');
    expect(body).toContain('How do you know? (I ride it / I board it at the stand / the bus signboard)');
  });
});

describe('canEmail', () => {
  it('offers email only when the draft has a recipient', () => {
    expect(canEmail).toBe(!stopLocationMailto(here).startsWith('mailto:?'));
  });
});

const fix = { lat: 12.8912345, lon: 74.8567891, accuracy: 12.4 };

describe('stopMark', () => {
  it('is the documented stop-mark body: location, stop, bus and the stop it heads for', () => {
    expect(stopMark({ stopId: 'balebail', stop: 'Balebail', route: '9', toward: 'kankanady', ...fix }, 'c-1')).toEqual({
      kind: 'stop-mark',
      appVersion: version,
      clientId: 'c-1',
      lat: 12.89123,
      lon: 74.85679,
      accuracy: 12,
      stopId: 'balebail',
      route: '9',
      toward: 'kankanady',
    });
  });

  it('names a stop the data does not locate in the text, since it has no id', () => {
    const report = JSON.parse(JSON.stringify(stopMark({ stop: 'Kodical Cross', ...fix }, 'c-1')));
    expect(report).toEqual({ kind: 'stop-mark', appVersion: version, clientId: 'c-1', lat: 12.89123, lon: 74.85679, accuracy: 12, text: 'Kodical Cross' });
  });

  it('caps a fix with no accuracy at the 10 km the worker takes', () => {
    expect(stopMark({ stopId: 'balebail', stop: 'Balebail', ...fix, accuracy: Infinity }, 'c-1').accuracy).toBe(10_000);
  });
});

describe('problem', () => {
  it('is the documented problem body: what the app showed, then the rider\'s words, without a location', () => {
    const report = problem(trip, 'The 15 does not go to Valencia any more.', 'c-1');
    expect(report).toEqual({
      kind: 'problem',
      appVersion: version,
      clientId: 'c-1',
      text: 'Wrong bus: 41 + 15 from Kinya to Valencia\nData version: 2026-12-08\n\nThe 15 does not go to Valencia any more.',
    });
  });

  it('keeps the text within the 1000 characters the worker takes', () => {
    expect(problem(trip, 'x'.repeat(2000), 'c-1').text).toHaveLength(1000);
  });
});

describe('towards', () => {
  const route = (stopIds: string[], oneWay = false) => ({ id: 'r', number: '1', stopIds, oneWay }) as Route;

  it('offers the next stop and, on a two-way route, the one before', () => {
    expect(towards(route(['a', 'b', 'c']), 'b')).toEqual(['c', 'a']);
    expect(towards(route(['a', 'b', 'c'], true), 'b')).toEqual(['c']);
  });

  it('offers only the way on from a route end, and nothing for a stop the route misses', () => {
    expect(towards(route(['a', 'b', 'c']), 'a')).toEqual(['b']);
    expect(towards(route(['a', 'b', 'c']), 'c')).toEqual(['b']);
    expect(towards(route(['a', 'b', 'c'], true), 'c')).toEqual([]);
    expect(towards(route(['a', 'b']), 'z')).toEqual([]);
  });
});
