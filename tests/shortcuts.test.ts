import type { VNode } from 'preact';
import { beforeEach, expect, it, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import { spotId } from '../src/geocode';
import { setLang } from '../src/i18n/t';
import { Shortcuts } from '../src/screens/Shortcuts';
import { recents, type Pinned } from '../src/storage';
import { toyNetwork } from './fixtures/toy-network';

type Node = VNode<{ children?: Node | Node[]; number?: string }>;

const data = indexNetwork(toyNetwork);
const spot = (lat: number, lon: number): Pinned => ({ name: 'stale', kind: 'place', id: spotId({ lat, lon }), lat, lon });

const chips = (pins: Pinned[], recent = true) =>
  ((Shortcuts({ data, pins, recent }) as Node).props.children as Node[]).map((li) => {
    const [, text] = ((li.props.children as Node).props.children as Node[]);
    return (text.props.number ?? text.props.children) as string;
  });

beforeEach(() => {
  setLang('en');
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
});

it('labels two pinned spots without a name by their points (#204)', () => {
  expect(chips([spot(12.8707, 74.8475), spot(12.9, 74.86)])).toEqual([
    'Pinned location (12.87070, 74.84750)',
    'Pinned location (12.90000, 74.86000)',
  ]);
});

it('labels a recent spot without a name by its point, and keeps the stored name of a pin the data no longer has', () => {
  recents.add({ kind: 'place', id: spotId({ lat: 12.88, lon: 74.85 }), label: 'Pinned location' });
  recents.add({ kind: 'route', id: 'r1', label: 'old' });
  const gone: Pinned = { name: 'Old stop', kind: 'stop', id: 'gone', lat: 0, lon: 0 };
  expect(chips([gone])).toEqual(['Old stop', '1', 'Pinned location (12.88000, 74.85000)']);
});

it('on a wide screen lists the pins only, since the search view holds the recents (#208)', () => {
  recents.add({ kind: 'route', id: 'r1', label: 'old' });
  const gone: Pinned = { name: 'Old stop', kind: 'stop', id: 'gone', lat: 0, lon: 0 };
  expect(chips([gone], false)).toEqual(['Old stop']);
  expect(Shortcuts({ data, pins: [], recent: false })).toBeNull();
});
