import type { ComponentChildren, VNode } from 'preact';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { loadLang, setLang } from '../src/i18n/t';
import type { MapsMode } from '../src/maps-link';
import { BrandMark } from '../src/ui/BrandMark';
import { EmptyState } from '../src/ui/EmptyState';
import { Check, OpenInNew } from '../src/ui/icons';
import { MapsIconLink, MapsLink } from '../src/ui/MapsLink';
import { OperatorBadge } from '../src/ui/OperatorBadge';
import { OperatorFilter as Filter } from '../src/ui/OperatorFilter';
import { Phrase } from '../src/ui/Phrase';
import { RideStop, RideStrip } from '../src/ui/RideStrip';
import { RoutePlate } from '../src/ui/RoutePlate';
import { TopArea } from '../src/ui/TopArea';

type Node = VNode<Record<string, unknown>>;

function spoken(node: ComponentChildren): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(spoken).join('');
  const v = node as Node;
  if (typeof v.type === 'function') return spoken((v.type as (p: unknown) => ComponentChildren)(v.props));
  if (v.props['aria-hidden']) return '';
  if (typeof v.props['aria-label'] === 'string') return v.props['aria-label'];
  return spoken(v.props.children as ComponentChildren);
}

const children = (v: Node) => ([] as ComponentChildren[]).concat(v.props.children as ComponentChildren) as Node[];

beforeAll(() => Promise.all([loadLang('kn'), loadLang('hi')]));
afterEach(() => setLang('en'));

describe('RoutePlate', () => {
  test('draws the number and names it as a bus', () => {
    const plate = RoutePlate({ number: '37A' }) as Node;
    expect(plate.props.class).toBe('plate');
    expect(plate.props.role).toBe('img');
    expect(plate.props['aria-label']).toBe('Bus 37A');
    expect(plate.props.children).toBe('37A');
  });

  test('large size for trip cards, small inside a chip', () => {
    expect((RoutePlate({ number: '2', size: 'large' }) as Node).props.class).toBe('plate plate-large');
    expect((RoutePlate({ number: '2', size: 'small' }) as Node).props.class).toBe('plate plate-small');
  });

  test('an outline plate, named unconfirmed, for a route only old lists give (#305)', () => {
    const plate = RoutePlate({ number: '7', unconfirmed: true }) as Node;
    expect(plate.props.class).toBe('plate plate-unconfirmed');
    expect(plate.props['aria-label']).toBe('Bus 7, unconfirmed');
  });

  test('label follows the language, number stays as printed', () => {
    setLang('kn');
    expect((RoutePlate({ number: '45F' }) as Node).props['aria-label']).toBe('ಬಸ್ 45F');
    setLang('hi');
    expect((RoutePlate({ number: '45F' }) as Node).props['aria-label']).toBe('बस 45F');
  });
});

test('BrandMark reads as the app name; the plate is a decorative bus glyph with no letters (#195)', () => {
  const mark = BrandMark() as Node;
  expect(spoken(mark)).toBe('Mangalore Bus');
  const plate = children(mark)[0];
  expect(plate.props).toMatchObject({ class: 'plate brand-plate', 'aria-hidden': 'true' });
  const glyph = plate.props.children as Node;
  expect(glyph.type).toBe('svg');
  expect(children(glyph).map((c) => c.type)).toEqual(['path']);
});

describe('TopArea', () => {
  test('one heading, the actions either side of it', () => {
    const [bar, field] = children(TopArea({ start: 'back', title: 'Settings', end: 'gear' }) as Node);
    expect(bar.type).toBe('header');
    const [start, heading, end] = children(bar);
    expect([start, end]).toEqual(['back', 'gear']);
    expect(heading.type).toBe('h1');
    expect(spoken(heading)).toBe('Settings');
    expect(field).toBeFalsy();
    expect(bar.props.class).toBe('top-area top-area-edge');
  });

  test('a route title is its plate', () => {
    const [bar] = children(TopArea({ title: RoutePlate({ number: '37A', size: 'large' }) }) as Node);
    expect(spoken(children(bar)[1])).toBe('Bus 37A');
  });

  test('search and chips go in the yellow field under the bar', () => {
    const [bar, field] = children(TopArea({ title: BrandMark(), children: 'search' }) as Node);
    expect(bar.props.class, 'the field, not the bar, ends in the tile scallops (#195)').toBe('top-area');
    expect(field.props).toMatchObject({ class: 'top-field', children: 'search' });
  });
});

describe('RideStrip', () => {
  test('an ordered list of stops', () => {
    const strip = RideStrip({ children: 'stops' }) as Node;
    expect(strip.type).toBe('ol');
    expect(strip.props.class).toBe('ride-strip');
  });

  test.each([
    [undefined, 'ride-stop'],
    ['walk', 'ride-stop ride-walk'],
    ['passed', 'ride-stop ride-passed'],
    ['off', 'ride-stop ride-off'],
  ] as const)('kind %s → %s', (kind, cls) => {
    const stop = RideStop({ kind, children: 'Service Bus Stand' }) as Node;
    expect(stop.type).toBe('li');
    expect(stop.props.class).toBe(cls);
  });

  test('the right column holds metres, a time or a stop count', () => {
    const [label, aside] = children(RideStop({ kind: 'off', aside: '18 stops', children: 'Get off at Kaikamba' }) as Node);
    expect(spoken(label)).toBe('Get off at Kaikamba');
    expect(aside.props).toMatchObject({ class: 'ride-aside', children: '18 stops' });
  });

  test('no right column when there is nothing to show', () => {
    expect(children(RideStop({ children: 'Hampankatta' }) as Node)[1]).toBeFalsy();
  });
});

describe('OperatorFilter', () => {
  const OperatorFilter = (props: Parameters<typeof Filter>[0]) => {
    const group = Filter(props) as Node;
    return (group.type as (p: unknown) => Node)(group.props);
  };
  const radios = (group: Node) => children(children(group)[1]).map((label) => children(label));

  test('a named group of three radios, the chosen one checked', () => {
    const group = OperatorFilter({ value: 'private', onChange: () => {} }) as Node;
    expect(group.type).toBe('fieldset');
    const [legend] = children(group);
    expect(legend.props).toMatchObject({ class: 'visually-hidden', children: 'Buses to show' });
    const options = radios(group);
    expect(options.map(([, text]) => spoken(text))).toEqual(['All buses', 'Private', 'KSRTC']);
    expect(options.map(([input]) => input.props.type)).toEqual(['radio', 'radio', 'radio']);
    expect(new Set(options.map(([input]) => input.props.name)).size).toBe(1);
    expect(options.map(([input]) => input.props.checked)).toEqual([false, true, false]);
  });

  test('only the chosen chip carries the check mark', () => {
    const group = OperatorFilter({ value: 'ksrtc', onChange: () => {} }) as Node;
    const checked = radios(group).map(([, chip]) => children(chip).some((c) => !!c && c.type === Check));
    expect(checked).toEqual([false, false, true]);
  });

  test('picking an option reports it', () => {
    const picked: string[] = [];
    const group = OperatorFilter({ value: 'all', onChange: (v) => picked.push(v) }) as Node;
    radios(group).forEach(([input]) => (input.props.onChange as () => void)());
    expect(picked).toEqual(['all', 'private', 'ksrtc']);
  });

  test('Settings shows the label as a list header', () => {
    const [legend] = children(OperatorFilter({ value: 'all', onChange: () => {}, showLabel: true }) as Node);
    expect(legend.props.class).toBe('list-header');
  });
});

test('MapsLink in place mode says "Find it in Google Maps" for an approximate stop and "Open in Maps" for an exact one (#116)', () => {
  const exact = { id: 'kadri', name: { en: 'Kadri Temple' }, lat: 12.88, lon: 74.86, aliases: [] };
  const link = (mode: MapsMode, approx?: true) => MapsLink({ stop: { ...exact, approx }, name: 'Kadri Temple', mode }) as Node;
  expect(link('place', true).props).toMatchObject({
    class: 'btn-text',
    href: 'https://www.google.com/maps/search/?api=1&query=Kadri+Temple+bus+stop+Mangaluru',
    target: '_blank',
    'aria-label': 'Find it in Google Maps: Kadri Temple',
  });
  const label = (l: Node) => spoken(l.props.children as ComponentChildren);
  expect(label(link('place', true))).toBe('Find it in Google Maps');
  expect(link('place').props['aria-label']).toBe('Open in Maps: Kadri Temple');
  expect(label(link('place'))).toBe('Open in Maps');
  expect(label(link('directions', true))).toBe('Directions');
});

test('MapsLink label override gives Walk there with the walking directions URL (#185)', () => {
  const stop = { id: 'kadri', name: { en: 'Kadri Temple' }, lat: 12.88, lon: 74.86, aliases: [] };
  const link = MapsLink({ stop, name: 'Kadri Temple', mode: 'directions', label: 'maps.walk' }) as Node;
  expect(link.props).toMatchObject({
    href: 'https://www.google.com/maps/dir/?api=1&destination=12.880000,74.860000&travelmode=walking',
    target: '_blank',
    rel: 'noopener',
    'aria-label': 'Walk there: Kadri Temple',
  });
});

test('Maps text links lead with the open-in-new icon (#133)', () => {
  const stop = { id: 'kadri', name: { en: 'Kadri Temple' }, lat: 12.88, lon: 74.86, aliases: [] };
  const link = MapsLink({ stop, name: 'Kadri Temple', mode: 'directions' }) as Node;
  expect(children(link)[0].type).toBe(OpenInNew);
});

test("the route list's maps icon is open-in-new, not the Nearby tab's paper plane (#136)", () => {
  const stop = { id: 'kadri', name: { en: 'Kadri Temple' }, lat: 12.88, lon: 74.86, aliases: [] };
  const link = MapsIconLink({ stop, name: 'Kadri Temple' }) as Node;
  expect(link.props.class).toBe('icon-btn');
  expect(children(link)[0].type).toBe(OpenInNew);
  expect(spoken(link.props.children as ComponentChildren)).toBe('');
});

test('the route list\'s maps icon says "Find it in Google Maps" for an approximate stop and "Open in Maps" for an exact one', () => {
  const exact = { id: 'kadri', name: { en: 'Kadri Temple' }, lat: 12.88, lon: 74.86, aliases: [] };
  const label = (approx?: true) => (MapsIconLink({ stop: { ...exact, approx }, name: 'Kadri Temple' }) as Node).props['aria-label'];
  expect(label(true)).toBe('Find it in Google Maps: Kadri Temple');
  expect(label()).toBe('Open in Maps: Kadri Temple');
});

describe('EmptyState', () => {
  test('one line and one button inside a card', () => {
    const calls: string[] = [];
    const card = EmptyState({ message: 'No buses', action: 'Retry', onAction: () => calls.push('retry') }) as Node;
    expect(card.props.class).toBe('card empty');
    const [line, button] = children(card);
    expect(line.type).toBe('p');
    expect(line.props.role).toBeUndefined();
    expect(spoken(line)).toBe('No buses');
    expect(button.type).toBe('button');
    expect(button.props).toMatchObject({ class: 'btn', type: 'button' });
    expect(spoken(button)).toBe('Retry');
    (button.props.onClick as () => void)();
    expect(calls).toEqual(['retry']);
  });

  test('the action can be a link', () => {
    const [, link] = children(EmptyState({ message: 'No trip', action: 'Plan a trip', href: '#/plan' }) as Node);
    expect(link.type).toBe('a');
    expect(link.props).toMatchObject({ class: 'btn', href: '#/plan' });
    expect(spoken(link)).toBe('Plan a trip');
  });

  test('announces the line when asked', () => {
    const [line] = children(EmptyState({ message: 'Pick a stop', action: 'Search', onAction: () => {}, status: true }) as Node);
    expect(line.props.role).toBe('status');
  });
});

test("OperatorBadge names the operator in the reader's language", () => {
  const badge = OperatorBadge({ operator: 'ksrtc' }) as Node;
  expect(badge.props.class).toBe('badge badge-ksrtc');
  expect(spoken(badge)).toBe('KSRTC');
});

test('Phrase puts its child where the slot sits in the translated text (#134)', () => {
  const plate = RoutePlate({ number: '37A' });
  expect(spoken(Phrase({ text: 'Go to Hampankatta and board {route}', slot: 'route', children: plate }))).toBe('Go to Hampankatta and board Bus 37A');
  expect(spoken(Phrase({ text: '{route} first', slot: 'route', children: plate }))).toBe('Bus 37A first');
});
