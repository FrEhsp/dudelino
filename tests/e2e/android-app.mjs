/**
 * The Android app, clicked through in Chromium: the APK never runs on a
 * phone or an emulator here (no KVM on the build machines), so whatever
 * only the Android WebView does differently slipped through (Frank,
 * 28.10.2026: Lötplan "Drucken macht da gar nix am Handy"). This check
 * starts the real Android platform (src/platform/tauri/android.ts) with a
 * faked Tauri IPC, an Android user agent and the Kotlin bridges faked as in
 * tests/platform-tauri/fake-android.ts, then opens every page upright and
 * sideways and presses every button on it.
 *
 * A finding: an error on the page, sideways scrolling, a page without its
 * heading in view, and every call the WebView ignores: window.print(),
 * window.open(), alert/confirm/prompt, a download by link, a new window.
 *
 * Needs a dev server built for the Android app (TAURI_ENV_PLATFORM makes
 * __DESKTOP_BUILD__ true, vite.config.ts):
 *
 *   TAURI_ENV_PLATFORM=android npx vite --port 5242 --strictPort &
 *   node tests/e2e/android-app.mjs
 *
 * Environment: ANDROID_URL (default http://localhost:5242/), ANDROID_PAGES
 * (only these pages, comma-separated, e.g. "#/werkstatt/loetplan").
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, failed, launch, shot } from './lib.mjs';

const URL_ = process.env.ANDROID_URL ?? 'http://localhost:5242/';
const UA = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36';

const PAGES = [
  '#/',
  '#/musik',
  '#/hinzufuegen',
  '#/karte',
  '#/karte/01',
  '#/karten',
  '#/sticker',
  '#/sticker/alle',
  '#/entdecken',
  '#/aufnehmen',
  '#/werkstatt',
  '#/werkstatt/testen',
  '#/werkstatt/firmware',
  '#/werkstatt/einstellen',
  '#/werkstatt/logbuch',
  '#/werkstatt/kartenleser',
  '#/werkstatt/tasten',
  '#/werkstatt/loetplan',
  '#/werkstatt/ansagen',
  '#/werkstatt/usb',
  '#/werkstatt/paket',
  '#/werkstatt/bedienkarte',
  '#/werkstatt/tastensticker',
  '#/hilfe',
  '#/einstellungen',
];

/** Buttons not pressed: they leave the page on purpose or only switch the app's look. */
const SKIP = /^(Zurück|Menü|Schließen|Abbrechen)$/;

export function fakeBundle() {
  const out = join(tmpdir(), `tonuino-fake-android-${process.pid}.js`);
  execFileSync('npx', ['rolldown', 'tests/platform-tauri/fake-android.ts', '--format', 'iife', '--name', 'FakeAndroid', '--file', out], { stdio: 'ignore' });
  return readFileSync(out, 'utf8');
}

/** Runs in the page before the app: Tauri, the Kotlin bridges, and traps for what the WebView ignores. */
export function androidInit(src) {
  (0, eval)(src);
  const ignored = (window.__ignored = []);
  let cb = 0;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback(fn) {
      const id = ++cb;
      window[`_${id}`] = fn;
      return id;
    },
    unregisterCallback(id) {
      delete window[`_${id}`];
    },
    convertFileSrc: (p) => p,
    invoke: async (cmd) => (cmd === 'plugin:event|listen' ? ++cb : null),
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  const files = new FakeAndroid.FakeFiles(window, { '01': { '001.mp3': 'ID3' }, mp3: {}, advert: {} });
  files.persisted = [{ uri: files.treeUri, doc: `${files.rootId}:`, name: 'TONUINO' }];
  window.TonuinoFiles = files;
  window.__files = files;
  window.TonuinoNfc = { state: () => 'on', openSettings() {}, start() {}, stop() {}, read() {}, write() {}, check() {} };
  window.print = () => ignored.push('window.print()');
  window.open = (url) => (ignored.push(`window.open(${url})`), null);
  window.alert = (t) => ignored.push(`alert(${t})`);
  window.confirm = (t) => (ignored.push(`confirm(${t})`), false);
  window.prompt = (t) => (ignored.push(`prompt(${t})`), null);
}

async function heading(page) {
  return page.evaluate(() => {
    const h = [...document.querySelectorAll('h1, h2, [role="heading"]')].find((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (!h) return null;
    const r = h.getBoundingClientRect();
    return { text: h.textContent?.trim().slice(0, 40), inView: r.top >= 0 && r.top < innerHeight };
  });
}

async function buttonsOf(page) {
  return page.evaluate((skip) => {
    const re = new RegExp(skip);
    const seen = new Set();
    const out = [];
    for (const b of document.querySelectorAll('button')) {
      // Pages kept behind the shown one, and the menu bars.
      if (b.closest('.page-slot-hidden, [inert], [aria-hidden="true"], .leiste, .phone-tabs, .kopf, nav')) continue;
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height || b.disabled) continue;
      const name = (b.getAttribute('aria-label') || b.textContent || '').trim().replace(/\s+/g, ' ');
      if (!name || re.test(name) || seen.has(name)) continue;
      seen.add(name);
      out.push(name);
    }
    return out.slice(0, 40);
  }, SKIP.source);
}

async function run(browser, { width, height, label, clicks }) {
  const src = fakeBundle();
  const context = await browser.newContext({ viewport: { width, height }, userAgent: UA, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  await context.addInitScript(androidInit, src);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const popups = [];
  context.on('page', (p) => p !== page && popups.push(p.url()));
  page.on('download', (d) => popups.push(`download ${d.suggestedFilename()}`));
  page.on('filechooser', (fc) => fc.setFiles([]).catch(() => undefined));
  await page.goto(URL_);
  await page.locator('.app').first().waitFor({ timeout: 20000 });
  const android = await page.evaluate(() => !!window.__TAURI_INTERNALS__ && document.querySelector('.app') !== null);
  check(android, `android ${label}: the app starts as the Android app`);

  const only = process.env.ANDROID_PAGES?.split(',');
  for (const hash of only ?? PAGES) {
    errors.length = 0;
    popups.length = 0;
    await page.evaluate(() => (window.__ignored.length = 0));
    await page.evaluate((h) => (location.hash = h), hash);
    await page.waitForTimeout(700);
    const h = await heading(page);
    check(!!h && h.inView, `android ${label} ${hash}: a heading in view`, h);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(over <= 1, `android ${label} ${hash}: no sideways scrolling`, over);
    await shot(page, `android-${label}-${hash.replace(/[#/]+/g, '-').replace(/^-|-$/g, '') || 'start'}`);
    if (clicks) {
      for (const name of await buttonsOf(page)) {
        const b = page.getByRole('button', { name, exact: true }).first();
        // An earlier button may have changed the page: a button gone or greyed out by now is left alone.
        if (!(await b.isVisible().catch(() => false)) || !(await b.isEnabled().catch(() => false))) continue;
        const printedBefore = await page.evaluate(() => window.__files.printed.length);
        await b.click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(250);
        if (name === 'Drucken') {
          // Printing builds a PDF first; it goes to the phone's print service, or a dialog asks something first.
          const printed = await page
            .waitForFunction((n) => window.__files.printed.length > n || !!document.querySelector('[role="dialog"], dialog[open]'), printedBefore, { timeout: 15000 })
            .then(() => true)
            .catch(() => false);
          const said = printed ? [] : await page.evaluate(() => [...document.querySelectorAll('.toast, [role="status"], [role="alert"]')].map((e) => e.textContent?.trim().slice(0, 160)));
          check(printed, `android ${label} ${hash} „${name}“: goes to the phone's print service`, said);
          if (!printed) await shot(page, `android-${label}-druck-fund`);
        }
        const ignored = await page.evaluate(() => window.__ignored.splice(0));
        check(ignored.length === 0, `android ${label} ${hash} „${name}“: nothing the WebView ignores`, ignored);
        check(popups.length === 0, `android ${label} ${hash} „${name}“: no new window, no download by link`, popups.splice(0));
        await page.keyboard.press('Escape').catch(() => undefined);
        if (!(await page.evaluate((h) => location.hash === h || (h === '#/' && location.hash === ''), hash))) {
          await page.evaluate((h) => (location.hash = h), hash);
          await page.waitForTimeout(400);
        }
      }
    }
    // No internet on the build machines: covers and lists from the net fail to load there, not on the phone.
    const real = errors.filter((e) => !/net::ERR_(TUNNEL_CONNECTION_FAILED|PROXY|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED)/.test(e));
    check(real.length === 0, `android ${label} ${hash}: no errors on the page`, real.slice(0, 3));
  }
  await context.close();
}

export async function androidApp(browser) {
  console.log('android-app: every page of the Android app, upright and sideways');
  await run(browser, { width: 390, height: 844, label: 'hoch', clicks: true });
  if (process.env.ANDROID_QUICK) return failed();
  await run(browser, { width: 844, height: 390, label: 'quer', clicks: true });
  await run(browser, { width: 800, height: 1280, label: 'tablet', clicks: false });
  return failed();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const browser = await launch();
  try {
    await androidApp(browser);
  } finally {
    await browser.close();
  }
  process.exit(failed() ? 1 : 0);
}
