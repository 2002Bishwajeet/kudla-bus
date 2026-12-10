import { afterEach, expect, test, vi } from 'vitest';
import {
  launchProblems,
  layoutProblems,
  screenProbe,
  screenProblem,
  sheetProblems,
  watchScreen,
  type Measured,
  type Seen,
} from '../e2e/ios/checks.ts';

const seen = (top: number, bottom: number, more: Partial<Seen> = {}): Seen => ({
  rect: { top, bottom, left: 0, right: 393 },
  hit: 'input',
  topmost: true,
  focused: false,
  text: '',
  ...more,
});
const page = (targets: Measured['seen'], more: Partial<Measured> = {}): Measured => ({
  origin: 'http://127.0.0.1:4173',
  innerWidth: 393,
  innerHeight: 659,
  scrollWidth: 393,
  scrollY: 0,
  seen: targets,
  ...more,
});

test('layoutProblems passes elements that are shown, on screen and topmost', () => {
  expect(layoutProblems(page({ 'search box': seen(8, 56), 'top bar': seen(0, 64) }))).toEqual([]);
});

test('layoutProblems names a missing, off-screen or covered element and a sideways scroll', () => {
  const problems = layoutProblems(
    page(
      { missing: null, low: seen(640, 700), covered: seen(10, 50, { topmost: false, hit: 'header.top-area' }) },
      { scrollWidth: 420 },
    ),
  );
  expect(problems).toEqual([
    'the page scrolls sideways: scrollWidth 420 > innerWidth 393',
    'the missing is not shown',
    'the low (640–700) is off screen (0–659)',
    'the covered is covered: a tap at its centre hits header.top-area',
  ]);
});

test('layoutProblems allows a pixel of sub-pixel rounding at the edges', () => {
  expect(layoutProblems(page({ sheet: seen(-0.5, 659.6) }))).toEqual([]);
});

test('sheetProblems wants the sheet flush on the bottom edge and its close button unfocused (#287)', () => {
  const close = seen(300, 348);
  const scrolled = { scrollY: 240 };
  expect(sheetProblems(page({ sheet: seen(290, 659.4), 'close button': close }, scrolled))).toEqual([]);
  expect(sheetProblems(page({ sheet: seen(200, 440), 'close button': { ...close, focused: true } }, scrolled))).toEqual([
    'the sheet ends at 440, not on the bottom edge (659)',
    'the close button has focus right after the sheet opened',
  ]);
  expect(sheetProblems(page({ sheet: null, 'close button': null }, scrolled))).toEqual([]);
});

test('sheetProblems fails when the page under the sheet was not scrolled (#287)', () => {
  expect(sheetProblems(page({ sheet: seen(290, 659), 'close button': seen(300, 348) }))).toEqual([
    'the page was not scrolled, so the sheet was not checked on a scrolled page (#287)',
  ]);
});

test('screenProblem allows 2 s from the tap to the screen showing (#271)', () => {
  expect(screenProblem({ tapped: 1000, shown: 2900 }, 2000)).toBeNull();
  expect(screenProblem({ tapped: 1000, shown: 3400 }, 2000)).toBe('the screen showed 2400 ms after the tap, over 2000 ms');
  expect(screenProblem({ tapped: 1000, shown: 0 }, 2000)).toBe('the screen never showed after the tap');
  expect(screenProblem({ tapped: 0, shown: 0 }, 2000)).toBe('the tap never reached the page');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('watchScreen times its 10 s window from the tap, which can come long after it started', () => {
  let now = 0;
  let nextFrame: FrameRequestCallback | undefined;
  let onClick = () => {};
  let planShown = false;
  const plan = { getBoundingClientRect: () => ({ top: 100, bottom: 200, left: 0, right: 300, height: 100 }), contains: (e: unknown) => e === plan };
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('window', {});
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('addEventListener', (_: string, listener: () => void) => (onClick = listener));
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => (nextFrame = f));
  vi.stubGlobal('document', { querySelector: () => (planShown ? plan : null), elementFromPoint: () => plan });
  const frameAt = (ms: number) => {
    now = ms;
    const f = nextFrame;
    nextFrame = undefined;
    f?.(ms);
  };

  watchScreen('main .plan-ends');
  for (let t = 16; t <= 14_000; t += 16) frameAt(t);
  onClick();
  planShown = true;
  frameAt(14_016);

  expect(screenProbe()).toEqual({ tapped: 14_000, shown: 14_016 });
});

test('launchProblems wants a matching launch image in light and in dark', () => {
  const light = { scheme: 'light', href: '/splash/1179x2556-light.png', matches: true };
  const dark = { scheme: 'dark', href: '/splash/1179x2556-dark.png', matches: true };
  const other = { scheme: 'dark', href: '/splash/750x1334-dark.png', matches: false };
  expect(launchProblems({ device: '393×852 @3x', images: [light, other, dark] })).toEqual([]);
  expect(launchProblems({ device: '393×852 @3x', images: [light, other] })).toEqual([
    'no apple-touch-startup-image matches 393×852 @3x in dark',
  ]);
});
