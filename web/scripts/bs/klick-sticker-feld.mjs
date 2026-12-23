// Sticker drucken (GTK 0.4.12): Klick auf ein leeres Feld öffnet ein Menü mit „Bis hier abgezogen“,
// „Nur dieses abgezogen“, „Cover suchen …“ und „Eigenes Bild …“; „Nur dieses abgezogen“ markiert das Feld, „Wieder frei“ gibt es frei; Escape schließt das Menü. Dazu der Schalter „Dauer“.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-sticker-feld.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const c = await ensureCard();
const server = await serve(dist, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
await ctx.addInitScript(PROBE);
const p = await ctx.newPage();
let fehler = 0;
const fehl = (w) => { fehler++; console.log(`FEHL ${w}`); };
p.on('pageerror', (e) => fehl(`Seitenfehler: ${e.message}`));
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
await p.evaluate(() => window.__bsFoto.zeige('stickerpapier', 'round-30'));
await p.waitForSelector('.sheet-hit.empty:not(.used)', { timeout: 20000 });
await p.waitForTimeout(800);

const feld = p.locator('.sheet-hit.empty:not(.used)').first();
await feld.click();
const menu = p.locator('ul.dropdown-menu[role=menu][aria-label^="Etikett"]');
if (!(await menu.isVisible().catch(() => false))) fehl('Kein Menü am leeren Feld');
else {
  const punkte = (await menu.locator('.dropdown-item').allTextContents()).map((t) => t.trim());
  console.log(`Menü: ${punkte.join(' | ')}`);
  if (punkte.join() !== 'Bis hier abgezogen,Nur dieses abgezogen,Cover suchen …,Eigenes Bild …') fehl(`Menü am leeren Feld: ${punkte.join(' | ')}`);
  const b = await menu.boundingBox();
  if (!b || b.x < 0 || b.y < 0 || b.x + b.width > 1366 || b.y + b.height > 768) fehl(`Menü ragt aus dem Fenster: ${JSON.stringify(b)}`);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(150);
  if (await menu.isVisible().catch(() => false)) fehl('Escape schließt das Menü nicht');
  const vorher = await p.locator('.sheet-hit.empty.used').count();
  await feld.click();
  await menu.locator('.dropdown-item', { hasText: 'Nur dieses abgezogen' }).click();
  await p.waitForTimeout(300);
  const nachher = await p.locator('.sheet-hit.empty.used').count();
  console.log(`Abgezogen: ${vorher} -> ${nachher}`);
  if (nachher !== vorher + 1) fehl('„Nur dieses abgezogen“ markiert das Feld nicht');
  // „Cover suchen …“ öffnet den Dialog.
  const frei = p.locator('.sheet-hit.empty:not(.used)').first();
  await frei.scrollIntoViewIfNeeded();
  await frei.click();
  await p.waitForTimeout(200);
  await menu.locator('.dropdown-item', { hasText: 'Cover suchen' }).click({ timeout: 5000 });
  const dlg = p.locator('.modal [role=dialog][aria-label="Cover suchen"]');
  if (!(await dlg.waitFor({ timeout: 5000 }).then(() => true).catch(() => false))) fehl('„Cover suchen …“ öffnet keinen Dialog');
  await p.keyboard.press('Escape');
}

// „Dauer“ unter „Aussehen“ nach „Nummer“ (GTK 0.4.15); only where it shows: „Kassette“ on a sticker with a title, not round ones.
await p.evaluate(() => window.__bsFoto.zeige('stickerpapier', 'herma-5028'));
await p.waitForTimeout(500);
await p.evaluate(() => window.__bsFoto.zeige('stickerteil', 'aussehen'));
await p.waitForTimeout(800);
const zeilen = (await p.locator('.sticker-leiste .row-title').allTextContents()).map((t) => t.trim());
const n = zeilen.indexOf('Nummer');
if (n < 0 || zeilen[n + 1] !== 'Dauer') fehl(`Schalter „Dauer“ nicht nach „Nummer“ (${zeilen.slice(Math.max(0, n - 1), n + 3).join(', ')})`);
await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
