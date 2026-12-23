// Sticker drucken nach dem Neuladen (Audit 1b S4): Auswahl, abgezogene Felder und verschobene Sticker bleiben
// (sheetStore). Dazu S6: „Erstes freies Etikett“ lässt einzeln abgezogene Felder dahinter abgezogen.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-sticker-neuladen.mjs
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
const w = (ms = 400) => p.waitForTimeout(ms);
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto && window.__bsFoto.bereit(), null, { timeout: 60000 });

const zumSticker = async () => {
  if (!(await p.locator('.sticker-fuss').count())) await p.locator('nav.view-switcher').getByText('Sticker drucken').click();
  await p.waitForSelector('.sticker-fuss', { timeout: 20000 });
  await w(1500);
};
/** Je Feld: Titel, „-“ (leer) oder „X“ (schon abgezogen). */
const blatt = () => p.evaluate(() => [...document.querySelectorAll('.sheet-preview .sheet-hit')].map((b) => b.classList.contains('empty') ? (b.classList.contains('used') ? 'X' : '-') : (b.getAttribute('aria-label') ?? '').replace(/^Etikett \d+: /, '').replace(/\. Anpassen$/, '')).join(' | '));
const welche = () => p.evaluate(() => `${document.querySelector('.sticker-zaehler span').textContent}: ${[...document.querySelectorAll('.auswahl-zeile')].filter((z) => z.querySelector('input').checked).map((z) => z.querySelector('.row-title').textContent).join(' | ')}`);
const zieh = async (a, b) => {
  const A = await p.locator(`.sheet-hit[data-slot="${a}"]`).boundingBox(), B = await p.locator(`.sheet-hit[data-slot="${b}"]`).boundingBox();
  await p.mouse.move(A.x + A.width / 2, A.y + A.height / 2); await p.mouse.down();
  await p.mouse.move(B.x + B.width / 2, B.y + B.height / 2, { steps: 12 }); await w(200); await p.mouse.up(); await w(900);
};
const abziehen = async (slot) => {
  await p.locator(`.sheet-hit[data-slot="${slot}"]`).click(); await w(300);
  // Am Rand des Blatts scrollt der Klick erst und schließt das Menü wieder: dann noch einmal.
  if (!(await p.locator('ul.dropdown-menu.show').count())) { await p.locator(`.sheet-hit[data-slot="${slot}"]`).click(); await w(300); }
  await p.locator('ul.dropdown-menu.show .dropdown-item', { hasText: /(Nur dieses|Schon) abgezogen/ }).click(); await w(600);
};

await zumSticker();
await p.getByRole('button', { name: 'Ganzes Blatt' }).click().catch(() => {}); await w(600);
// Nur die ersten fünf Ordner.
const nurFuenf = async () => {
  await p.locator('#sticker-teil-sticker').click(); await w(300);
  await p.locator('.sticker-kopf').getByRole('button', { name: 'Keine', exact: true }).click();
  for (const i of [0, 1, 2, 3, 4]) await p.locator('.auswahl-zeile').nth(i).locator('input[type=checkbox]').check();
  await w(1500);
};
await nurFuenf();
await abziehen(6);
await zieh(1, 8);
const vorher = { welche: await welche(), blatt: await blatt() };
console.log(`vorher:  ${vorher.welche} || ${vorher.blatt}`);
if (!/X/.test(vorher.blatt)) fehl('Feld 7 nicht abgezogen');

await p.reload();
await p.waitForFunction(() => window.__bsFoto && window.__bsFoto.bereit(), null, { timeout: 60000 });
await zumSticker();
const nachher = { welche: await welche(), blatt: await blatt() };
console.log(`nachher: ${nachher.welche} || ${nachher.blatt}`);
if (nachher.welche !== vorher.welche) fehl(`Auswahl nach dem Neuladen anders: ${nachher.welche}`);
if (nachher.blatt !== vorher.blatt) fehl('Blatt nach dem Neuladen anders (abgezogene oder verschobene Felder weg)');

// S6: das letzte leere Feld abziehen, dann „Erstes freies Etikett“ auf 3: Feld 1 und 2 abgezogen, Feld 7 und 10 bleiben es.
const leer = await p.evaluate(() => [...document.querySelectorAll('.sheet-preview .sheet-hit')].filter((b) => b.classList.contains('empty') && !b.classList.contains('used')).map((b) => Number(b.dataset.slot)));
const hinten = leer[leer.length - 1];
if (!leer.length) fehl('Kein leeres Feld mehr');
else {
  await abziehen(hinten);
  await p.locator('.angefangen > button').click(); await w(300);
  const spin = p.locator('.angefangen .row-item', { hasText: 'Erstes freies Etikett' });
  await spin.locator('button').last().click(); await w(300);
  await spin.locator('button').last().click(); await w(800);
  const used = await p.evaluate(() => [...document.querySelectorAll('.sheet-preview .sheet-hit.used')].map((b) => Number(b.dataset.slot) + 1));
  console.log(`Erstes freies Etikett = ${await spin.locator('input').inputValue()}, abgezogen: ${used.join(', ')}`);
  for (const f of [1, 2, 7, hinten + 1]) if (!used.includes(f)) fehl(`Feld ${f} nicht mehr abgezogen`);
}
await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
