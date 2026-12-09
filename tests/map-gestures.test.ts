import { beforeAll, expect, test, vi } from 'vitest';
import en from '../src/i18n/en.json';
import { toyNetwork } from './fixtures/toy-network';

const made = vi.hoisted(() => ({ options: [] as Record<string, unknown>[], ring: [] as string[] }));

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
    getSource() {}
  },
  Marker: class {
    setLngLat(at: number[]) {
      made.ring.push(`at ${at}`);
      return this;
    }
    addTo() {
      made.ring.push('add');
      return this;
    }
    remove() {
      made.ring.push('remove');
      return this;
    }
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

test('the you-are-here ring is added once and then only moved, so its breathing never restarts (#268)', async () => {
  const fix = (lat: number) => ({ lat, lon: 74.8, t: 0 });
  made.ring.length = 0;
  const view = await mapView({} as HTMLElement, { lines: [], stops: [toyNetwork.stops[0]] }, fix(12.8), [], true);
  view.locate(fix(12.9));
  view.locate(fix(12.9), 90);
  expect(made.ring).toEqual(['at 74.8,12.8', 'add', 'at 74.8,12.9', 'at 74.8,12.9']);
  made.ring.length = 0;
  view.locate();
  view.locate(fix(13));
  expect(made.ring).toEqual(['remove', 'at 74.8,13', 'add']);
});
