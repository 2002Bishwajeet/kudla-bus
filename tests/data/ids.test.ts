import { describe, expect, test } from 'vitest';
import { keptIds, keptRouteIds, movedIds, record, routeSuccessors, successors, type IdChange } from '../../scripts/data/ids';
import type { Route } from '../../src/types';

const stop = (from: string, to: string): IdChange => ({ kind: 'stop', from, to });
const route = (id: string, number: string, stopIds: string[]) => ({ id, number, stopIds }) as Route;

describe('movedIds', () => {
  test('follows later moves to the id in use now', () => {
    expect(movedIds([stop('a', 'b'), stop('b', 'c')], 'stop', new Set(['c']))).toEqual({ a: 'c', b: 'c' });
  });

  test('takes the latest move of an id', () => {
    expect(movedIds([stop('a', 'gone'), stop('a', 'c')], 'stop', new Set(['c']))).toEqual({ a: 'c' });
  });

  test('leaves out an id in use again, one that leads nowhere, and a loop', () => {
    expect(movedIds([stop('c', 'x'), stop('d', 'gone'), stop('p', 'q'), stop('q', 'p')], 'stop', new Set(['c', 'x']))).toEqual({});
  });

  test('keeps stops, places and routes apart', () => {
    const history: IdChange[] = [stop('a', 'b'), { kind: 'route', from: 'r', to: 'b' }];
    expect(movedIds(history, 'stop', new Set(['b']))).toEqual({ a: 'b' });
    expect(movedIds(history, 'place', new Set(['b']))).toEqual({});
  });
});

describe('record', () => {
  test('appends the changes, never drops an entry, and skips a change the history already ends on', () => {
    const history = [stop('a', 'b'), stop('x', 'y')];
    expect(record(history, [stop('x', 'y'), stop('b', 'c'), stop('a', 'd')])).toEqual([...history, stop('b', 'c'), stop('a', 'd')]);
  });
});

describe('keptIds', () => {
  const at = (id: string, lat: number, name: string) => ({ id, lat, lon: 74.84, name });
  const base = (x: { name: string }) => x.name.toLowerCase();

  test('the nearest namesake within 800 m keeps a previous id, nearest pair first, so a newcomer never takes it', () => {
    const [old, newcomer, far] = [at('', 12.861, 'Town Hall'), at('', 12.855, 'Town Hall'), at('', 12.9, 'Bejai')];
    const kept = keptIds([at('town-hall', 12.86, 'Town Hall'), at('bejai', 12.86, 'Bejai')], base, [newcomer, old, far], base);
    expect([...kept]).toEqual([[old, 'town-hall']]);
  });

  test('pairs the new ones `first` holds before nearer others', () => {
    const [onRoute, nearer] = [at('', 12.865, 'Town Hall'), at('', 12.86, 'Town Hall')];
    const kept = keptIds([at('town-hall', 12.86, 'Town Hall')], base, [nearer, onRoute], base, (n) => n === onRoute);
    expect([...kept]).toEqual([[onRoute, 'town-hall']]);
  });
});

describe('keptRouteIds', () => {
  const base = () => '60-a-j';
  const ten = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

  test('a route keeps the id of the likest previous one on the same route, and only an id that still fits its base', () => {
    const [longer, same] = [route('', '60', [...ten.slice(0, 9), 'k', 'j']), route('', '60', ten)];
    const kept = keptRouteIds([route('60', '60', ten), route('60-a-j', '60', ten)], [longer, same], base, (id) => id);
    expect([...kept]).toEqual([[same, '60-a-j']]);
  });

  test('namesakes on the same stops keep their suffixes in the order they come', () => {
    const [first, second] = [route('', '60', ['a', 'j']), route('', '60', ['a', 'j'])];
    const kept = keptRouteIds([route('60-a-j-2', '60', ['a', 'j']), route('60-a-j', '60', ['a', 'j'])], [first, second], base, (id) => id);
    expect([...kept]).toEqual([
      [first, '60-a-j'],
      [second, '60-a-j-2'],
    ]);
  });
});

describe('successors', () => {
  const at = (id: string, lat: number, name: string) => ({ id, lat, lon: 74.84, name });
  const names = (x: { name: string }) => [x.name];

  test('a gone id goes to the nearest new namesake within 800 m, ignoring case and punctuation', () => {
    const after = [at('a-far', 12.865, 'St. Agnes'), at('a-near', 12.861, 'st agnes'), at('b', 12.86, 'Bejai')];
    expect(successors('place', [at('0', 12.86, 'St Agnes')], after, names)).toEqual([{ kind: 'place', from: '0', to: 'a-near' }]);
  });

  test('no change for an id still in use, nor for a namesake farther than 800 m', () => {
    expect(successors('stop', [at('a', 12.86, 'Bejai'), at('b', 12.86, 'Kadri')], [at('a', 12.9, 'Bejai'), at('b2', 12.87, 'Kadri')], names)).toEqual([]);
  });
});

describe('routeSuccessors', () => {
  test('a gone route goes to the route with its number and ends, through the stops’ new ids', () => {
    const before = [route('45c', '45C', ['bank', 'urwa', 'kai'])];
    const after = [route('45c-bondel-kai', '45C', ['bondel', 'kai']), route('45c-bank2-kai', '45C', ['kai', 'bank2'])];
    expect(routeSuccessors(before, after, (id) => (id === 'bank' ? 'bank2' : id))).toEqual([{ kind: 'route', from: '45c', to: '45c-bank2-kai' }]);
  });

  test('a bare number that becomes shared goes to the likest route with its number and ends, not the first', () => {
    const before = [route('60', '60', ['bondel', 'surathkal', 'kai'])];
    const after = [route('60-bondel-kai', '60', ['bondel', 'abbey', 'kai']), route('60-bondel-kai-2', '60', ['bondel', 'surathkal', 'kai'])];
    expect(routeSuccessors(before, after, (id) => id)).toEqual([{ kind: 'route', from: '60', to: '60-bondel-kai-2' }]);
  });

  test('else to a renumbering of it: the same ends and at least 70% of its stops in order', () => {
    const before = [route('9', '9', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])];
    const renumbered = (stopIds: string[]) => routeSuccessors(before, [route('8', '8', stopIds)], (id) => id);
    expect(renumbered(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'x', 'y', 'j'])).toEqual([{ kind: 'route', from: '9', to: '8' }]);
    expect(renumbered(['a', 'b', 'c', 'd', 'e', 'w', 'x', 'y', 'z', 'j'])).toEqual([]);
  });
});
