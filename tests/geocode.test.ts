import { afterEach, describe, expect, test, vi } from 'vitest';
import { currentId, indexNetwork, placeOf } from '../src/data';
import { directionsTo, isShortLink, parseLocation, resolveShortLink, searchOnline, spotId, spotPlace } from '../src/geocode';
import en from '../src/i18n/en.json';
import kn from '../src/i18n/kn.json';
import { setLang } from '../src/i18n/t';
import { labelOf, targetOf } from '../src/names';
import { parseRoute } from '../src/router';
import { plan } from '../src/routing/plan';
import { toyNetwork } from './fixtures/toy-network';

afterEach(() => vi.unstubAllGlobals());

const photon = {
  type: 'FeatureCollection',
  features: [
    {
      geometry: { type: 'Point', coordinates: [74.8561, 12.8889] },
      properties: { name: 'Kadri Manjunath Temple', street: 'Kadri Road', district: 'Kadri', city: 'Mangaluru' },
    },
    {
      geometry: { type: 'Point', coordinates: [74.84, 12.87] },
      properties: { housenumber: '12', street: 'Lighthouse Hill Road', city: 'Mangaluru' },
    },
    { geometry: { type: 'Point', coordinates: [74.9, 12.9] }, properties: {} },
  ],
};

function fakeFetch(body: unknown, status = 200) {
  const get = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', get);
  return get;
}

describe('online search (Photon)', () => {
  test('asks Photon around Mangaluru, at most 8 places, and reads name, point and a street line', async () => {
    const get = fakeFetch(photon);
    const signal = new AbortController().signal;
    expect(await searchOnline('kadri temple', signal)).toEqual([
      { name: 'Kadri Manjunath Temple', lat: 12.8889, lon: 74.8561, detail: 'Kadri Road, Kadri, Mangaluru' },
      { name: '12 Lighthouse Hill Road', lat: 12.87, lon: 74.84, detail: 'Mangaluru' },
    ]);
    const url = new URL(get.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://photon.komoot.io/api/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'kadri temple',
      lat: '12.87',
      lon: '74.88',
      bbox: '74.7,12.6,75.2,13.2',
      limit: '8',
    });
    expect(get.mock.calls[0][1]?.signal).toBe(signal);
  });

  test('a failed answer rejects instead of showing nothing found', async () => {
    fakeFetch({ message: 'busy' }, 429);
    await expect(searchOnline('kadri')).rejects.toThrow();
  });
});

describe('a pasted location', () => {
  test.each([
    ['12.8707, 74.8475', { lat: 12.8707, lon: 74.8475 }],
    ['12.8707,74.8475', { lat: 12.8707, lon: 74.8475 }],
    [' -12.5 , 74 ', { lat: -12.5, lon: 74 }],
    ['https://www.google.com/maps/place/X/@12.8707,74.8475,17z', { lat: 12.8707, lon: 74.8475 }],
    [
      'https://www.google.com/maps/place/Kadri+Park/@12.88,74.85,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d12.8862!4d74.8551',
      { lat: 12.8862, lon: 74.8551 },
    ],
    ['https://maps.google.com/?q=12.8707,74.8475', { lat: 12.8707, lon: 74.8475 }],
    ['https://www.google.com/maps?ll=12.8707%2C74.8475&z=16', { lat: 12.8707, lon: 74.8475 }],
    ['https://www.google.com/maps/search/?api=1&query=12.8707,74.8475', { lat: 12.8707, lon: 74.8475 }],
    ['https://www.google.com/maps/search/12.8707,+74.8475?entry=tts', { lat: 12.8707, lon: 74.8475 }],
  ])('%s is read without the network', (text, at) => {
    expect(parseLocation(text)).toEqual(at);
  });

  test.each([
    'kadri',
    '12 Main Road, 5th Cross',
    '95.1, 74.8',
    '12.87, 190.2',
    'https://www.google.com/maps/place/Kadri+Park',
    'https://maps.app.goo.gl/AbCd',
  ])('%s is not a location', (text) => expect(parseLocation(text)).toBeUndefined());

  const DIR = 'https://www.google.com/maps/dir/Valencia,+Mangaluru,+Karnataka/Anmol,+Kapikad,+Mangaluru,+Karnataka+575001';
  const VALENCIA = '!1m5!1m1!1s0x3ba35a4c37bf488f:0x827bd6f6a0e2a2b0!2m2!1d74.8580685!2d12.8642589';
  const ANMOL = '!1m5!1m1!1s0x3ba35b0f8a6d3c2d:0x1d2c5f0e6a7b8c9d!2m2!1d74.8655213!2d12.8853791';

  test('a directions link with waypoints goes to the last one, not to its viewport', () => {
    expect(parseLocation(`${DIR}/@12.8700,74.8600,15z/data=!3m1!4b1!4m14!4m13${VALENCIA}${ANMOL}!3e0?entry=ttu`)).toEqual({
      lat: 12.8853791,
      lon: 74.8655213,
    });
  });

  test.each([
    [`${DIR}/`, 'Anmol, Kapikad, Mangaluru, Karnataka 575001'],
    [`${DIR}/@12.8700,74.8600,15z?entry=ttu`, 'Anmol, Kapikad, Mangaluru, Karnataka 575001'],
    [`${DIR}/@12.8700,74.8600,15z/data=!3m1!4b1!4m14!4m13${VALENCIA}!1m5!1m1!1s0x0:0x0!2m2!1d77.5946!2d12.9716!3e0`, 'Anmol, Kapikad, Mangaluru, Karnataka 575001'],
    ['https://www.google.com/maps/dir/My+Location/Kadri+Park/', 'Kadri Park'],
    ['https://www.google.com/maps/dir//Kadri+Park', 'Kadri Park'],
    ['https://www.google.com/maps/dir/Kadri+Park/My+Location/', ''],
    ['https://www.google.com/maps/dir/Kadri+Park//@12.87,74.86,15z', ''],
  ])('directions link %s has no usable point but names its destination', (link, name) => {
    expect(parseLocation(link)).toBeUndefined();
    expect(directionsTo(link)).toBe(name);
  });

  test('a directions link to dropped pins goes to the last pin', () => {
    expect(parseLocation('https://www.google.com/maps/dir/12.8642,74.8580/12.8853,74.8655/@12.87,74.86,15z')).toEqual({
      lat: 12.8853,
      lon: 74.8655,
    });
  });

  test('directions links parse on browsers without Array.prototype.at (iOS 15.0-15.3)', () => {
    const at = Object.getOwnPropertyDescriptor(Array.prototype, 'at');
    delete (Array.prototype as { at?: unknown }).at;
    try {
      expect(parseLocation(`${DIR}/@12.8700,74.8600,15z/data=!3m1!4b1!4m14!4m13${VALENCIA}${ANMOL}!3e0`)).toEqual({
        lat: 12.8853791,
        lon: 74.8655213,
      });
      expect(directionsTo(`${DIR}/`)).toBe('Anmol, Kapikad, Mangaluru, Karnataka 575001');
    } finally {
      if (at) Object.defineProperty(Array.prototype, 'at', at);
    }
  });

  test('a single-place link is not a directions link', () => {
    expect(directionsTo('https://www.google.com/maps/place/Kadri+Park/@12.88,74.85,17z')).toBeUndefined();
  });

  test('only Google Maps short links go to the worker', () => {
    expect(isShortLink('https://maps.app.goo.gl/AbCd123 ')).toBe(true);
    expect(isShortLink('https://goo.gl/maps/AbCd123')).toBe(true);
    expect(isShortLink('https://goo.gl/AbCd123')).toBe(false);
    expect(isShortLink('https://example.com/maps.app.goo.gl/x')).toBe(false);
  });

  test('a short link is resolved by GET /resolve on the worker', async () => {
    const get = fakeFetch({ lat: 12.8707, lon: 74.8475 });
    expect(await resolveShortLink('https://maps.app.goo.gl/AbCd', 'https://reports.example/reports')).toEqual({
      lat: 12.8707,
      lon: 74.8475,
    });
    expect(get.mock.calls[0][0]).toBe('https://reports.example/resolve?url=https%3A%2F%2Fmaps.app.goo.gl%2FAbCd');
  });

  test('a directions short link gives its destination name', async () => {
    fakeFetch({ name: 'Anmol, Kapikad, Mangaluru, Karnataka 575001' });
    expect(await resolveShortLink('https://maps.app.goo.gl/AbCd', 'https://reports.example/reports')).toEqual({
      name: 'Anmol, Kapikad, Mangaluru, Karnataka 575001',
    });
  });
});

describe('a spot: a place from its point', () => {
  test('its id carries the point and name, and reads back', () => {
    expect(spotId({ lat: 12.870712, lon: 74.8475 })).toBe('@12.87071,74.84750');
    expect(spotPlace(spotId({ lat: 12.8707, lon: 74.8475 }, 'Kadri, Temple'))).toEqual({
      id: '@12.87070,74.84750,Kadri, Temple',
      name: 'Kadri, Temple',
      lat: 12.8707,
      lon: 74.8475,
      nearStopIds: [],
    });
    expect(spotPlace('kadri-park')).toBeUndefined();
  });

  test('a pasted point opens Plan as "Pinned location" and plans a trip there', () => {
    const data = indexNetwork(toyNetwork);
    const near = toyNetwork.stops.find((s) => s.id === 'd')!;
    const id = spotId(parseLocation(`${near.lat}, ${near.lon + 0.001}`)!);
    const opened = parseRoute(targetOf('place', id));
    expect(opened).toEqual({ name: 'plan', params: { to: { kind: 'place', id } } });
    expect(currentId(data, 'place', id)).toBe(id);
    expect(labelOf(data, 'place', id, 'en')).toBe(en['search.pinned']);
    const options = plan(toyNetwork, { stopId: 'a' }, placeOf(data, id)!);
    expect(options.some((o) => o.legs.some((l) => l.kind === 'ride' && l.alightStopId === 'd'))).toBe(true);
  });

  test('reading a spot leaves the data as it was, and its name follows the language', () => {
    const data = indexNetwork(toyNetwork);
    const id = spotId({ lat: 12.87, lon: 74.84 });
    expect(currentId(data, 'place', id)).toBe(id);
    expect(data.placeById.has(id)).toBe(false);
    try {
      setLang('kn');
      expect(labelOf(data, 'place', id, 'kn')).toBe(kn['search.pinned']);
    } finally {
      setLang('en');
    }
    expect(labelOf(data, 'place', id, 'en')).toBe(en['search.pinned']);
    expect(labelOf(data, 'place', spotId({ lat: 12.87, lon: 74.84 }, 'Kadri Temple'), 'kn')).toBe('Kadri Temple');
  });
});
