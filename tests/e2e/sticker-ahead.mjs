/**
 * „Sticker drucken“ built ahead, hidden, and then opened from the Werkstatt
 * while someone keeps tapping (Android, 0.6.0: the stickers on the sheet
 * stayed white). The stickers a hidden page asks for wait for a quiet moment
 * (src/ui/quiet.ts); once the page comes to the front they must be drawn at
 * once, not only after 1.5 s without a tap.
 *
 * Phone size, no card: own pictures, kept in the browser from a first visit.
 */
import { check, go, noErrors, openApp, shot, visitAgain } from './lib.mjs';

const STUBS = () => {
  window.showOpenFilePicker = async () => {
    const root = await navigator.storage.getDirectory();
    const album = await root.getDirectoryHandle('BILDER', { create: true });
    const out = [];
    for await (const h of album.values()) if (h.kind === 'file') out.push(h);
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
};

async function drawPictures(page) {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry('BILDER', { recursive: true }).catch(() => undefined);
    const album = await root.getDirectoryHandle('BILDER', { create: true });
    for (const [i, title] of ['Mondreise', 'Waldkonzert', 'Leuchtturm'].entries()) {
      const c = new OffscreenCanvas(400, 400);
      const g = c.getContext('2d');
      g.fillStyle = `hsl(${i * 110} 70% 40%)`;
      g.fillRect(0, 0, 400, 400);
      const h = await album.getFileHandle(`${i + 1} ${title}.png`, { create: true });
      const w = await h.createWritable();
      await w.write(await c.convertToBlob({ type: 'image/png' }));
      await w.close();
    }
  });
}

/** The pixel in the middle of label 1 of the sheet in the page `seite`. */
function middleOfLabel1(page, seite) {
  return page.evaluate((s) => {
    const c = document.querySelector(`.page-slot[data-seite="${s}"] .sheet-preview canvas`);
    if (!c || !c.width) return null;
    // HERMA 5028: label 1 at 18.64 / 21.5 mm, 83.8 × 50.8 mm, on A4.
    const x = Math.round(((18.64 + 41.9) / 210) * c.width);
    const y = Math.round(((21.5 + 25.4) / 297) * c.height);
    return [...c.getContext('2d').getImageData(x, y, 1, 1).data];
  }, seite);
}
const white = (px) => !px || (px[0] > 245 && px[1] > 245 && px[2] > 245);

export async function stickerAhead(browser) {
  console.log('"Sticker drucken" built ahead, opened while someone taps');
  const { context, page: first, errors } = await openApp(browser, { mode: 'direct', width: 412, height: 915, init: [{ fn: STUBS }], hash: '#/sticker' });
  try {
    await drawPictures(first);
    const here = first.locator('.page-slot:not(.page-slot-hidden)');
    // 0.7, a phone with nothing to print: the first step is „Cover suchen“, own pictures one tap further.
    const others = here.getByRole('button', { name: 'Andere Sticker …' });
    if (await others.isVisible().catch(() => false)) await others.click();
    await here.getByRole('button', { name: 'Bilder hinzufügen' }).first().click();
    await first.locator('.page-slot:not(.page-slot-hidden) .sheet-hit[data-slot="2"]:not(.empty)').waitFor({ timeout: 30_000 });
    // Kept in the browser (looseStore.ts), so the next visit has them.
    await first.waitForTimeout(1500);
    await go(first, '#/werkstatt');
    const page = await visitAgain(first, errors);

    // Someone taps every 0.9 s from now on: never 1.5 s quiet, but room for building pages ahead (0.6 s).
    let tapping = true;
    const taps = (async () => {
      while (tapping) {
        await page.keyboard.press('Shift');
        await page.waitForTimeout(900);
      }
    })();
    try {
      // Built ahead, hidden, its stickers asked for.
      await page.locator('.page-slot-hidden[data-seite="sticker"] .sheet-preview canvas').waitFor({ state: 'attached', timeout: 60_000 });
      await page.waitForTimeout(500);
      check(white(await middleOfLabel1(page, 'sticker')), 'while hidden and someone taps, the page built ahead waits with its stickers');
      await page.locator('nav.leiste').getByRole('link', { name: /Sticker/ }).click();
      await page.locator('.page-slot:not(.page-slot-hidden)[data-seite="sticker"]').waitFor();
      let px = null;
      for (let i = 0; i < 20 && white(px); i++) {
        await page.waitForTimeout(200);
        px = await middleOfLabel1(page, 'sticker');
      }
      check(!white(px), 'come to the front, its stickers are drawn at once, taps or not', px);
      await shot(page, 'sticker-vorgebaut-handy');
    } finally {
      tapping = false;
      await taps;
    }
    noErrors(errors);
  } finally {
    await context.close();
  }
}
