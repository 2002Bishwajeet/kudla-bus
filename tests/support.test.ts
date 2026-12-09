import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { ComponentChildren } from 'preact';
import { afterEach, expect, test, vi } from 'vitest';
import en from '../src/i18n/support/en.json';
import hi from '../src/i18n/support/hi.json';
import kn from '../src/i18n/support/kn.json';
import { Support } from '../src/screens/Support';
import { UPI_ID, UPI_LINK, UPI_QR } from '../src/support';
import { dismiss, queued } from '../src/ui/Snackbar';
import { nodes, type Node } from './helpers/vnodes';

const text = (n: ComponentChildren): string =>
  Array.isArray(n) ? n.map(text).join('') : n && typeof n === 'object' ? text((n as Node).props.children) : n == null || typeof n === 'boolean' ? '' : String(n);

const pointer = (coarse: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' && coarse }));
const render = (wide: boolean) => nodes(Support({ wide, heading: 'h3' }));
const byType = (all: Node[], type: string) => all.filter((n) => n.type === type);

afterEach(() => {
  vi.unstubAllGlobals();
  queued().forEach((i) => dismiss(i.id));
});

const clickCopy = () => {
  const copy = byType(render(false), 'button').find((b) => text(b.props.children) === en['support.copy']);
  return (copy?.props.onClick as () => Promise<void>)();
};
const snackbars = () => queued().map((i) => i.message);

test('the support strings have the same keys in every language (#239)', () => {
  expect(Object.keys(kn).sort()).toEqual(Object.keys(en).sort());
  expect(Object.keys(hi).sort()).toEqual(Object.keys(en).sort());
});

test('the deep link pays the UPI ID with no amount (#239)', () => {
  expect(UPI_LINK).toBe('upi://pay?pa=bishwajeet.techmaster@okhdfcbank&pn=Mangalore%20Bus&cu=INR&tn=Support%20Mangalore%20Bus');
  expect(UPI_LINK).toContain(`pa=${UPI_ID}&`);
  expect(UPI_LINK).not.toContain('am=');
});

test('the committed QR is exactly what the script generates from the deep link: one path, dark on white (#239)', () => {
  const svg = readFileSync(`public/${UPI_QR}`, 'utf8');
  expect(execFileSync('node_modules/.bin/tsx', ['scripts/gen-upi-qr.mjs', '--stdout'], { encoding: 'utf8' })).toBe(svg);
  expect(svg.match(/<path/g)).toHaveLength(1);
  expect(svg).toMatch(/<rect [^>]*fill="#fff"/);
  expect(svg).not.toMatch(/<path [^>]*fill=/);
});

test('on a phone, Support with UPI opens the deep link and Copy copies the UPI ID (#239)', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const all = render(false);
  const upi = byType(all, 'a').find((a) => a.props.href === UPI_LINK);
  expect(text(upi?.props.children)).toBe(en['support.upi']);
  expect(byType(all, 'img')).toEqual([]);
  expect(text(all.find((n) => n.props.class === 'list-note support-id'))).toContain(UPI_ID);
  await clickCopy();
  expect(writeText).toHaveBeenCalledWith(UPI_ID);
  expect(snackbars()).toEqual(['support.copied']);
});

test('when the clipboard refuses, Copy says so instead of failing silently (#239)', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) } });
  await clickCopy();
  expect(snackbars()).toEqual(['support.copyFailed']);
});

test('without a clipboard (insecure context), Copy says it could not copy (#239)', async () => {
  vi.stubGlobal('navigator', {});
  await clickCopy();
  expect(snackbars()).toEqual(['support.copyFailed']);
});

test('a wide touch screen still gets the button, not the QR (#239)', () => {
  pointer(true);
  const all = render(true);
  expect(byType(all, 'img')).toEqual([]);
  expect(byType(all, 'a').some((a) => a.props.href === UPI_LINK)).toBe(true);
});

test('on a wide screen with a mouse, the QR shows at 180 px with its caption instead of the button (#239)', () => {
  pointer(false);
  const all = render(true);
  const [img] = byType(all, 'img');
  expect(img.props).toMatchObject({ src: `/${UPI_QR}`, width: 180, height: 180, alt: en['support.qr'] });
  expect(byType(all, 'p').map(text)).toContain(en['support.scan']);
  expect(byType(all, 'a').some((a) => a.props.href === UPI_LINK)).toBe(false);
});

test('Support links to GitHub Sponsors and Buy Me a Coffee in a new tab (#239)', () => {
  const links = byType(render(false), 'a').filter((a) => a.props.target === '_blank');
  expect(links.map((a) => [a.props.href, text(a.props.children)])).toEqual([
    ['https://github.com/sponsors/2002Bishwajeet', en['support.sponsor']],
    ['https://buymeacoffee.com/biswa20p', en['support.coffee']],
  ]);
});
