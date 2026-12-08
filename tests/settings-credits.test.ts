import type { ComponentChildren, VNode } from 'preact';
import { afterEach, expect, test } from 'vitest';
import { setLang, type Lang } from '../src/i18n/t';
import { Credits } from '../src/screens/Settings';

type Node = VNode<{ children?: ComponentChildren; href?: string }>;
const nodes = (n: ComponentChildren): Node[] => {
  if (Array.isArray(n)) return n.flatMap(nodes);
  if (!n || typeof n !== 'object') return [];
  const v = n as Node;
  return [v, ...nodes(v.props.children)];
};
const text = (n: ComponentChildren): string =>
  Array.isArray(n) ? n.map(text).join('') : n && typeof n === 'object' ? text((n as Node).props.children) : n == null || typeof n === 'boolean' ? '' : String(n);

afterEach(() => setLang('en'));

test.each(['en', 'kn', 'hi'] as Lang[])('Settings credits MangaluruBus, Wikipedia and Mangalore-Bus-Routes, and links to mangaluru-bus.in (%s)', (lang) => {
  setLang(lang);
  const all = nodes(Credits());
  const routes = all.filter((n) => n.type === 'p').map((n) => text(n.props.children)).find((s) => s.includes('MangaluruBus (mangaluru-bus.in)'));
  expect(routes).toMatch(/Wikipedia .*\(CC BY-SA 4\.0\), Mangalore-Bus-Routes \(MIT\)$/);
  const link = all.find((n) => n.type === 'a' && n.props.href === 'https://mangaluru-bus.in/');
  expect(text(link?.props.children)).toContain('MangaluruBus');
});
