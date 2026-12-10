import { readFileSync } from 'node:fs';
import type { HtmlTagDescriptor, IndexHtmlTransformHook, Plugin } from 'vite';
import { expect, test } from 'vitest';
import config, { beacon } from '../vite.config';
import { buildPages } from '../scripts/pages/pages';
import type { Network } from '../src/types';

const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js';

const tags = (plugin: Plugin) => (plugin.transformIndexHtml as IndexHtmlTransformHook).call({} as never, '', {} as never) as HtmlTagDescriptor[];

test('with a token, index.html gets exactly one deferred Cloudflare beacon carrying it (#281)', () => {
  expect(tags(beacon('test'))).toEqual([
    { tag: 'script', attrs: { defer: true, src: BEACON, 'data-cf-beacon': '{"token":"test"}' }, injectTo: 'body' },
  ]);
});

test('without a token, there is no beacon (#281)', () => {
  expect(tags(beacon(undefined))).toEqual([]);
  expect(tags(beacon(''))).toEqual([]);
});

test('the build uses the beacon plugin, only for index.html, never the generated search pages (#281)', () => {
  const plugin = config.plugins?.flat().find((p) => p && typeof p === 'object' && 'name' in p && p.name === 'cf-beacon') as Plugin;
  expect(plugin.apply).toBe('build');
  const network: Network = JSON.parse(readFileSync('public/data/network.json', 'utf8'));
  for (const [path, html] of buildPages(network, 'https://mangalorebus.in/')) expect(html, path).not.toContain('cloudflareinsights');
});
