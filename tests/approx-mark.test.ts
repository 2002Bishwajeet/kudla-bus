import type { ComponentChildren, FunctionComponent } from 'preact';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import { setLang } from '../src/i18n/t';
import type { TripOption } from '../src/routing/plan';
import { HereReport } from '../src/screens/HereReport';
import { TripStops } from '../src/screens/TripStops';
import { ApproxMark } from '../src/ui/ApproxMark';
import { TripCard } from '../src/ui/TripCard';
import { toyNetwork } from './fixtures/toy-network';
import { nodes, type Node } from './helpers/vnodes';

let open = false;
const deliver = vi.fn();

vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T,>(init: T) => [typeof init === 'boolean' ? open : init, () => {}],
  useId: () => 'id',
  useRef: () => ({ current: null }),
  useEffect: () => {},
}));
vi.mock('../src/location', async (actual) => ({
  ...(await actual<typeof import('../src/location')>()),
  useLocation: () => ({ status: 'fresh', fix: { lat: 12.85, lon: 74.83, accuracy: 9 }, request: () => {} }),
}));
vi.mock('../src/report-queue', async (actual) => ({
  ...(await actual<typeof import('../src/report-queue')>()),
  REPORTS_URL: 'https://reports.test/reports',
  firstStopMark: () => false,
  clientId: () => 'c-test',
}));
vi.mock('../src/ui/Report', async (actual) => ({
  ...(await actual<typeof import('../src/ui/Report')>()),
  deliver: (report: unknown) => deliver(report),
}));

beforeAll(() => setLang('en'));

const roughly = (...ids: string[]) =>
  indexNetwork({ ...toyNetwork, stops: toyNetwork.stops.map((s) => (ids.includes(s.id) ? { ...s, approx: true as const } : s)) });
const ride = (routeId: string, stopIds: string[]) =>
  ({ kind: 'ride', routeId, boardStopId: stopIds[0], alightStopId: stopIds[stopIds.length - 1], stopIds, stops: stopIds.length - 1 }) as const;
const first = ride('r1', ['a', 'b', 'c']);
const direct: TripOption = { legs: [first], changes: 0, walkMetres: 0, scoreMin: 10 };

/** Renders every component in the tree, as Preact would, down to plain elements. */
function render(tree: ComponentChildren): Node[] {
  return nodes(tree).flatMap((n) => (typeof n.type === 'function' ? [n, ...render((n.type as FunctionComponent)(n.props))] : [n]));
}
const text = (tree: Node[]) => tree.flatMap((n) => [n.props.children].flat()).filter((c) => typeof c === 'string').join(' ');
const markButton = (tree: Node[]) => tree.find((n) => n.type === 'button' && n.props.class === 'btn-text here-btn');

describe('ApproxMark', () => {
  it('says the stop is approximate and offers Mark the real stop', () => {
    open = false;
    const tree = render(ApproxMark({ data: roughly('a'), ride: first, end: 'board' }));
    expect(text(tree)).toContain('Approximate spot: the bus may stop nearby');
    expect(markButton(tree)?.props).toMatchObject({ 'aria-label': 'Mark the real stop: Stop A', 'aria-expanded': false });
    expect(tree.some((n) => n.type === (HereReport as unknown))).toBe(false);
  });

  it('says nothing for a stop on a known bus stop', () => {
    expect(ApproxMark({ data: roughly('c'), ride: first, end: 'board' })).toBeNull();
  });

  it('on a tap, with a location fix, sends a stop mark with the stop, the bus and the next stop', () => {
    open = true;
    deliver.mockClear();
    const tree = render(ApproxMark({ data: roughly('a'), ride: first, end: 'board' }));
    expect(deliver).not.toHaveBeenCalled();
    const send = tree.find((n) => n.type === 'button' && n.props.children === 'Send location')!;
    (send.props.onClick as () => void)();
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'stop-mark', clientId: 'c-test', stopId: 'a', route: 'r1', toward: 'b', lat: 12.85, lon: 74.83, accuracy: 9 }),
    );
  });

  it('heads a get-off mark for the stop the bus goes on to', () => {
    open = true;
    const tree = render(ApproxMark({ data: roughly('c'), ride: first, end: 'alight' }));
    expect(tree.find((n) => n.type === (HereReport as unknown))?.props).toMatchObject({ stopId: 'c', toward: 'd' });
  });
});

describe('approximate stops on a trip and a plan', () => {
  const marks = (tree: ComponentChildren) => nodes(tree).filter((n) => n.type === (ApproxMark as unknown));
  const shown = (tree: ComponentChildren) => text(render(marks(tree)));

  it('the plan detail marks the board and get-off stops, and only the approximate ones say so', () => {
    open = false;
    const card = (data: ReturnType<typeof roughly>) => TripCard({ option: direct, data, fromName: 'Stop A', toName: 'Stop C' });
    expect(marks(card(roughly())).map((n) => n.props.end)).toEqual(['board', 'alight']);
    expect(shown(card(roughly()))).not.toContain('Approximate spot');
    expect(shown(card(roughly('a', 'c')))).toContain('Approximate spot');
  });

  it('the trip stop list offers the mark at the get-off stop only once the rider is near it', () => {
    expect(marks(TripStops({ option: direct, gone: 1, data: roughly('c') }))).toEqual([]);
    const near = marks(TripStops({ option: direct, gone: 1, near: first, data: roughly('c') }));
    expect(near.map((n) => n.props.end)).toEqual(['alight']);
  });
});
