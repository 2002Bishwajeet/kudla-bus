// Run with Node 22.18+, which strips the types; not tsx, whose renaming helpers break the functions sent to Safari.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { remote } from 'webdriverio';
import { appVersion } from '../../scripts/app-version.ts';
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
const APP_VERSION = en['settings.appVersion'].replace('{version}', appVersion());

const SEARCH_BAR = '.top-field .search-bar';
const SEARCH_BOX = '.search-panel input[type="search"]';
const SEARCH_RESULT = '.search-panel .search-results .list-item';
const SEARCH_BACK = `.search-panel [aria-label="${en['action.back']}"]`;
const TOP_BAR = 'header.top-area';
const STOP_CARD = 'main .stop-card .stop-card-link';
const SCREENS: Record<string, string> = {
  plan: 'main .plan-ends',
  routes: 'main .screen-search input',
};

const failures: string[] = [];
const summary: string[] = ['| Step | Screenshot | Problems |', '|---|---|---|'];
let shots = 0;

mkdirSync(OUT, { recursive: true });

const ATTEMPTS = 3;
const WDA_LAUNCH_MS = 240_000;
const STATE_BANK = { latitude: 12.86317, longitude: 74.83735, altitude: 0 };
const capabilities = {
  platformName: 'iOS',
  browserName: 'Safari',
  'appium:automationName': 'XCUITest',
  'appium:udid': process.env.IOS_UDID,
  // Real touches at the element's position, not script clicks: only a real tap brings up the keyboard.
  'appium:nativeWebTap': true,
  'appium:forceSimulatorSoftwareKeyboardPresence': true,
  ...(process.env.WDA_DERIVED_DATA && { 'appium:usePrebuiltWDA': true, 'appium:derivedDataPath': process.env.WDA_DERIVED_DATA }),
  'appium:wdaLaunchTimeout': WDA_LAUNCH_MS,
  'appium:wdaConnectionTimeout': WDA_LAUNCH_MS,
  'appium:newCommandTimeout': 300,
};

async function startSession() {
  for (let attempt = 1; ; attempt++) {
    console.log(`Starting the Appium session (attempt ${attempt} of ${ATTEMPTS})`);
    let session: Awaited<ReturnType<typeof remote>> | undefined;
    try {
      session = await remote({ hostname: '127.0.0.1', port: 4723, path: '/', logLevel: 'warn', connectionRetryTimeout: WDA_LAUNCH_MS + 180_000, connectionRetryCount: 0, capabilities });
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

const assertTestOrigin = (origin: string) => {
  if (origin !== BASE) throw new Error(`Refusing to run on ${origin}`);
};


async function check(step: string, targets: Record<string, string>, judge: (m: Measured) => string[] = () => [], note = '') {
  const m = (await browser.execute(measure, targets)) as Measured;
  assertTestOrigin(m.origin);
  await report(step, [...layoutProblems(m), ...judge(m)], [`scrollY ${Math.round(m.scrollY)}`, note].filter(Boolean).join('<br>'));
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


async function natively(then: () => Promise<void>) {
  const webview = await browser.getContext();
  await browser.switchContext('NATIVE_APP');
  try {
    await then();
  } finally {
    await browser.switchContext(typeof webview === 'string' ? webview : webview.id);
  }
}


// Appium attaches to the first page Safari's remote debugger lists, which can be a hidden page
// rather than the tab on screen: open the app through iOS and attach to the page that loaded it.
async function openApp() {
  await browser.execute('mobile: deepLink', { url: `${BASE}/`, bundleId: 'com.apple.mobilesafari' });
  let pages: { id: string; url?: string }[] = [];
  const page = await browser
    .waitUntil(async () => {
      pages = (await browser.getContexts({ returnDetailedContexts: true })) as typeof pages;
      return pages.find((c) => c.url?.startsWith(BASE));
    }, { timeout: 60_000, interval: 1_000 })
    .catch(() => {
      throw new Error(`no web view at ${BASE} after 60 s: ${JSON.stringify(pages)}`);
    });
  await browser.switchContext(page.id);
}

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


async function switchTab(name: string) {
  await browser.execute(watchScreen, SCREENS[name]);
  await tap(`nav.nav-bar a[href="#/${name}"]`);
  const probe = async () => (await browser.execute(screenProbe)) as ScreenProbe;
  await browser.waitUntil(async () => (await probe()).shown > 0, { timeout: 12_000, interval: 250 }).catch(() => {});
  const p = await probe();
  const problem = screenProblem(p, TAB_LIMIT_MS);
  await report(`tab-${name}`, problem ? [problem] : [], p.shown ? `shown ${Math.round(p.shown - p.tapped)} ms after the tap` : '');
}


async function swipeUp() {
  await browser
    .action('pointer', { parameters: { pointerType: 'touch' } })
    .move({ origin: 'viewport', x: 200, y: 600 })
    .down()
    .pause(100)
    .move({ origin: 'viewport', x: 200, y: 250, duration: 500 })
    .up()
    .perform();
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
  // Appium can reboot the simulator while starting the session, which drops a location set beforehand.
  await natively(() => browser.setGeoLocation(STATE_BANK));
  await openApp();
  assertTestOrigin(await browser.execute(() => location.origin));

  await waitFor('main .location-prompt .btn, main .stop-card', 120_000);
  if (await browser.execute(isShown, 'main .location-prompt .btn')) {
    await tap('main .location-prompt .btn');
    await allowLocation();
  }
  await waitFor(STOP_CARD, 60_000);
  await check('nearby', { 'stop card': STOP_CARD, 'top bar': TOP_BAR, 'search bar': SEARCH_BAR });

  await tap(SEARCH_BAR);
  await waitFor(SEARCH_BOX);
  await browser.pause(1_000);
  await check('search-open', { 'search box': SEARCH_BOX });
  await tap(SEARCH_BOX);
  await browser.pause(1_000);
  await typeOnKeyboard(TYPED);
  const typedAt = Date.now();
  // On a busy CI runner the simulator's web view can take seconds to receive keys the keyboard already took.
  const caughtUp = await browser
    .waitUntil(
      async () =>
        (await browser.execute((box, typed) => document.querySelector<HTMLInputElement>(box)?.value === typed, SEARCH_BOX, TYPED)) &&
        (await browser.execute(isShown, SEARCH_RESULT)),
      { timeout: 15_000, interval: 250 },
    )
    .then(() => true, () => false);
  await check('search-typed', { 'search box': SEARCH_BOX, 'first result': SEARCH_RESULT }, (m) => {
    const typed = m.seen['search box']?.text;
    return typed === TYPED ? [] : [`typing "${TYPED}" on the keyboard left "${typed}" in the search box`];
  }, caughtUp ? `text and results in ${Date.now() - typedAt} ms` : '');
  await closeSearch();
  await check('search-closed', { 'search bar': SEARCH_BAR, 'top bar': TOP_BAR });

  for (const name of ['plan', 'routes', 'plan']) await switchTab(name);

  await tap('main .plan-end button');
  await waitFor(SEARCH_BOX);
  await browser.pause(1_000);
  await check('plan-from-search', { 'search box': SEARCH_BOX });
  await closeSearch();

  await tap('nav.nav-bar a[href="#/nearby"]');
  await waitFor(STOP_CARD);
  await swipeUp();
  const fix = 'main .stop-card .stop-card-head button[aria-haspopup="dialog"]';
  const fixSheet = 'dialog[open][aria-labelledby="fix-stop-title"] .sheet';
  const fixClose = `${fixSheet} .sheet-head .icon-btn`;
  await tap(fix, (await browser.$$(fix)).length - 1);
  await waitFor(fixSheet);
  await browser.pause(600);
  await check('fix-stop-sheet', { sheet: fixSheet, 'close button': fixClose }, sheetProblems);
  await tap(fixClose);
  await waitGone('dialog[open]');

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
