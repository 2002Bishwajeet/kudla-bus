// Real iOS Safari check (#292): drives the built app in Mobile Safari on an iOS Simulator through
// Appium's XCUITest driver, screenshots each flow and fails on the problems in ./checks.ts.
// CI only (.github/workflows/ios-safari.yml); see "iOS Safari" in AGENTS.md. Run with Node 22.18+,
// which strips the types; not tsx, whose renaming helpers break the functions sent to Safari.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { remote } from 'webdriverio';
import {
  isShown,
  launchImageFor,
  launchImages,
  launchProblems,
  layoutProblems,
  measure,
  screenProbe,
  screenProblem,
  sheetProblems,
  watchScreen,
  type LaunchImages,
  type Measured,
  type ScreenProbe,
} from './checks.ts';

const BASE = 'http://127.0.0.1:4173';
const OUT = 'test-results/ios-safari';
const TYPED = 'State Bank';
const TAB_LIMIT_MS = 2_000;
const en = JSON.parse(readFileSync('src/i18n/en.json', 'utf8')) as Record<string, string>;
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const APP_VERSION = en['settings.appVersion'].replace('{version}', `${version}+${process.env.GITHUB_SHA?.slice(0, 7)}`);

const SEARCH_BAR = '.top-field .search-bar';
const SEARCH_BOX = '.search-panel input[type="search"]';
const SEARCH_BACK = `.search-panel [aria-label="${en['action.back']}"]`;
const TOP_BAR = 'header.top-area';
const STOP_CARD = 'main .stop-card .card-title';
const SCREENS: Record<string, string> = {
  nearby: STOP_CARD,
  plan: 'main .plan-ends',
  routes: 'main .screen-search input',
};

const failures: string[] = [];
const summary: string[] = ['| Step | Screenshot | Problems |', '|---|---|---|'];
let shots = 0;

mkdirSync(OUT, { recursive: true });

// WebDriverAgent is prebuilt by the workflow (WDA_DERIVED_DATA), so a session start only
// launches it. A slow start fails fast and is retried with a fresh session.
const ATTEMPTS = 3;
const capabilities = {
  platformName: 'iOS',
  browserName: 'Safari',
  'appium:automationName': 'XCUITest',
  'appium:udid': process.env.IOS_UDID,
  // Real touches at the element's position, not script clicks: only a real tap brings up the keyboard.
  'appium:nativeWebTap': true,
  'appium:forceSimulatorSoftwareKeyboardPresence': true,
  ...(process.env.WDA_DERIVED_DATA && { 'appium:usePrebuiltWDA': true, 'appium:derivedDataPath': process.env.WDA_DERIVED_DATA }),
  'appium:wdaLaunchTimeout': 240_000,
  'appium:wdaConnectionTimeout': 240_000,
  'appium:newCommandTimeout': 300,
};

async function startSession() {
  for (let attempt = 1; ; attempt++) {
    console.log(`Starting the Appium session (attempt ${attempt} of ${ATTEMPTS})`);
    let session: Awaited<ReturnType<typeof remote>> | undefined;
    try {
      session = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: 240_000, connectionRetryCount: 0, capabilities });
      const s = session;
      // Safari can open before its remote debugger lists any web view.
      await s.waitUntil(async () => (await s.getContexts()).some((c) => String(typeof c === 'string' ? c : c.id).startsWith('WEBVIEW')), {
        timeout: 60_000,
        interval: 2_000,
        timeoutMsg: 'no web view context after 60 s',
      });
      return s;
    } catch (error) {
      console.log(`Attempt ${attempt} failed: ${(error as Error).message}`);
      await session?.deleteSession().catch(() => {});
      if (attempt >= ATTEMPTS) throw error;
    }
  }
}

const browser = await startSession();

async function report(step: string, problems: string[], note = '') {
  const file = `${String(++shots).padStart(2, '0')}-${step}.png`;
  await browser.saveScreenshot(`${OUT}/${file}`);
  failures.push(...problems.map((p) => `${step}: ${p}`));
  summary.push(`| ${step} | ${file} | ${[...problems, note].filter(Boolean).join('<br>') || 'none'} |`);
  console.log(`${problems.length ? '✗' : '✓'} ${step}${problems.map((p) => `\n    ${p}`).join('')}`);
}

// Every script below runs only after this: the job must never drive a real origin.
const assertTestOrigin = (origin: string) => {
  if (origin !== BASE) throw new Error(`Refusing to run on ${origin}`);
};

/** Screenshots the current state and records what is wrong with the named elements' layout. */
async function check(step: string, targets: Record<string, string>, judge: (m: Measured) => string[] = () => []) {
  const m = (await browser.execute(measure, targets)) as Measured;
  assertTestOrigin(m.origin);
  await report(step, [...layoutProblems(m), ...judge(m)], `scrollY ${Math.round(m.scrollY)}`);
}

const waitFor = (selector: string, timeout = 30_000) =>
  browser.waitUntil(() => browser.execute(isShown, selector), { timeout, interval: 250, timeoutMsg: `timed out waiting for ${selector}` });
const waitGone = (selector: string) =>
  browser.waitUntil(async () => !(await browser.execute(isShown, selector)), { timeout: 10_000, interval: 250, timeoutMsg: `${selector} did not close` });

async function tap(selector: string, index = 0) {
  // $$ and an index: WebdriverIO 10's $() fails when the selector matches several elements.
  await browser.waitUntil(async () => (await browser.$$(selector)).length > index, { timeout: 30_000, timeoutMsg: `timed out waiting for ${selector}` });
  const el = (await browser.$$(selector))[index];
  await el.waitForDisplayed({ timeout: 30_000 });
  await browser.execute((e) => e.scrollIntoView({ block: 'nearest' }), el);
  await el.click();
}

/** Runs `then` in the native context, where Safari's own alerts live, and returns to the web view. */
async function natively(then: () => Promise<void>) {
  const webview = await browser.getContext();
  await browser.switchContext('NATIVE_APP');
  try {
    await then();
  } finally {
    await browser.switchContext(typeof webview === 'string' ? webview : webview.id);
  }
}

/** Allows location in Safari's prompts: the app-level one (if the grant didn't cover it), then the site's. */
const allowLocation = () =>
  natively(async () => {
    for (let prompt = 0; prompt < 2; prompt++) {
      const allow = browser.$('-ios predicate string:type == "XCUIElementTypeButton" AND label IN {"Allow", "Allow Once", "Allow While Using App"}');
      if (!(await allow.waitForDisplayed({ timeout: prompt ? 5_000 : 30_000 }).catch(() => false))) return;
      await allow.click();
    }
  });

// WebdriverIO has no command for Appium's legacy /keys route, which types through the iOS
// keyboard into whatever has focus (XCUITest's /wda/keys).
async function typeOnKeyboard(text: string) {
  const res = await fetch(`http://127.0.0.1:4723/session/${browser.sessionId}/keys`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: [...text] }),
  });
  if (!res.ok) throw new Error(`typing on the keyboard failed: ${res.status} ${await res.text()}`);
}

async function closeSearch() {
  await tap(SEARCH_BACK);
  await waitGone(SEARCH_BOX);
}

/** Taps a tab and checks its screen shows within the limit, without any scroll (#271). */
async function switchTab(name: string) {
  await browser.execute(watchScreen, SCREENS[name]);
  await tap(`nav.nav-bar a[href="#/${name}"]`);
  const probe = async () => (await browser.execute(screenProbe)) as ScreenProbe;
  await browser.waitUntil(async () => (await probe()).shown > 0, { timeout: 12_000, interval: 250 }).catch(() => {});
  const p = await probe();
  const problem = screenProblem(p, TAB_LIMIT_MS);
  await report(`tab-${name}`, problem ? [problem] : [], p.shown ? `shown ${Math.round(p.shown - p.tapped)} ms after the tap` : '');
}

/** A real one-finger swipe up the middle of the screen, which scrolls the page down. */
async function swipeUp() {
  await browser
    .action('pointer', { parameters: { pointerType: 'touch' } })
    .move({ origin: 'viewport', x: 200, y: 600 })
    .down()
    .pause(100)
    .move({ origin: 'viewport', x: 200, y: 250, duration: 500 })
    .up()
    .perform();
  // Lets the momentum scroll finish.
  await browser.pause(1_000);
}

async function launchImageProblems(found: LaunchImages) {
  const problems = launchProblems(found);
  for (const scheme of ['light', 'dark']) {
    const image = launchImageFor(found, scheme);
    const res = image && (await fetch(image.href));
    if (res && !(res.ok && res.headers.get('content-type') === 'image/png')) problems.push(`${image.href} answers ${res.status} ${res.headers.get('content-type')}`);
  }
  return problems;
}

try {
  await browser.url(`${BASE}/`);
  assertTestOrigin(await browser.execute(() => location.origin));

  // 1. Nearby with the simulator's location (State Bank bus stand).
  await waitFor('main .location-prompt .btn, main .stop-card', 120_000);
  if (await browser.execute(isShown, 'main .location-prompt .btn')) {
    await tap('main .location-prompt .btn');
    await allowLocation();
  }
  await waitFor(STOP_CARD, 60_000);
  await check('nearby', { 'stop card': STOP_CARD, 'top bar': TOP_BAR, 'search bar': SEARCH_BAR });

  // 2. Search from Nearby: the search box is above the app bar and the keyboard types into it (#273).
  await tap(SEARCH_BAR);
  await waitFor(SEARCH_BOX);
  await browser.pause(1_000);
  await check('search-open', { 'search box': SEARCH_BOX });
  await tap(SEARCH_BOX);
  await browser.pause(1_000);
  await typeOnKeyboard(TYPED);
  await browser.pause(1_000);
  await check('search-typed', { 'search box': SEARCH_BOX }, (m) => {
    const typed = m.seen['search box']?.text;
    return typed === TYPED ? [] : [`typing "${TYPED}" on the keyboard left "${typed}" in the search box`];
  });
  await closeSearch();
  await check('search-closed', { 'search bar': SEARCH_BAR, 'top bar': TOP_BAR });

  // 3. Tab switches, no scrolling in between.
  for (const name of ['plan', 'routes', 'plan']) await switchTab(name);

  // 4. Plan's From field opens the search above the app bar.
  await tap('main .plan-end button');
  await waitFor(SEARCH_BOX);
  await browser.pause(1_000);
  await check('plan-from-search', { 'search box': SEARCH_BOX });
  await closeSearch();

  // 5. Fix this stop, opened with Nearby scrolled down, sits on the bottom edge (#287).
  await tap('nav.nav-bar a[href="#/nearby"]');
  await waitFor(STOP_CARD);
  await swipeUp();
  const fix = 'main .stop-card button[aria-haspopup="dialog"]';
  await tap(fix, (await browser.$$(fix)).length - 1);
  await waitFor('dialog[open] .sheet');
  // The sheet slides up for 200 ms.
  await browser.pause(600);
  await check('fix-stop-sheet', { sheet: 'dialog[open] .sheet', 'close button': 'dialog[open] .sheet-head .icon-btn' }, sheetProblems);
  await tap('dialog[open] .sheet-head .icon-btn');
  await waitGone('dialog[open]');

  // 6. Settings → About names the app version and the commit it was built from.
  await tap(`${TOP_BAR} a[href="#/settings"]`);
  const versionNote = () =>
    browser.execute((prefix) => {
      const note = [...document.querySelectorAll('main .list-note')].find((p) => p.textContent?.includes(prefix));
      note?.scrollIntoView({ block: 'center' });
      return note?.textContent ?? '';
    }, en['settings.appVersion'].split('{')[0]);
  await browser.waitUntil(async () => !!(await versionNote()), { timeout: 30_000, timeoutMsg: 'no app version in Settings' });
  const shown = await versionNote();
  await report('settings-about', shown.includes(APP_VERSION) ? [] : [`About shows "${shown}", not "${APP_VERSION}"`]);

  // 7. A launch image for this iPhone, in light and in dark.
  const found = (await browser.execute(launchImages)) as LaunchImages;
  const images = ['light', 'dark'].map((s) => `${s}: ${launchImageFor(found, s)?.href ?? 'none'}`).join('<br>');
  await report('launch-images', await launchImageProblems(found), `${found.device}<br>${images}`);
} catch (error) {
  const problem = (error as Error).message;
  await report('error', [problem]).catch(() => failures.push(`error: ${problem}`));
} finally {
  await browser.deleteSession().catch(() => {});
}

for (const f of failures) console.log(`::error::${f}`);
const table = [`## iOS Safari: ${failures.length ? `${failures.length} problem(s)` : 'no problems'}`, '', ...summary, '', ...failures.map((f) => `- ${f}`), ''].join('\n');
writeFileSync(`${OUT}/summary.md`, table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table);
process.exit(failures.length ? 1 : 0);
