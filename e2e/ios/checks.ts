// Checks for the iOS Safari job (#292). `measure`, `isShown`, `watchScreen`, `screenProbe` and
// `launchImages` run in Safari: WebdriverIO sends their source, so they must not use anything
// from outside their own body. The other functions judge what they return, in Node.

export type Rect = { top: number; bottom: number; left: number; right: number };

/** One element: its box, what a tap at its centre hits, whether it has focus, and its value or text. */
export type Seen = { rect: Rect; hit: string; topmost: boolean; focused: boolean; text: string };

export type Measured = {
  origin: string;
  innerWidth: number;
  innerHeight: number;
  scrollWidth: number;
  scrollY: number;
  /** By name: the first shown match of each selector given to `measure`, null when none is shown. */
  seen: Record<string, Seen | null>;
};

export function measure(targets: Record<string, string>): Measured {
  const seen: Record<string, Seen | null> = {};
  for (const [name, selector] of Object.entries(targets)) {
    const el = [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length);
    if (!el) {
      seen[name] = null;
      continue;
    }
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    seen[name] = {
      rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
      hit: hit ? [hit.tagName.toLowerCase(), ...hit.classList].join('.') : 'nothing',
      topmost: !!hit && el.contains(hit),
      focused: el === document.activeElement,
      text: el instanceof HTMLInputElement ? el.value : (el.textContent ?? '').trim(),
    };
  }
  return {
    origin: location.origin,
    innerWidth,
    innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollY,
    seen,
  };
}

export function isShown(selector: string): boolean {
  return [...document.querySelectorAll(selector)].some((e) => e.getClientRects().length);
}

// Sub-pixel rounding differs between properties, so allow one pixel.
const SLACK = 1;
const span = (r: Rect) => `${Math.round(r.top)}–${Math.round(r.bottom)}`;

/** No sideways scroll, and every measured element shown, on screen and topmost at its centre. */
export function layoutProblems(m: Measured): string[] {
  const problems = m.scrollWidth > m.innerWidth ? [`the page scrolls sideways: scrollWidth ${m.scrollWidth} > innerWidth ${m.innerWidth}`] : [];
  for (const [name, s] of Object.entries(m.seen)) {
    if (!s) problems.push(`the ${name} is not shown`);
    else if (s.rect.top < -SLACK || s.rect.bottom > m.innerHeight + SLACK) problems.push(`the ${name} (${span(s.rect)}) is off screen (0–${m.innerHeight})`);
    else if (!s.topmost) problems.push(`the ${name} is covered: a tap at its centre hits ${s.hit}`);
  }
  return problems;
}

/** Fix this stop: the sheet sits flush on the bottom edge, and opening it by touch leaves its close button unfocused (#287). */
export function sheetProblems(m: Measured): string[] {
  const { sheet, 'close button': close } = m.seen;
  const problems: string[] = [];
  if (sheet && Math.abs(sheet.rect.bottom - m.innerHeight) > SLACK) {
    problems.push(`the sheet ends at ${Math.round(sheet.rect.bottom)}, not on the bottom edge (${m.innerHeight})`);
  }
  if (close?.focused) problems.push('the close button has focus right after the sheet opened');
  return problems;
}

/** Page-clock times of the tap that switched tabs and of the first frame the new screen showed; 0 when not seen. */
export type ScreenProbe = { tapped: number; shown: number };

/**
 * Watches, frame by frame, for the next tap and then for `selector` to be on screen and topmost.
 * Measured on the page's own clock: Appium's round trips are too slow to time 2 s.
 */
export function watchScreen(selector: string): void {
  const probe: ScreenProbe = { tapped: 0, shown: 0 };
  (window as unknown as { __screen: ScreenProbe }).__screen = probe;
  addEventListener('click', () => (probe.tapped = performance.now()), { capture: true, once: true });
  const until = performance.now() + 10_000;
  const look = (now: number) => {
    const el = document.querySelector(selector);
    const r = el?.getBoundingClientRect();
    const onScreen = !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
    const hit = onScreen ? document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) : null;
    if (probe.tapped && el && hit && el.contains(hit)) probe.shown = now;
    else if (now < until) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

export function screenProbe(): ScreenProbe {
  return (window as unknown as { __screen: ScreenProbe }).__screen;
}

export function screenProblem(p: ScreenProbe, limit: number): string | null {
  if (!p.tapped) return 'the tap never reached the page';
  if (!p.shown) return 'the screen never showed after the tap';
  const ms = p.shown - p.tapped;
  return ms > limit ? `the screen showed ${Math.round(ms)} ms after the tap, over ${limit} ms` : null;
}

export type LaunchImage = { scheme: string; href: string; matches: boolean };
export type LaunchImages = { device: string; images: LaunchImage[] };

/** Each apple-touch-startup-image, and whether its media query without the colour scheme matches this device. */
export function launchImages(): LaunchImages {
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-startup-image"]')];
  return {
    device: `${screen.width}×${screen.height} @${devicePixelRatio}x`,
    images: links.map((l) => ({
      scheme: /prefers-color-scheme:\s*(\w+)/.exec(l.media)?.[1] ?? '',
      href: l.href,
      matches: matchMedia(l.media.replace(/\s*and\s*\(prefers-color-scheme:\s*\w+\)/, '')).matches,
    })),
  };
}

export const launchImageFor = (found: LaunchImages, scheme: string) => found.images.find((i) => i.scheme === scheme && i.matches);

export function launchProblems(found: LaunchImages): string[] {
  return ['light', 'dark']
    .filter((scheme) => !launchImageFor(found, scheme))
    .map((scheme) => `no apple-touch-startup-image matches ${found.device} in ${scheme}`);
}
