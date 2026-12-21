/**
 * Phones held sideways and tablets, 901–1366 px wide (0.6.0 on Frank's phone
 * held sideways, some 914 px: every page sat in a column of 100 px, because
 * the rule for the old menu rail still split the window).
 * Checks: on each screen and page the content gets the whole width, and
 * the drawing of the box never lies over the words of an empty Musik page.
 */
import { APP_URL, check, failed, launch, noErrors, shot } from './lib.mjs';

const SIZES = [
  { width: 914, height: 412, name: 'phone-quer' },
  { width: 1280, height: 800, name: 'tablet-quer' },
];
const PAGES = ['#/musik', '#/karte', '#/sticker', '#/werkstatt', '#/'];

export async function handheldQuer(browser) {
  console.log('handheld-quer: phones sideways and tablets get the whole width');
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      locale: 'de-DE',
    });
    await context.addInitScript(() => sessionStorage.setItem('tonuino-studio:handheld-look-around', '1'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    for (const hash of PAGES) {
      await page.goto(`${APP_URL}${hash}`);
      await page.locator('.app .main').waitFor();
      await page.waitForTimeout(300);
      const w = await page.locator('.app .main').evaluate((m) => Math.round(m.getBoundingClientRect().width));
      check(w >= size.width - 20, `handheld-quer (${size.name}): ${hash} gets the whole width`, w);
      const covered = await page.evaluate(() => {
        const kiste = document.querySelector('.ablage.leer .kiste');
        const words = document.querySelector('.ablage.leer p');
        if (!kiste || !words || !kiste.getClientRects().length) return false;
        const a = kiste.getBoundingClientRect();
        const b = words.getBoundingClientRect();
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      });
      check(!covered, `handheld-quer (${size.name}): ${hash}: no drawing over the words`);
    }
    await shot(page, `handheld-quer-${size.name}`);
    noErrors(errors);
    await context.close();
  }
  return failed();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const browser = await launch();
  try {
    await handheldQuer(browser);
  } finally {
    await browser.close();
  }
  process.exit(failed() ? 1 : 0);
}
