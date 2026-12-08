import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canEmail, correctionHref, correctionMailto, isRough, stopLocationHref, stopLocationMailto } from '../src/report';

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
    expect(url.origin + url.pathname).toBe('https://github.com/2002Bishwajeet/kudla-bus/issues/new');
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
    expect(url.origin + url.pathname).toBe('https://github.com/2002Bishwajeet/kudla-bus/issues/new');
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
