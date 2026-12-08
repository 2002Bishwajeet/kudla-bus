import type { ComponentChildren, VNode } from 'preact';
import { afterEach, describe, expect, test } from 'vitest';
import { setLang } from '../src/i18n/t';
import { BrandMark } from '../src/ui/BrandMark';
import { EmptyState } from '../src/ui/EmptyState';
import { Check, OpenInNew } from '../src/ui/icons';
import { FindInMaps, MapsIconLink, MapsLink } from '../src/ui/MapsLink';
import { OperatorBadge } from '../src/ui/OperatorBadge';
import { OperatorFilter } from '../src/ui/OperatorFilter';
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

afterEach(() => setLang('en'));

describe('RoutePlate', () => {
  test('draws the number and names it as a bus', () => {
    const plate = RoutePlate({ number: '37A' }) as Node;
    expect(plate.props.class).toBe('plate');
    expect(plate.props.role).toBe('img');
    expect(plate.props['aria-label']).toBe('Bus 37A');
    expect(plate.props.children).toBe('37A');
  });

  test('large size for trip cards', () => {
    expect((RoutePlate({ number: '2', size: 'large' }) as Node).props.class).toBe('plate plate-large');
  });

  test('label follows the language, number stays as printed', () => {
    setLang('kn');
    expect((RoutePlate({ number: '45F' }) as Node).props['aria-label']).toBe('ಬಸ್ 45F');
    setLang('hi');
    expect((RoutePlate({ number: '45F' }) as Node).props['aria-label']).toBe('बस 45F');
  });
});

test('BrandMark reads as the app name, the KB plate is decoration', () => {
  const mark = BrandMark() as Node;
  expect(spoken(mark)).toBe('Kudla Bus');
  expect(children(mark)[0].props).toMatchObject({ class: 'plate brand-plate', 'aria-hidden': 'true', children: 'KB' });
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
  });

  test('a route title is its plate', () => {
    const [bar] = children(TopArea({ title: RoutePlate({ number: '37A', size: 'large' }) }) as Node);
    expect(spoken(children(bar)[1])).toBe('Bus 37A');
  });

  test('search and chips go in the yellow field under the bar', () => {
    const [, field] = children(TopArea({ title: BrandMark(), children: 'search' }) as Node);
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

test('FindInMaps names the search for an approximate stop by its name, where the plain link says "Open in Maps" (#101)', () => {
  const stop = { id: 'kadri', name: { en: 'Kadri Temple' }, lat: 12.88, lon: 74.86, aliases: [], approx: true as const };
  const find = FindInMaps({ stop, name: 'Kadri Temple' }) as Node;
  expect(find.props).toMatchObject({
    class: 'btn-text',
    href: 'https://www.google.com/maps/search/?api=1&query=Kadri+Temple+bus+stop+Mangaluru',
    target: '_blank',
    'aria-label': 'Find it in Google Maps: Kadri Temple',
  });
  const label = (link: Node) => spoken(link.props.children as ComponentChildren);
  expect(label(find)).toBe('Find it in Google Maps');
  expect(label(MapsLink({ stop, name: 'Kadri Temple', mode: 'place' }) as Node)).toBe('Open in Maps');
});

test('Maps text links lead with the open-in-new icon (#133)', () => {
  const stop = { id: 'kadri', name: { en: 'Kadri Temple' }, lat: 12.88, lon: 74.86, aliases: [] };
  const link = MapsLink({ stop, name: 'Kadri Temple', mode: 'directions' }) as Node;
  expect(children(children(link)[0])[0].type).toBe(OpenInNew);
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
