import type { ComponentChildren } from 'preact';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import { setLang } from '../src/i18n/t';
import type { TripOption } from '../src/routing/plan';
import type { Ride } from '../src/trip';
import { TripStops } from '../src/screens/TripStops';
import { RideStop } from '../src/ui/RideStrip';
import { BoardDirection } from '../src/ui/TripCard';
import { toyNetwork } from './fixtures/toy-network';
import { nodes, type Node } from './helpers/vnodes';

vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T,>(init: T) => [init, () => {}],
}));

beforeAll(() => setLang('en'));

const data = indexNetwork(toyNetwork);
const ride = (routeId: string, stopIds: string[]) =>
  ({ kind: 'ride', routeId, boardStopId: stopIds[0], alightStopId: stopIds[stopIds.length - 1], stopIds, stops: stopIds.length - 1 }) as const;
const twoBuses: TripOption = { legs: [ride('r1', ['a', 'b', 'c']), ride('r2', ['c', 'e', 'f'])], changes: 1, walkMetres: 0, scoreMin: 20 };

const text = (node: ComponentChildren): string =>
  typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text((node as Node).props.children) : '';

function rows(gone?: number) {
  const strip = TripStops({ option: twoBuses, gone, data }) as Node;
  return nodes(strip)
    .filter((n) => n.type === (RideStop as unknown) && n.props.kind !== 'passed')
    .map((n) => {
      const [body] = [n.props.children].flat() as (Node | string)[];
      return { text: text(body), bold: typeof body === 'object' && body.type === 'strong', aside: n.props.aside, current: !!n.props.current };
    });
}

describe('TripStops', () => {
  it('while planning, lists every stop of every ride with boarding, changing and getting off in bold, and no progress (#213)', () => {
    expect(rows()).toEqual([
      { text: 'Board at Stop A', bold: true, aside: undefined, current: false },
      { text: 'Stop B', bold: false, aside: undefined, current: false },
      { text: 'Change at Stop C', bold: true, aside: undefined, current: false },
      { text: 'Board at Stop C', bold: true, aside: undefined, current: false },
      { text: 'Stop E', bold: false, aside: undefined, current: false },
      { text: 'Get off at Stop F', bold: true, aside: undefined, current: false },
    ]);
  });

  it('on a trip, marks the next stop and leaves later boardings plain', () => {
    const [next, , change, board] = rows(0);
    expect(next).toEqual({ text: 'Board at Stop A', bold: true, aside: 'next', current: true });
    expect(change.bold).toBe(true);
    expect(board).toEqual({ text: 'Board at Stop C', bold: false, aside: undefined, current: false });
  });

  it('on a trip, says which way each bus goes under the board stops still ahead, and not while planning (#297)', () => {
    const boards = (gone?: number) =>
      nodes(TripStops({ option: twoBuses, gone, data }) as Node)
        .filter((n) => n.type === (BoardDirection as unknown))
        .map((n) => (n.props.ride as Ride).boardStopId);
    expect(boards()).toEqual([]);
    expect(boards(0)).toEqual(['a', 'c']);
    expect(boards(1)).toEqual(['c']);
  });
});
