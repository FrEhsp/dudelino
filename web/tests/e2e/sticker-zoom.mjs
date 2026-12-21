/**
 * Zoom on the sticker sheet (Frank 6.11.2026: „Ein Zoomen ist … bei den
 * Stickern weiterhin nicht möglich“): wheel where the pointer is, + and −,
 * „Ganz“ back, the sheet drawn sharp at the new size, the level kept.
 */
import { check, noErrors, openApp, shown } from './lib.mjs';

export async function stickerZoom(browser) {
  console.log('sticker zoom');
  const { page, context, errors } = await openApp(browser, { width: 1440, height: 900, hash: '#/sticker' });
  try {
    const box = shown(page).locator('.zoom-box');
    await box.waitFor();
    const state = () =>
      box.evaluate((el) => {
        const f = el.querySelector('.zoom-flaeche');
        const c = el.querySelector('canvas');
        return { zoomed: el.classList.contains('gezoomt'), w: Math.round(el.querySelector('.sheet-preview').getBoundingClientRect().width), view: f.clientWidth, left: f.scrollLeft, canvas: c.width };
      });
    const start = await state();
    check(!start.zoomed && start.w === start.view, 'sticker zoom: the whole sheet at first', start);
    const r = await box.boundingBox();
    await page.mouse.move(r.x + r.width * 0.25, r.y + r.height * 0.25);
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(300);
    const wheeled = await state();
    check(wheeled.zoomed && wheeled.w > start.w * 1.3, 'sticker zoom: the wheel zooms in', wheeled);
    check(wheeled.left > 0, 'sticker zoom: the spot under the pointer stays in view', wheeled);
    check(wheeled.canvas > start.canvas * 1.3, 'sticker zoom: the sheet is drawn anew, sharp', { start, wheeled });
    await box.getByRole('button', { name: 'Größer' }).click();
    check((await state()).w > wheeled.w, 'sticker zoom: + goes further in');
    await page.reload();
    await shown(page).locator('.zoom-box').waitFor();
    check(await shown(page).locator('.zoom-box').evaluate((el) => el.classList.contains('gezoomt')), 'sticker zoom: the level is kept for the next visit');
    await shown(page).locator('.zoom-box').getByRole('button', { name: 'Ganz' }).click();
    const back = await state();
    check(!back.zoomed && back.w === start.w, 'sticker zoom: „Ganz“ shows the whole sheet again', back);
    noErrors(errors, 'sticker zoom');
  } finally {
    await context.close();
  }
}
