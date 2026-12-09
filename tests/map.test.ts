import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VNode } from 'preact';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { afterEach, describe, expect, test, vi } from 'vitest';
import en from '../src/i18n/en.json';
import { indexNetwork } from '../src/data';
import { routeAnswer, stopAnswer, tripAnswer, tripFocus } from '../src/map/answer';
import { compassHeading } from '../src/map/compass';
import { EDGES, edges } from '../src/map/padding';
import { collapseOnce } from '../src/map/credits';
import { AREA_LAYERS, AREA_METRES, approximate, bounds, ME_PX, ME_SPACE, pickedStopId, TAP_LAYERS, tappedStopId, exitData, frame, meData, nameFilters, stopData, resolveStyle, withAnswer, type Style } from '../src/map/style';
import { haversine } from '../src/routing/geo';
import { loadMap } from '../src/map/load';
import { plan } from '../src/routing/plan';
import type { ActiveTrip } from '../src/trip';
import { dismiss, queued } from '../src/ui/Snackbar';
import { toyNetwork } from './fixtures/toy-network';

vi.mock('../src/pwa', () => ({ tripActive: () => false, applyUpdate: () => {} }));

const data = indexNetwork(toyNetwork);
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

  test('without it, Show map is a note that the list has every stop, not a dead button (#138)', async () => {
    withCanvas(null);
    vi.resetModules();
    const { ShowMap } = await import('../src/map/ShowMap');
    const note = ShowMap({ answer: { lines: [], stops: [] }, title: 'Route 2' }) as VNode<{ class: string; children: unknown }>;
    expect(note.type).toBe('p');
    expect(note.props.class).toBe('map-note');
    expect(note.props.children).toBe(en['map.unsupported']);
    expect(en['map.unsupported']).not.toMatch(/webgl/i);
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

  test('the stops near me are dots and no line (#139)', () => {
    expect(stopAnswer(stop('a'), stop('b'))).toEqual({ lines: [], stops: [stop('a'), stop('b')] });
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
    expect(ids(answer.along!)).toEqual(['a', 'b', 'c', 'e', 'f']);
  });

  test('a stop missing from the data is left out instead of breaking the map', () => {
    const route = { ...data.routeById.get('r1')!, stopIds: ['a', 'gone', 'b'] };
    expect(ids(routeAnswer(data, route).stops)).toEqual(['a', 'b']);
  });
});

describe('trip focus (#78)', () => {
  const [option] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
  const on = (leg: number, phase: ActiveTrip['phase'], passed: number) => tripFocus(data, { option, leg, phase, boarded: 0, passed });

  test('on the way to the bus: frames me with the boarding stop, draws the walk to it and marks the exit', () => {
    expect(on(0, 'toBoard', -1)).toEqual({ next: stop('a'), target: stop('a'), walkTo: stop('a'), exit: stop('c') });
  });

  test('on the bus: frames me with the next stop, and never zooms out past 13, so the camera stays at street level (#138)', () => {
    expect(on(0, 'onBoard', 0)).toEqual({ next: stop('b'), target: stop('b'), exit: stop('c'), minZoom: 13 });
  });

  test('only on the bus is the zoom held, so on foot the boarding stop is always framed with me (#138)', () => {
    for (const phase of ['toBoard', 'nearGetOff', 'arrived'] as const) expect(on(0, phase, 0), phase).not.toHaveProperty('minZoom');
  });

  test('near the exit: frames me with the stop to get off at and rings it', () => {
    expect(on(0, 'nearGetOff', 1)).toEqual({ next: stop('c'), target: stop('c'), exit: stop('c'), getOffSoon: true });
  });

  test('after a change: walks to the next bus, then follows it to the end', () => {
    expect(on(1, 'toBoard', -1)).toEqual({ next: stop('c'), target: stop('c'), walkTo: stop('c'), exit: stop('f') });
    expect(on(1, 'nearGetOff', 1)).toEqual({ next: stop('f'), target: stop('f'), exit: stop('f'), getOffSoon: true });
    expect(on(1, 'arrived', 2)).toEqual({ exit: stop('f') });
  });
});

describe('map style', () => {
  const DIR = 'https://example.org/mangalore-bus/map/';
  const style = JSON.parse(readFileSync(join(__dirname, '../public/map/style-light.json'), 'utf8')) as Style;
  const resolved = resolveStyle(style, DIR);
  const ink = { text: '#0b0b0b', brand: '#ffc928', surface: '#ffffff', alert: '#ba1a1a', onAlert: '#ffdad6' };
  type Drawn = Record<string, unknown> & { paint: object; layout: object };
  const layerOf = (out: Style, id: string) => out.layers.find((l) => l.id === id) as unknown as Drawn;

  test('resolves the relative style URLs against the map folder, keeping URL templates intact', () => {
    expect(resolved.glyphs).toBe(`${DIR}glyphs/{fontstack}/{range}.pbf`);
    expect(resolved.sprite).toBe(`${DIR}sprites/v4/light`);
    expect(resolved.sources).toEqual({ protomaps: { type: 'vector', url: `pmtiles://${DIR}mangalore.pmtiles` } });
    expect(resolved.layers.filter((l) => l.type !== 'background')).toEqual(style.layers.filter((l) => l.type !== 'background'));
  });

  test('paints the ground beyond the tiles as sea', () => {
    const paint = (s: Style, type: string) => s.layers.find((l) => l.type === type)?.paint as Record<string, string>;
    expect(paint(resolved, 'background')['background-color']).toBe(style.layers.find((l) => l.id === 'water')!.paint!['fill-color' as never]);
  });

  test('draws the answer above the basemap in theme colours, with English stop names', () => {
    const answer = routeAnswer(data, data.routeById.get('r2')!);
    const out = withAnswer(resolved, answer, undefined, ink);
    expect(out.layers.slice(0, resolved.layers.length)).toEqual(resolved.layers);
    expect(out.layers.slice(style.layers.length).map((l) => l.id)).toEqual([
      'answer-areas',
      'next-area',
      'answer-edges',
      'next-edge',
      'lit-edge',
      'answer-casing',
      'answer-line',
      'me-walk',
      'answer-along',
      'answer-stops',
      'next-stop',
      'answer-rings',
      'next-ring',
      'exit-ring',
      'exit-stop',
      'lit-stop',
      'answer-names',
      'next-name',
      'exit-name',
      'lit-name',
      'me-space',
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
    expect(out.sources.next).toEqual({ type: 'geojson', data: stopData(undefined) });
    expect(out.sources.exit).toEqual({ type: 'geojson', data: exitData(undefined) });
    expect(out.sources.lit).toEqual({ type: 'geojson', data: stopData(undefined) });
  });

  test('my dot has an invisible stand-in of its size that names collide with, placed before them so they move off it (#138)', () => {
    const out = withAnswer(resolved, stopAnswer(stop('a')), undefined, ink);
    expect(layerOf(out, 'me-space')).toMatchObject({
      type: 'symbol',
      source: 'me',
      filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'icon-image': ME_SPACE, 'icon-allow-overlap': true },
    });
    expect(layerOf(out, 'me-space').layout).not.toHaveProperty('icon-ignore-placement');
    const me = layerOf(out, 'me').paint as Record<string, number>;
    expect(ME_PX).toBe(2 * (me['circle-radius'] + me['circle-stroke-width']));
    const order = out.layers.map((l) => l.id);
    for (const id of ['answer-names', 'next-name', 'exit-name', 'lit-name']) expect(order.indexOf('me-space'), id).toBeGreaterThan(order.indexOf(id));
  });

  test('stop names move to whichever side has room, so the edge or my dot does not cut them (#138)', () => {
    const out = withAnswer(resolved, stopAnswer(stop('a')), undefined, ink);
    for (const id of ['answer-names', 'next-name', 'exit-name', 'lit-name']) {
      expect(layerOf(out, id).layout, id).toMatchObject({ 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.9 });
      expect(layerOf(out, id).layout, id).not.toHaveProperty('text-anchor');
    }
  });

  describe('the exit stop (#138)', () => {
    const out = withAnswer(resolved, stopAnswer(stop('a')), undefined, ink);

    test('is one named point, flagged only when it is time to get off', () => {
      expect(exitData(stop('c'))).toEqual({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'Point', coordinates: [stop('c').lon, stop('c').lat] }, properties: { id: 'c', name: 'Stop C' } },
        ],
      });
      expect(exitData(stop('c'), true).features.map((f) => f.properties)).toEqual([{ id: 'c', name: 'Stop C', soon: true }]);
      expect(exitData(undefined)).toEqual({ type: 'FeatureCollection', features: [] });
    });

    test('carries the same point as the next-stop marker, so the two can never drift apart (#153)', () => {
      for (const s of [stop('c'), { ...stop('c'), approx: true as const }]) {
        expect(exitData(s).features).toEqual(stopData(s).features.filter((f) => f.geometry.type === 'Point'));
      }
    });

    test('is a bigger ink dot ringed in the brand yellow, with a bigger name, unlike any other stop', () => {
      expect(layerOf(out, 'exit-stop')).toMatchObject({
        type: 'circle',
        source: 'exit',
        paint: { 'circle-radius': 9, 'circle-color': ink.text, 'circle-stroke-color': ink.brand, 'circle-stroke-width': 4 },
      });
      expect(layerOf(out, 'exit-name')).toMatchObject({ type: 'symbol', source: 'exit', layout: { 'text-size': 16 } });
      expect(layerOf(out, 'answer-names').layout).toMatchObject({ 'text-size': 14 });
      for (const id of ['answer-stops', 'next-stop']) expect(layerOf(out, id).paint, id).not.toMatchObject({ 'circle-stroke-color': ink.brand });
    });

    test('keeps its marker when it is approximate, so it never looks like any other approximate stop', () => {
      const area = { ...stop('c'), approx: true as const };
      expect(exitData(area).features.map((f) => [f.geometry.type, f.properties])).toEqual([['Point', { id: 'c', name: 'Stop C', approx: true }]]);
      expect(layerOf(out, 'exit-stop')).not.toHaveProperty('filter');
    });

    test('gets a hollow ring in the alert colour while the get-off alert is due', () => {
      expect(layerOf(out, 'exit-ring')).toMatchObject({
        type: 'circle',
        source: 'exit',
        filter: ['has', 'soon'],
        paint: { 'circle-radius': 14, 'circle-opacity': 0, 'circle-stroke-color': ink.alert },
      });
    });

    test('on the dark map the ring is the light on-alert tone, since the dark alert fill would vanish on the dark ground', () => {
      const dark = withAnswer(resolved, stopAnswer(stop('a')), undefined, ink, true);
      expect(layerOf(dark, 'exit-ring').paint).toMatchObject({ 'circle-stroke-color': ink.onAlert });
    });

    test('is named once: the answer and next-stop names leave it to the exit name, since movable labels no longer hide a twin (#138)', () => {
      const named = (filter: ReturnType<typeof nameFilters>['answer-names'], id: string) =>
        featureFilter(filter ?? undefined, 'filter').filter({ zoom: 14 }, { type: 1, properties: { id } });
      const ids = ['b', 'c', 'd'];
      const both = nameFilters('b', 'c');
      expect(ids.filter((id) => named(both['answer-names'], id))).toEqual(['d']);
      expect(ids.filter((id) => named(both['next-name'], id))).toEqual(['b', 'd']);
      const nearExit = nameFilters('c', 'c');
      expect(ids.filter((id) => named(nearExit['answer-names'], id))).toEqual(['b', 'd']);
      expect(ids.filter((id) => named(nearExit['next-name'], id))).toEqual(['b', 'd']);
      expect(nameFilters()).toEqual({ 'answer-names': null, 'next-name': null });
    });

    test("is tappable like any drawn stop, so a tap on it never opens a neighbour's area", () => {
      expect(TAP_LAYERS).toEqual(expect.arrayContaining(['exit-stop', 'exit-name']));
    });
  });

  describe('the lit stop, pointed at in a list or chosen (#213)', () => {
    const out = withAnswer(resolved, stopAnswer(stop('a')), undefined, ink);

    test('is a bigger ink dot than an answer pin, drawn over the other pins and under my dot', () => {
      expect(layerOf(out, 'lit-stop')).toMatchObject({
        type: 'circle',
        source: 'lit',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 9, 'circle-color': ink.text, 'circle-stroke-color': ink.surface },
      });
      const radius = (id: string) => (layerOf(out, id).paint as Record<string, number>)['circle-radius'];
      expect(radius('lit-stop')).toBeGreaterThan(radius('answer-stops'));
      const order = out.layers.map((l) => l.id);
      for (const id of ['answer-stops', 'next-stop', 'exit-stop']) expect(order.indexOf('lit-stop'), id).toBeGreaterThan(order.indexOf(id));
      expect(order.indexOf('lit-stop')).toBeLessThan(order.indexOf('me'));
    });

    test('always shows its name in the bigger size, even where other labels would hide it', () => {
      expect(layerOf(out, 'lit-name')).toMatchObject({ type: 'symbol', source: 'lit', layout: { 'text-size': 16, 'text-allow-overlap': true } });
      expect(layerOf(out, 'answer-names').layout).not.toHaveProperty('text-allow-overlap');
    });

    test('takes its name from the answer, so it is named once', () => {
      const named = (filter: ReturnType<typeof nameFilters>['answer-names'], id: string) =>
        featureFilter(filter ?? undefined, 'filter').filter({ zoom: 14 }, { type: 1, properties: { id } });
      expect(['b', 'c', 'd'].filter((id) => named(nameFilters(undefined, undefined, 'c')['answer-names'], id))).toEqual(['b', 'd']);
    });

    test('is tappable like any drawn stop', () => {
      expect(TAP_LAYERS).toEqual(expect.arrayContaining(['lit-stop', 'lit-name']));
    });
  });

  test('a trip draws every stop along its rides as small dots', () => {
    const [trip] = plan(toyNetwork, { stopId: 'a' }, { stopId: 'f' });
    const out = withAnswer(resolved, tripAnswer(data, trip), undefined, ink);
    expect(out.sources['answer-along']).toMatchObject({
      data: { features: ['a', 'b', 'c', 'e', 'f'].map((id) => ({ geometry: { coordinates: [stop(id).lon, stop(id).lat] } })) },
    });
    expect(withAnswer(resolved, stopAnswer(stop('a')), undefined, ink).sources['answer-along']).toMatchObject({ data: { features: [] } });
  });

  test('the next stop is one named point, or nothing', () => {
    expect(stopData(stop('b'))).toEqual({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [stop('b').lon, stop('b').lat] }, properties: { id: 'b', name: 'Stop B' } },
      ],
    });
    expect(stopData(undefined)).toEqual({ type: 'FeatureCollection', features: [] });
  });

  describe('approximate stops (#101)', () => {
    const area = { ...stop('b'), approx: true as const };
    const line = [stop('a'), area, stop('c')];
    const out = withAnswer(resolved, { lines: [line], stops: line, along: line }, undefined, ink);
    type Features = ReturnType<typeof stopData>['features'];
    const features = (source: string) => (out.sources[source] as unknown as { data: { features: Features } }).data.features;
    const layer = (id: string) => out.layers.find((l) => l.id === id) as Record<string, unknown>;
    const PIN = ['!', ['has', 'approx']];

    test('an approximate stop is a closed 250 m area around where it is named after, plus its name', () => {
      const [ring] = features('answer-stops').find((f) => f.geometry.type === 'Polygon')!.geometry.coordinates as number[][][];
      expect(ring.at(-1)).toEqual(ring[0]);
      for (const [lon, lat] of ring) expect(haversine(area, { lat, lon })).toBeCloseTo(AREA_METRES, 0);
      expect(features('answer-stops').map((f) => [f.geometry.type, f.properties])).toEqual([
        ['Polygon', { id: 'b', approx: true }],
        ['Point', { id: 'a', name: 'Stop A' }],
        ['Point', { id: 'b', name: 'Stop B', approx: true }],
        ['Point', { id: 'c', name: 'Stop C' }],
      ]);
    });

    test('the word Approximate is drawn once per approximate stop: its name carries it, its area does not (#250)', () => {
      const field = JSON.stringify((layer('answer-names').layout as Record<string, unknown>)['text-field']);
      expect(field.match(/Approximate/g)).toHaveLength(1);
      expect(field).toContain(JSON.stringify(['all', ['has', 'approx'], ['has', 'name']]));
      const named = features('answer-stops').filter((f) => 'name' in f.properties && 'approx' in f.properties);
      expect(named.map((f) => f.geometry.type)).toEqual(['Point']);
    });

    test('the pin layers skip everything approximate, so only exact stops get a solid dot', () => {
      expect(layer('answer-stops')).toMatchObject({ type: 'circle', filter: PIN });
      expect(layer('next-stop')).toMatchObject({ type: 'circle', filter: PIN });
      const pinned = features('answer-stops').filter((f) => !('approx' in f.properties));
      expect(pinned.map((f) => f.properties)).toEqual([
        { id: 'a', name: 'Stop A' },
        { id: 'c', name: 'Stop C' },
      ]);
    });

    test('areas are soft fills in the ink colour, not the brand, and they are what a tap looks for', () => {
      expect(AREA_LAYERS).toEqual(['answer-areas', 'next-area']);
      for (const id of AREA_LAYERS) {
        expect(layer(id)).toMatchObject({ type: 'fill', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ink.text } });
        expect((layer(id).paint as Record<string, number>)['fill-opacity']).toBeLessThanOrEqual(0.08);
      }
      expect(layer('answer-areas').source).toBe('answer-stops');
      expect(layer('next-area').source).toBe('next');
    });

    test('an area is a faint fill, at most 8% even on the dark map, inside a thin dashed edge; its stop a hollow ring (#138, #213)', () => {
      const dark = withAnswer(resolved, { lines: [line], stops: line }, undefined, ink, true);
      const opacity = (s: Style, id: string) => (layerOf(s, id).paint as Record<string, number>)['fill-opacity'];
      for (const id of AREA_LAYERS) expect([opacity(out, id), opacity(dark, id)]).toEqual([0.06, 0.08]);
      for (const [id, source] of [
        ['answer-edges', 'answer-stops'],
        ['next-edge', 'next'],
      ]) {
        expect(layer(id)).toMatchObject({
          type: 'line',
          source,
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: { 'line-color': ink.text, 'line-width': 1, 'line-dasharray': [4, 3], 'line-opacity': 0.5 },
        });
      }
      for (const [id, source] of [
        ['answer-rings', 'answer-stops'],
        ['next-ring', 'next'],
      ]) {
        expect(layer(id)).toMatchObject({
          type: 'circle',
          source,
          filter: ['all', ['has', 'approx'], ['==', ['geometry-type'], 'Point']],
          paint: { 'circle-radius': 6, 'circle-opacity': 0, 'circle-stroke-color': ink.text },
        });
      }
    });

    test('only the lit stop draws its edge at full strength, with no second fill (#213)', () => {
      expect(layer('lit-edge')).toMatchObject({
        type: 'line',
        source: 'lit',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'line-color': ink.text, 'line-width': 2, 'line-dasharray': [2, 2] },
      });
      expect(layer('lit-edge').paint).not.toHaveProperty('line-opacity');
      expect(out.layers.filter((l) => l.type === 'fill' && 'source' in l && l.source === 'lit')).toEqual([]);
    });

    test('a tap opens an area only when nothing exact is drawn over it, so an exact pin inside a neighbour\'s area stays itself', () => {
      for (const id of TAP_LAYERS) expect(layer(id), id).toBeDefined();
      const [areaB, pinA, , pinC] = features('answer-stops');
      expect(tappedStopId([areaB])).toBe('b');
      expect(tappedStopId([pinA, areaB])).toBeUndefined();
      expect(tappedStopId([{ properties: {} }, areaB])).toBeUndefined();
      expect(tappedStopId([pinC])).toBeUndefined();
      expect(tappedStopId([])).toBeUndefined();
    });

    test('a click on a map of stops to choose from picks the stop drawn on top, pin, area or name alike (#208)', () => {
      const [areaB, pinA, , pinC] = features('answer-stops');
      expect(pickedStopId([pinA, areaB])).toBe('a');
      expect(pickedStopId([areaB])).toBe('b');
      expect(pickedStopId([pinC, areaB])).toBe('c');
      expect(pickedStopId([])).toBeUndefined();
    });

    test('a trip draws no small dot for an approximate stop along the ride', () => {
      expect(features('answer-along').map((f) => f.geometry.coordinates)).toEqual([
        [stop('a').lon, stop('a').lat],
        [stop('c').lon, stop('c').lat],
      ]);
    });

    test('an approximate next stop is an area and a name too', () => {
      expect(stopData(area).features.map((f) => [f.geometry.type, f.properties])).toEqual([
        ['Polygon', { id: 'b', approx: true }],
        ['Point', { id: 'b', name: 'Stop B', approx: true }],
      ]);
    });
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

  test('the walk to the bus is a line from me to the stop, drawn only once I am located', () => {
    const walk = meData(HERE, undefined, stop('a'));
    expect(shapes(walk)).toEqual(['LineString', 'Point']);
    expect(walk.features[0].geometry.coordinates).toEqual([
      [HERE.lon, HERE.lat],
      [stop('a').lon, stop('a').lat],
    ]);
    expect(meData(undefined, undefined, stop('a')).features).toEqual([]);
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

  test('frames the whole area of an approximate stop, so its ring is never cut at the edge (#213)', () => {
    const area = { ...stop('b'), approx: true as const };
    const [[west, south], [east, north]] = frame(stopAnswer(stop('a'), area));
    const [ring] = stopData(area).features[0].geometry.coordinates as number[][][];
    for (const [lon, lat] of ring) {
      expect(lon).toBeGreaterThanOrEqual(west - 1e-9);
      expect(lon).toBeLessThanOrEqual(east + 1e-9);
      expect(lat).toBeGreaterThanOrEqual(south - 1e-9);
      expect(lat).toBeLessThanOrEqual(north + 1e-9);
    }
    expect(frame(stopAnswer(stop('a'), stop('b')))).toEqual(bounds([stop('a'), stop('b')]));
  });

  test('an empty answer, the map to choose a spot on, frames the city centre (#204)', () => {
    const [[west, south], [east, north]] = frame({ lines: [], stops: [] }, { lat: 19.07, lon: 72.87 });
    const hampankatta = { lat: 12.8698, lon: 74.8431 };
    expect(west < hampankatta.lon && hampankatta.lon < east && south < hampankatta.lat && hampankatta.lat < north).toBe(true);
  });
});

describe('credits collapse (#138)', () => {
  afterEach(() => vi.useRealTimers());

  const watch = () => {
    let move = () => {};
    const off = vi.fn();
    const collapse = vi.fn();
    collapseOnce(collapse, 4000, (cb) => ((move = cb), off));
    return { collapse, off, move: () => move() };
  };

  test('after 4 s on their own, and never again, so credits reopened later stay open', () => {
    vi.useFakeTimers();
    const { collapse, off } = watch();
    vi.advanceTimersByTime(3999);
    expect(collapse).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(collapse).toHaveBeenCalledOnce();
    expect(off).toHaveBeenCalledOnce();
  });

  test('at the first move if it comes sooner, and the timer no longer fires', () => {
    vi.useFakeTimers();
    const { collapse, off, move } = watch();
    move();
    expect(collapse).toHaveBeenCalledOnce();
    expect(off).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(10_000);
    expect(collapse).toHaveBeenCalledOnce();
  });
});

describe('map padding (#174)', () => {
  test('a short landscape strip keeps a positive box inside the padding', () => {
    const p = edges(844, 110);
    expect(110 - p.top - p.bottom).toBeGreaterThan(0);
    expect(844 - p.left - p.right).toBeGreaterThan(0);
  });

  test('a portrait map keeps the full padding', () => {
    expect(edges(390, 600)).toEqual(EDGES);
  });

  test('a map too small for any margin gets none', () => {
    expect(edges(40, 40)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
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
