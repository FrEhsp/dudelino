/**
 * Every board of the Lötplan on a phone, upright and sideways: Classic,
 * Classic without board, AiO and AiO+, from above and below, 3 and 5
 * buttons, without and with all extras (0.6.1 on an Android phone: with the
 * Classic without board the hints lay over the choice; only the Classic
 * with its board had been checked on a phone).
 * Checks, at the top, in the middle and at the end of the page: every
 * piece of text, button and picture that is in view is really seen, nothing
 * else lies on it (only the bars that stay at the edge may cover what
 * scrolls under them), and the page never scrolls sideways.
 */
import { APP_URL, check, failed, launch, noErrors, shot } from './lib.mjs';

const PLATINEN = ['classic', 'frei', 'aio', 'aioplus'];
const ALLE_EXTRAS = ['drehgeber', 'poti', 'ring', 'ledtasten', 'schalter', 'pololu', 'dauerled', 'akku', 'lsaus', 'hperkennung', 'wecker', 'akkumessung', 'usbc'];

function wahlen() {
  const out = [];
  for (const platine of PLATINEN)
    for (const ansicht of ['oben', 'unten'])
      for (const tasten of [3, 5])
        for (const extras of [[], ALLE_EXTRAS]) out.push({ platine, ansicht, tasten, kh: 'platine', nano: 'nano', extras });
  return out;
}

/** Pieces in view that something else lies on; empty when all are seen. */
function verdeckt(page) {
  return page.evaluate(() => {
    const fest = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const p = getComputedStyle(e).position;
        if (p === 'sticky' || p === 'fixed' || e.matches('.leiste, .kopf, .toasts')) return true;
      }
      return false;
    };
    // The part of an element its scrolling boxes leave in view.
    const sichtbar = (el) => {
      let r = el.getBoundingClientRect();
      let [l, t, rr, b] = [r.left, r.top, r.right, r.bottom];
      for (let e = el.parentElement; e; e = e.parentElement) {
        if (getComputedStyle(e).overflow === 'visible') continue;
        const c = e.getBoundingClientRect();
        [l, t, rr, b] = [Math.max(l, c.left), Math.max(t, c.top), Math.min(rr, c.right), Math.min(b, c.bottom)];
      }
      [l, t, rr, b] = [Math.max(l, 0), Math.max(t, 0), Math.min(rr, innerWidth), Math.min(b, innerHeight)];
      return rr - l > 6 && b - t > 6 ? [l, t, rr, b] : null;
    };
    const out = [];
    const stuecke = document.querySelectorAll('.lp-neu :is(p, li, h1, h2, h3, figcaption, summary, label, button, a, select, .lp-chip, svg.lp-svg, svg.lp-schema, svg.lp-sketch)');
    for (const el of stuecke) {
      if (!el.getClientRects().length || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // The inside of a closed <details> is not drawn, though it keeps its boxes.
      const zu = el.closest('details:not([open])');
      if (zu && !zu.querySelector(':scope > summary').contains(el)) continue;
      const s = sichtbar(el);
      if (!s) continue;
      for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5]]) {
        const x = s[0] + (s[2] - s[0]) * fx;
        const y = s[1] + (s[3] - s[1]) * fy;
        const hit = document.elementFromPoint(x, y);
        if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
        if (fest(hit) && !fest(el)) continue;
        // Text in a list item or a label hits its own words' box.
        if (hit.closest('li, label, button, a, summary') === el.closest('li, label, button, a, summary') && el.closest('li, label, button, a, summary')) continue;
        out.push(`${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''} „${(el.textContent ?? '').trim().slice(0, 30)}“ unter ${hit.tagName.toLowerCase()}.${hit.getAttribute('class') ?? ''} „${(hit.textContent ?? '').trim().slice(0, 30)}“`);
        break;
      }
    }
    return out;
  });
}

export async function loetplanAlle(browser) {
  console.log('loetplan-alle: every board on a phone, upright and sideways, nothing lies over anything');
  for (const [lage, width, height] of [
    ['hoch', 411, 800],
    ['quer', 851, 393],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625, locale: 'de-DE' });
    await context.addInitScript(() => sessionStorage.setItem('tonuino-studio:handheld-look-around', '1'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(`${APP_URL}#/werkstatt`);
    for (const wahl of wahlen()) {
      const was = `loetplan-alle ${lage} ${wahl.platine} ${wahl.ansicht} ${wahl.tasten} Tasten${wahl.extras.length ? ' alle Extras' : ''}`;
      await page.evaluate((w) => localStorage.setItem('tonuino-studio:loetplan', JSON.stringify(w)), wahl);
      await page.goto(`${APP_URL}#/werkstatt`);
      await page.goto(`${APP_URL}#/werkstatt/loetplan`);
      await page.reload();
      await page.locator('.lp-neu svg').first().waitFor();
      await page.waitForTimeout(350);
      const funde = [];
      for (const wo of [0, 0.5, 1]) {
        await page.evaluate((wo) => {
          for (const e of document.querySelectorAll('.lp-neu, .lp-neu .lp-rechts, .lp-neu .lp-wahl')) e.scrollTop = (e.scrollHeight - e.clientHeight) * wo;
          document.scrollingElement.scrollTop = (document.scrollingElement.scrollHeight - innerHeight) * wo;
        }, wo);
        await page.waitForTimeout(150);
        for (const f of await verdeckt(page)) funde.push(`${wo}: ${f}`);
      }
      check(!funde.length, `${was}: nothing lies over anything`, funde.slice(0, 4));
      if (funde.length) await shot(page, `loetplan-alle-${lage}-${wahl.platine}-${wahl.ansicht}-${wahl.tasten}-${wahl.extras.length}`);
      const quer = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(quer <= 0, `${was}: no sideways scrolling of the page`, quer);
    }
    noErrors(errors, `loetplan-alle ${lage}: no errors on the page`);
    await context.close();
  }
  return failed();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const browser = await launch();
  try {
    await loetplanAlle(browser);
  } finally {
    await browser.close();
  }
  process.exit(failed() ? 1 : 0);
}
