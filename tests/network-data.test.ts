import { afterEach, describe, expect, test, vi } from 'vitest';
import { currentId, currentTripKey, fetchDataOnce, hasRef, indexNetwork, withCurrentIds } from '../src/data';
import { parseRoute } from '../src/router';
import { labelOf, targetOf } from '../src/names';
import type { Pinned, Recent } from '../src/storage';
import { stop, toyNetwork } from './fixtures/toy-network';

const talapady = { ...stop('talapadi', 3, 0), name: { en: 'Talapady' } };
const kadri = { id: 'kadri-park', name: 'Kadri Park', lat: 12.88, lon: 74.85, nearStopIds: ['a'] };
const data = indexNetwork({
  ...toyNetwork,
  stops: [...toyNetwork.stops, talapady],
  routes: toyNetwork.routes.map((r) => (r.id === 'r1' ? { ...r, id: '1-a-d' } : r)),
  places: [kadri],
  moved: { stop: { talapady: 'talapadi' }, place: { '0': 'kadri-park' }, route: { r1: '1-a-d' } },
});
const pin = (kind: Pinned['kind'], id: string, name = id): Pinned => ({ name, kind, id, lat: 0, lon: 0 });

describe('ids that moved', () => {
  test('a pinned talapady still opens Talapady after a rename', () => {
    const [chip] = withCurrentIds(data, [pin('stop', 'talapady', 'Talapady')]);
    const opened = parseRoute(targetOf(chip.kind, chip.id));
    expect(opened).toEqual({ name: 'plan', params: { to: { kind: 'stop', id: 'talapadi' } } });
    expect(labelOf(data, 'stop', 'talapadi', 'en')).toBe('Talapady');
  });

  test('an old #/plan link opens the stop or place under its new id', () => {
    const { to, from } = (parseRoute('#/plan?to=stop:talapady&from=place:0') as { params: { to: { id: string }; from: { id: string } } }).params;
    expect(currentId(data, 'stop', to.id)).toBe('talapadi');
    expect(currentId(data, 'place', from.id)).toBe('kadri-park');
    expect(labelOf(data, 'place', from.id, 'en')).toBe('Kadri Park');
  });

  test('an old #/route link opens the route under its new id', () => {
    expect(data.routeById.get('r1')).toMatchObject({ id: '1-a-d', number: '1' });
    expect(currentId(data, 'route', 'r1')).toBe('1-a-d');
  });

  test('an old #/plan trip link selects the trip under its routes’ new ids', () => {
    const { trip } = (parseRoute('#/plan?to=stop:d&trip=r1%3Er2') as { params: { trip: string } }).params;
    expect(currentTripKey(data, trip)).toBe('1-a-d>r2');
  });

  test('ids nothing has stay unknown, and current ids stay themselves', () => {
    expect(currentId(data, 'stop', 'nowhere')).toBeUndefined();
    expect(currentId(data, 'stop', 'a')).toBe('a');
    expect(currentId(data, 'route', 'talapady')).toBeUndefined();
  });

  test('recents saved under an old and a new id of one stop show once, under the new id; unknown ones are kept', () => {
    const saved: Recent[] = [
      { kind: 'stop', id: 'talapadi', label: 'Talapady' },
      { kind: 'stop', id: 'talapady', label: 'Talapady' },
      { kind: 'place', id: '0', label: 'Kadri Park' },
      { kind: 'stop', id: 'gone', label: 'Gone' },
    ];
    expect(withCurrentIds(data, saved).map((r) => `${r.kind}:${r.id}`)).toEqual(['stop:talapadi', 'place:kadri-park', 'stop:gone']);
  });
});

describe('fetchDataOnce', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('fetches each data file once, and again after a failure (offline before the first cache)', async () => {
    const fetch = vi.fn(async (url: string) => (url.endsWith('bad.json') ? new Response('', { status: 503 }) : Response.json({ url })));
    vi.stubGlobal('fetch', fetch);
    expect(await fetchDataOnce('good.json')).toEqual({ url: '/data/good.json' });
    await fetchDataOnce('good.json');
    expect(fetch).toHaveBeenCalledTimes(1);

    await expect(fetchDataOnce('bad.json')).rejects.toThrow('bad.json: 503');
    await expect(fetchDataOnce('bad.json')).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('hasRef: a saved item is in a list when kind and id match', () => {
  const list = [{ kind: 'stop', id: 'a' }, { kind: 'route', id: '17' }];

  test('same kind and id is in the list', () => {
    expect(hasRef(list, { kind: 'stop', id: 'a' })).toBe(true);
  });

  test('the same id under another kind is not', () => {
    expect(hasRef(list, { kind: 'place', id: 'a' })).toBe(false);
    expect(hasRef([], { kind: 'stop', id: 'a' })).toBe(false);
  });
});
