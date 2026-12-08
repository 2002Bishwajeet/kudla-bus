import { describe, expect, it } from 'vitest';
import { isRough, reportIssueHref, reportMailto, stopLocationHref, stopLocationMailto } from '../src/report';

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

describe('data problem report', () => {
  it('still drafts the route problem issue and email', () => {
    const c = { route: '9', stop: 'Balebail', version: '2026-12-08' };
    const q = new URL(reportIssueHref(c)).searchParams;
    expect(q.get('labels')).toBe('data');
    expect(q.get('title')).toBe('Data problem: route 9, stop Balebail');
    expect(reportMailto(c)).toContain(`subject=${encodeURIComponent('Data problem: route 9, stop Balebail')}`);
  });
});
