import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { NetworkData } from '../src/data';
import { routeAnswer, stopAnswer, tripAnswer } from '../src/map/answer';
import { compassHeading } from '../src/map/compass';
import { approximate, frame, meData, resolveStyle, withAnswer, type Style } from '../src/map/style';
import { haversine } from '../src/routing/geo';
import { loadMap } from '../src/map/load';
import { plan } from '../src/routing/plan';
import { dismiss, queued } from '../src/ui/Snackbar';
import { toyNetwork } from './fixtures/toy-network';

vi.mock('../src/pwa', () => ({ tripActive: () => false, applyUpdate: () => {} }));

const data: NetworkData = {
  network: toyNetwork,
  stopById: new Map(toyNetwork.stops.map((s) => [s.id, s])),
  routeById: new Map(toyNetwork.routes.map((r) => [r.id, r])),
};
const stop = (id: string) => data.stopById.get(id)!;
const ids = (stops: { id: string }[]) => stops.map((s) => s.id);

describe('mapSupported', () => {
  afterEach(() => vi.unstubAllGlobals());

  const withCanvas = (gl: unknown) => {
    const getContext = vi.fn(() => gl);
    vi.stubGlobal('document', { createElement: () => ({ getContext }) });
    return getContext;
  };
  const fresh = async () => {
    vi.resetModules();
    return (await import('../src/map/support')).mapSupported;
  };

  test('needs a WebGL2 context', async () => {
    const getContext = withCanvas({});
    expect((await fresh())()).toBe(true);
    expect(getContext).toHaveBeenCalledWith('webgl2');
    withCanvas(null);
    expect((await fresh())()).toBe(false);
  });

  test('makes a WebGL2 context only once', async () => {
    const getContext = withCanvas({});
    const mapSupported = await fresh();
    mapSupported();
    withCanvas(null);
    expect(mapSupported()).toBe(true);
    expect(getContext).toHaveBeenCalledOnce();
  });

  test.each([
    ['Object.hasOwn', Object, 'hasOwn'],
    ['Array#at', Array.prototype, 'at'],
    ['String#replaceAll', String.prototype, 'replaceAll'],
  ] as const)('needs %s, and then never asks for WebGL', async (_, owner, key) => {
    const getContext = withCanvas({});
    const mapSupported = await fresh();
    const saved = Object.getOwnPropertyDescriptor(owner, key)!;
    Reflect.deleteProperty(owner, key);
    try {
      expect(mapSupported()).toBe(false);
    } finally {
      Object.defineProperty(owner, key, saved);
    }
    expect(getContext).not.toHaveBeenCalled();
  });
});

describe('loadMap', () => {
  afterEach(() => queued().forEach((i) => dismiss(i.id)));

  test('a rejected import offers the update snackbar and resolves to nothing', async () => {
    const load = vi.fn(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    await expect(loadMap(load)).resolves.toBeUndefined();
    expect(queued()).toMatchObject([{ message: 'pwa.updated', actionLabel: 'action.reload', sticky: true }]);
  });

  test('a module that loads is returned and shows nothing', async () => {
    const module = { mapView: vi.fn() } as unknown as typeof import('../src/map/index');
    await expect(loadMap(() => Promise.resolve(module))).resolves.toBe(module);
    expect(queued()).toEqual([]);
  });
});

describe('map answers', () => {
  test('a stop is one dot and no line', () => {
    expect(stopAnswer(stop('a'))).toEqual({ lines: [], stops: [stop('a')] });
  });

  test('a route is its line through every stop, in order', () => {
    const answer = routeAnswer(data, data.routeById.get('r1')!);
    expect(answer.lines.map(ids)).toEqual([['a', 'b', 'c', 'd']]);
    expect(ids(answer.stops)).toEqual(['a', 'b', 'c', 'd']);
  });

  test('a trip draws each ride and names where to board, change and get off, once each', () => {
    const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
    const answer = tripAnswer(data, trip);
    expect(answer.lines.map(ids)).toEqual([
      ['a', 'b', 'c'],
      ['c', 'e', 'f'],
    ]);
    expect(ids(answer.stops)).toEqual(['a', 'c', 'f']);
  });

  test('a stop missing from the data is left out instead of breaking the map', () => {
    const route = { ...data.routeById.get('r1')!, stopIds: ['a', 'gone', 'b'] };
    expect(ids(routeAnswer(data, route).stops)).toEqual(['a', 'b']);
  });
});

describe('map style', () => {
  const DIR = 'https://example.org/kudla-bus/map/';
  const style = JSON.parse(readFileSync(join(__dirname, '../public/map/style-light.json'), 'utf8')) as Style;
  const resolved = resolveStyle(style, DIR);
  const ink = { text: '#0b0b0b', brand: '#ffc928', surface: '#ffffff' };

  test('resolves the relative style URLs against the map folder, keeping URL templates intact', () => {
    expect(resolved.glyphs).toBe(`${DIR}glyphs/{fontstack}/{range}.pbf`);
    expect(resolved.sprite).toBe(`${DIR}sprites/v4/light`);
    expect(resolved.sources).toEqual({ protomaps: { type: 'vector', url: `pmtiles://${DIR}mangalore.pmtiles` } });
    expect(resolved.layers).toBe(style.layers);
  });

  test('draws the answer above the basemap in theme colours, with English stop names', () => {
    const answer = routeAnswer(data, data.routeById.get('r2')!);
    const out = withAnswer(resolved, answer, undefined, ink);
    expect(out.layers.slice(0, style.layers.length)).toEqual(style.layers);
    expect(out.layers.slice(style.layers.length).map((l) => l.id)).toEqual([
      'answer-casing',
      'answer-line',
      'answer-stops',
      'answer-names',
      'me-halo',
      'me-beam',
      'me',
    ]);
    expect(JSON.stringify(out.layers.slice(style.layers.length))).toContain('"#ffc928"');
    expect(out.sources['answer-lines']).toMatchObject({
      data: { features: [{ geometry: { type: 'LineString', coordinates: answer.stops.map((s) => [s.lon, s.lat]) } }] },
    });
    expect(out.sources['answer-stops']).toMatchObject({
      data: { features: answer.stops.map((s) => ({ properties: { name: s.name.en } })) },
    });
    expect(out.sources.me).toEqual({ type: 'geojson', data: meData(undefined) });
  });

  test('a stop on its own has no line to draw', () => {
    const out = withAnswer(resolved, stopAnswer(stop('a')), undefined, ink);
    expect(out.sources['answer-lines']).toMatchObject({ data: { features: [] } });
  });

  test('my location is a point, or nothing when unknown', () => {
    expect(meData({ lat: 12.9, lon: 74.8, t: 0 })).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [74.8, 12.9] }, properties: {} }],
    });
    expect(meData(undefined)).toEqual({ type: 'FeatureCollection', features: [] });
  });

  const HERE = { lat: 12.87, lon: 74.84, t: 0 };
  const shapes = (data: ReturnType<typeof meData>) => data.features.map((f) => f.geometry.type);

  test('the accuracy halo is a closed circle of the accuracy radius, under the dot', () => {
    const data = meData({ ...HERE, accuracy: 40 });
    expect(shapes(data)).toEqual(['Polygon', 'Point']);
    const [ring] = data.features[0].geometry.coordinates as number[][][];
    expect(ring.at(-1)).toEqual(ring[0]);
    for (const [lon, lat] of ring) expect(haversine(HERE, { lat, lon })).toBeCloseTo(40, 0);
  });

  test('no halo without an accuracy, or above 500 m, where the location is approximate instead', () => {
    expect(shapes(meData(HERE))).toEqual(['Point']);
    expect(shapes(meData({ ...HERE, accuracy: 500 }))).toEqual(['Polygon', 'Point']);
    expect(shapes(meData({ ...HERE, accuracy: 501 }))).toEqual(['Point']);
    expect([undefined, HERE, { ...HERE, accuracy: 500 }, { ...HERE, accuracy: 501 }].map(approximate)).toEqual([false, false, false, true]);
  });

  test('the dot carries a heading for the direction beam only when there is one', () => {
    const dot = (heading?: number) => meData(HERE, heading).features[0].properties;
    expect(dot()).toEqual({});
    expect(dot(0)).toEqual({ heading: 0 });
    expect(dot(271)).toEqual({ heading: 271 });
  });

  test('frames the answer, and me only when I am within walking distance of it', () => {
    const answer = routeAnswer(data, data.routeById.get('r1')!);
    const route: ReturnType<typeof frame> = [
      [stop('a').lon, stop('a').lat],
      [stop('d').lon, stop('d').lat],
    ];
    expect(frame(answer)).toEqual(route);
    const near = { lat: stop('a').lat - 0.005, lon: stop('a').lon };
    expect(frame(answer, near)).toEqual([[stop('a').lon, near.lat], route[1]]);
    expect(frame(answer, { lat: 19.07, lon: 72.87 })).toEqual(route);
  });
});

describe('compassHeading', () => {
  test("uses iOS's compass heading", () => {
    expect(compassHeading({ webkitCompassHeading: 30, alpha: 100, absolute: false })).toBe(30);
  });

  test('turns an absolute alpha, counter-clockwise from north, into a clockwise heading', () => {
    expect(compassHeading({ alpha: 90, absolute: true })).toBe(270);
    expect(compassHeading({ alpha: 0, absolute: true })).toBe(0);
  });

  test('has no heading from a relative alpha or none at all', () => {
    expect(compassHeading({ alpha: 90, absolute: false })).toBeUndefined();
    expect(compassHeading({ alpha: null, absolute: true })).toBeUndefined();
  });
});

describe('the shell never loads the map module', () => {
  const srcDir = join(__dirname, '../src');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
    );
  const imports = (code: string) => [...code.matchAll(/^import\s+(?!type\b)(?:[^;]*?from\s+)?'([^']+)'/gm)].map((m) => m[1]);
  const staticImports = (file: string) => imports(readFileSync(file, 'utf8'));

  test('detector reads value and side-effect imports, not type-only ones', () => {
    const code = "import { a } from './index';\nimport type { B } from '../map/index';\nimport 'maplibre-gl/dist/x.css';\nimport {\n  c,\n} from 'pmtiles';";
    expect(imports(code)).toEqual(['./index', 'maplibre-gl/dist/x.css', 'pmtiles']);
  });

  test('only src/map/index.ts imports maplibre-gl or pmtiles', () => {
    const users = files(srcDir).filter((f) => staticImports(f).some((s) => /^(maplibre-gl|pmtiles)(\/|$)/.test(s)));
    expect(users.map((f) => f.slice(srcDir.length + 1))).toEqual(['map/index.ts']);
  });

  test('src/map/index.ts is reached only through import()', () => {
    const importers = files(srcDir).filter((f) => staticImports(f).some((s) => /(^|\/)map(\/index)?$|^\.\/index$/.test(s)));
    expect(importers).toEqual([]);
    expect(readFileSync(join(srcDir, 'map/load.ts'), 'utf8')).toContain("import('./index')");
  });
});
