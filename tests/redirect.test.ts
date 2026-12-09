import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(`redirect/${path}`, 'utf8');
const stub: { URL: typeof URL; moved?: (href: string) => string } = { URL };
runInNewContext(read('moved.js'), stub);
const SITE = 'https://2002bishwajeet.github.io';

test.each([
  ['/kudla-bus/', '/mangalore-bus/'],
  ['/kudla-bus', '/mangalore-bus'],
  ['/kudla-bus/#/route/15', '/mangalore-bus/#/route/15'],
  ['/kudla-bus/index.html?utm=x#/plan?to=Hampankatta', '/mangalore-bus/index.html?utm=x#/plan?to=Hampankatta'],
])('%s moves to %s (#207)', (from, to) => {
  expect(stub.moved!(SITE + from)).toBe(SITE + to);
});

test('both stub pages redirect with and without scripts (#207)', () => {
  const page = read('index.html');
  expect(read('404.html')).toBe(page);
  expect(page).toContain('<script src="/kudla-bus/moved.js"></script>');
  expect(page).toContain('<noscript><meta http-equiv="refresh" content="0; url=/mangalore-bus/" /></noscript>');
  expect(page).toContain('<a href="/mangalore-bus/">');
});
