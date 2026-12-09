import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openSheet } from '../src/ui/openSheet';

const roots = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock('preact', async (actual) => ({
  ...(await actual<typeof import('preact')>()),
  render: (tree: unknown, host: unknown) => roots.set(host, tree),
}));

const body = new Set<object>();
const routeChange = new EventTarget();

beforeEach(() => {
  roots.clear();
  body.clear();
  vi.stubGlobal('document', {
    body: { appendChild: (el: object) => (body.add(el), el) },
    createElement: () => {
      const el = { remove: () => body.delete(el) };
      return el;
    },
  });
  vi.stubGlobal('addEventListener', routeChange.addEventListener.bind(routeChange));
  vi.stubGlobal('removeEventListener', routeChange.removeEventListener.bind(routeChange));
});
afterEach(() => vi.unstubAllGlobals());

test('a sheet renders in its own host under body, and closing it unmounts and removes that host (#262)', () => {
  let close = () => {};
  openSheet((c) => ((close = c), h('dialog', null)));
  const [[host, sheet]] = roots;
  expect([...body]).toEqual([host]);
  expect((sheet as { type: string }).type).toBe('dialog');

  close();
  expect(roots.get(host)).toBeNull();
  expect(body.size).toBe(0);
});

test('a second open while a sheet is up does nothing, so a double tap shows one sheet; once closed, it opens again (#262)', () => {
  let close = () => {};
  openSheet((c) => ((close = c), h('dialog', null)));
  openSheet(() => h('dialog', null));
  expect(body.size).toBe(1);
  expect(roots.size).toBe(1);

  close();
  openSheet(() => h('dialog', null));
  expect(body.size).toBe(1);
  routeChange.dispatchEvent(new Event('hashchange'));
});

test('a route change closes the open sheet, as leaving its screen would, and only once (#262)', () => {
  openSheet(() => h('dialog', null));
  const [host] = body;
  routeChange.dispatchEvent(new Event('hashchange'));
  expect(body.size).toBe(0);
  expect([...roots]).toEqual([[host, null]]);

  openSheet(() => h('dialog', null));
  const [next] = body;
  roots.clear();
  routeChange.dispatchEvent(new Event('hashchange'));
  routeChange.dispatchEvent(new Event('hashchange'));
  expect([...roots]).toEqual([[next, null]]);
});
