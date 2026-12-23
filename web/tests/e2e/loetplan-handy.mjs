/**
 * Lötplan on a phone, upright and held sideways, with a finger (0.6.0 on an
 * Android phone: the picture opened zoomed in and could not be zoomed out
 * to the whole; the small map and the hint covered BUSY, USB and TX; held
 * sideways, only a strip of some 100 px was left for the picture).
 * Checks: the whole picture in view at the start; two fingers, − and a
 * double tap never make it smaller than the whole, and bring it back to the
 * whole; nothing lies on the picture; sideways the picture gets the height of
 * the screen. A computer keeps its layout.
 */
import { APP_URL, check, failed, launch, noErrors, shot } from './lib.mjs';

/** The Classic with the knob, as on the phone of the report. */
const WAHL = { platine: 'classic', extras: ['drehgeber'] };

async function phone(browser, width, height, theme = 'light') {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.625,
    colorScheme: theme,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
  });
  await context.addInitScript((wahl) => {
    // The Android app has no "Bitte am Computer öffnen"; in a phone's browser the person chose to look around.
    sessionStorage.setItem('tonuino-studio:handheld-look-around', '1');
    localStorage.setItem('tonuino-studio:loetplan', JSON.stringify(wahl));
  }, WAHL);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${APP_URL}#/werkstatt/loetplan`);
  await page.locator('.lp-zoom svg.lp-svg').waitFor();
  await page.waitForTimeout(400);
  return { context, page, errors, cdp: await context.newCDPSession(page) };
}

/** The picture and its view: whether all of it is in view, and how big it is. */
function bild(page) {
  return page.locator('.lp-zoom svg.lp-svg').evaluate((svg) => {
    const r = svg.getBoundingClientRect();
    const v = svg.parentElement.getBoundingClientRect();
    return {
      ganz: r.left >= v.left - 1 && r.right <= v.right + 1 && r.top >= v.top - 1 && r.bottom <= v.bottom + 1,
      // Fitted: it touches two opposite edges of its view.
      passt: Math.abs(r.width - v.width) < 2 || Math.abs(r.height - v.height) < 2,
      w: Math.round(r.width),
      sichtH: Math.round(v.height),
    };
  });
}

/** Points of the picture's view where something else lies on top of it (a map, a hint, a button, a bar). */
function verdeckt(page) {
  return page.locator('.lp-zoom').evaluate((view) => {
    const v = view.getBoundingClientRect();
    const out = [];
    for (let i = 0; i <= 12; i++)
      for (let j = 0; j <= 12; j++) {
        const x = v.left + 2 + ((v.width - 4) * i) / 12;
        const y = v.top + 2 + ((v.height - 4) * j) / 12;
        const top = document.elementFromPoint(x, y);
        if (top && !view.contains(top)) out.push(`${Math.round(x)},${Math.round(y)}: ${top.className?.baseVal ?? top.className}`);
      }
    return out;
  });
}

async function pinch(page, cdp, from, to) {
  const v = await page.locator('.lp-zoom').boundingBox();
  const cx = v.x + v.width / 2;
  const cy = v.y + v.height / 2;
  const punkte = (d) => [
    { x: cx - d, y: cy, id: 1 },
    { x: cx + d, y: cy, id: 2 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: punkte(from) });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: punkte(from + ((to - from) * i) / 8) });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(250);
}

async function doppeltTippen(page, cdp) {
  const v = await page.locator('.lp-zoom').boundingBox();
  const p = { x: v.x + v.width / 2, y: v.y + v.height / 2, id: 3 };
  for (let i = 0; i < 2; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(250);
}

async function imBild(locator) {
  const box = await locator.boundingBox();
  const vp = locator.page().viewportSize();
  return !!box && box.y >= 0 && box.y + box.height <= vp.height + 0.5 && box.x >= 0 && box.x + box.width <= vp.width + 0.5;
}

export async function loetplanHandy(browser) {
  console.log('loetplan-handy: the Lötplan on a phone, upright and sideways');
  for (const [name, width, height, theme] of [
    ['hoch', 412, 839, 'light'],
    ['hoch', 360, 740, 'dark'],
    ['quer', 740, 360, 'light'],
    ['quer', 839, 380, 'dark'],
    ['quer', 915, 412, 'light'],
  ]) {
    const was = `loetplan-handy ${width}×${height} (${theme})`;
    const { context, page, errors, cdp } = await phone(browser, width, height, theme);
    const start = await bild(page);
    check(start.ganz && start.passt, `${was}: the picture opens whole, fitted to its box`, start);
    check(!(await verdeckt(page)).length, `${was}: nothing lies on the picture`, await verdeckt(page));
    check((await page.locator('.lp-minikarte').count()) === 0, `${was}: no small map`);
    check(await page.getByRole('button', { name: 'Verkleinern' }).isDisabled(), `${was}: − is off when the whole picture is in view`);
    check(await imBild(page.getByRole('button', { name: 'Schritt für Schritt' })), `${was}: "Schritt für Schritt" in view`);
    check(await imBild(page.getByRole('button', { name: 'Drucken' })), `${was}: "Drucken" in view`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 0, `${was}: no sideways scrolling of the page`, overflow);

    // Two fingers in, then out further than the whole: it stops at the whole.
    await pinch(page, cdp, 30, 110);
    const gross = await bild(page);
    check(gross.w > start.w * 1.5, `${was}: two fingers zoom in`, [start.w, gross.w]);
    check(!(await verdeckt(page)).length, `${was}: zoomed in, nothing lies on the picture`, await verdeckt(page));
    await pinch(page, cdp, 120, 10);
    await pinch(page, cdp, 120, 10);
    const klein = await bild(page);
    check(klein.ganz && klein.passt && Math.abs(klein.w - start.w) < 2, `${was}: two fingers zoom out to the whole picture and no further`, [start.w, klein.w]);

    // A double tap zooms in, the next one back to the whole; so do + and „Ganzes Bild“.
    await doppeltTippen(page, cdp);
    check((await bild(page)).w > start.w * 1.5, `${was}: a double tap zooms in`, (await bild(page)).w);
    await doppeltTippen(page, cdp);
    check(Math.abs((await bild(page)).w - start.w) < 2, `${was}: a second double tap shows the whole again`, (await bild(page)).w);
    await page.getByRole('button', { name: 'Vergrößern' }).click();
    await page.waitForTimeout(150);
    check((await bild(page)).w > start.w, `${was}: + zooms in`);
    await page.getByRole('button', { name: 'Ganzes Bild zeigen' }).click();
    await page.waitForTimeout(150);
    check(Math.abs((await bild(page)).w - start.w) < 2, `${was}: „Ganzes Bild“ shows the whole again`, (await bild(page)).w);

    if (name === 'quer') {
      check(start.sichtH >= height * 0.9, `${was}: sideways the picture gets the height of the screen`, [start.sichtH, height]);
      check(!(await page.locator('.leiste').isVisible()) && !(await page.locator('.kopf').isVisible()), `${was}: sideways the menu bars step aside`);
      check(await imBild(page.getByRole('link', { name: 'Zurück zu Für Bastler' })), `${was}: the way back stays in view`);
    }
    await shot(page, `loetplan-handy-${name}-${width}-${theme}`);

    // A step: its wires, Weiter in view, nothing on the picture; closing it shows the whole again.
    await page.getByRole('button', { name: 'Schritt für Schritt' }).click();
    await page.getByRole('button', { name: 'Weiter' }).click();
    await page.waitForTimeout(300);
    check(await imBild(page.getByRole('button', { name: 'Weiter' })), `${was}: in a step, Weiter in view`);
    check(!(await verdeckt(page)).length, `${was}: in a step, nothing lies on the picture`, await verdeckt(page));
    if (name === 'quer') await shot(page, `loetplan-handy-quer-${width}-schritt`);
    await page.getByRole('button', { name: 'Schritte schließen' }).click();
    await page.waitForTimeout(300);
    const zu = await bild(page);
    check(zu.ganz && zu.passt, `${was}: after the steps the whole picture again`, zu);

    // Turned: the whole picture stays whole.
    await page.setViewportSize({ width: height, height: width });
    await page.waitForTimeout(400);
    const gedreht = await bild(page);
    check(gedreht.ganz && gedreht.passt, `${was}: turned, the whole picture fits the new box`, gedreht);
    noErrors(errors, `${was}: no errors on the page`);
    await context.close();
  }

  // The Classic without board (no drawing of its own, the sketch and its hints): 0.6.1 on an Android
  // phone gave the sketch no height, and the hints lay over the choice of board and extras.
  for (const [width, height] of [
    [411, 800],
    [851, 393],
  ]) {
    const was = `loetplan-handy ohne Platine ${width}×${height}`;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625, locale: 'de-DE' });
    await context.addInitScript(() => {
      sessionStorage.setItem('tonuino-studio:handheld-look-around', '1');
      localStorage.setItem('tonuino-studio:loetplan', JSON.stringify({ platine: 'frei', extras: [], kh: 'platine' }));
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${APP_URL}#/werkstatt/loetplan`);
    await page.locator('.lp-alt svg.lp-schema').waitFor();
    await page.waitForTimeout(400);
    const lage = await page.evaluate(() => {
      const r = (q) => document.querySelector(q).getBoundingClientRect();
      const wahl = r('.lp-wahl');
      const text = r('.lp-rechts');
      const scroll = r('.lp-alt .lp-scroll');
      return { ueber: text.top < wahl.bottom - 1 && text.left < wahl.right - 1 && wahl.left < text.right - 1, skizze: Math.round(scroll.height) };
    });
    check(!lage.ueber, `${was}: the hints never lie over the choice`, lage);
    check(lage.skizze >= 200, `${was}: the sketch keeps its height`, lage);
    await shot(page, `loetplan-handy-ohne-platine-${width}`);
    noErrors(errors, `${was}: no errors on the page`);
    await context.close();
  }

  // A computer keeps its layout: no phone picture, the bar on top.
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [2000, 1250],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'de-DE' });
    const page = await context.newPage();
    await page.goto(`${APP_URL}#/werkstatt/loetplan`);
    await page.locator('.lp-zoom svg.lp-svg').waitFor();
    check(
      (await page.locator('.lp-neu.handy').count()) === 0 && (await page.locator('.kopf').isVisible()),
      `loetplan-handy ${width}×${height}: a computer keeps its layout`,
    );
    const ganz = await page.locator('.lp-zoom svg.lp-svg').evaluate((svg) => {
      const r = svg.getBoundingClientRect();
      const v = svg.parentElement.getBoundingClientRect();
      return r.left >= v.left - 1 && r.right <= v.right + 1 && r.top >= v.top - 1 && r.bottom <= v.bottom + 1;
    });
    check(ganz, `loetplan-handy ${width}×${height}: the picture opens whole`);
    const plus = await page.getByRole('button', { name: 'Vergrößern' }).boundingBox();
    check(!!plus && plus.y + plus.height <= height, `loetplan-handy ${width}×${height}: + is in view`);
    await context.close();
  }
  return failed();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const browser = await launch();
  try {
    await loetplanHandy(browser);
  } finally {
    await browser.close();
  }
  process.exit(failed() ? 1 : 0);
}
