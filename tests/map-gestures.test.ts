import { beforeAll, expect, test, vi } from 'vitest';
import en from '../src/i18n/en.json';
import { toyNetwork } from './fixtures/toy-network';

const made = vi.hoisted(() => ({ options: [] as Record<string, unknown>[] }));

vi.mock('maplibre-gl', () => ({
  addProtocol: () => {},
  setWorkerUrl: () => {},
  MapLibreMap: class {
    constructor(options: Record<string, unknown>) {
      made.options.push(options);
    }
    addImage() {}
    once() {
      return new Promise(() => {});
    }
  },
  Marker: class {
    remove() {}
  },
}));
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: '' }));
vi.mock('pmtiles', () => ({ Protocol: class {} }));
vi.mock('../src/map/theme', () => ({ theme: () => 'light' }));
vi.mock('../src/map/style', async (actual) => ({
  ...(await actual<typeof import('../src/map/style')>()),
  resolveStyle: (s: unknown) => s,
  withAnswer: (s: unknown) => s,
}));

let mapView: typeof import('../src/map/index').mapView;

beforeAll(async () => {
  vi.stubGlobal('location', { href: 'https://example.test/' });
  vi.stubGlobal('fetch', async () => ({ json: async () => ({ version: 8, sources: {}, layers: [] }) }));
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('ImageData', class {});
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ moveTo() {}, arc() {}, fill() {}, getImageData: () => ({}) }),
      style: {},
      classList: { toggle() {} },
    }),
    addEventListener() {},
  });
  ({ mapView } = await import('../src/map/index'));
});

const optionsFor = async (scrollZoom: boolean) => {
  await mapView({} as HTMLElement, { lines: [], stops: [toyNetwork.stops[0]] }, undefined, [], scrollZoom);
  return made.options.at(-1)!;
};

test('a map inside a scrolling pane zooms with Ctrl + wheel and says so (#155)', async () => {
  const options = await optionsFor(false);
  expect(options.cooperativeGestures).toBe(true);
  expect(options.locale).toEqual({
    'CooperativeGesturesHandler.WindowsHelpText': en['map.zoomCtrl'],
    'CooperativeGesturesHandler.MacHelpText': en['map.zoomCmd'],
    'CooperativeGesturesHandler.MobileHelpText': en['map.twoFingers'],
  });
});

test('a map that fills the screen zooms with the wheel alone (#155)', async () => {
  expect((await optionsFor(true)).cooperativeGestures).toBe(false);
});
