// Sticker drucken (Kern GTK-Runde 3, Sticker 3): abgezogene Felder und verschobene Sticker gelten je Papier. Ein anderes
// Papier wählen und zurück bringt beides wieder, auch nach dem Neuladen.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-papierwechsel.mjs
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
const zieh = async (a, b) => {
  const A = await p.locator(`.sheet-hit[data-slot="${a}"]`).boundingBox(), B = await p.locator(`.sheet-hit[data-slot="${b}"]`).boundingBox();
  await p.mouse.move(A.x + A.width / 2, A.y + A.height / 2); await p.mouse.down();
  await p.mouse.move(B.x + B.width / 2, B.y + B.height / 2, { steps: 12 }); await w(200); await p.mouse.up(); await w(900);
};
const abziehen = async (slot) => {
  await p.locator(`.sheet-hit[data-slot="${slot}"]`).click(); await w(300);
  if (!(await p.locator('ul.dropdown-menu.show').count())) { await p.locator(`.sheet-hit[data-slot="${slot}"]`).click(); await w(300); }
  await p.locator('ul.dropdown-menu.show .dropdown-item', { hasText: /(Nur dieses|Schon) abgezogen/ }).click(); await w(600);
};
const papierFeld = () => p.locator('.sticker-leiste .combo-row', { hasText: 'Stickerpapier' }).locator('select');
const papier = async () => { const s = papierFeld(); return s.evaluate((e) => e.options[e.selectedIndex].text); };
const nimmPapier = async (name) => { await papierFeld().selectOption({ label: name }); await w(1500); };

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
await p.locator('#sticker-teil-papier').click(); await w(300);
await abziehen(6);
await zieh(1, 8);
const erstes = await papier();
const vorher = await blatt();
console.log(`${erstes}: ${vorher}`);
if (!/X/.test(vorher)) fehl('Feld 7 nicht abgezogen');

const namen = await papierFeld().evaluate((e) => [...e.options].filter((o) => !o.disabled).map((o) => o.text));
const anderes = namen.find((n) => n !== erstes);
await nimmPapier(anderes);
const dort = await blatt();
console.log(`${anderes}: ${dort}`);
if (/X/.test(dort)) fehl('Abgezogene Felder auf dem anderen Papier');
await nimmPapier(erstes);
const zurueck = await blatt();
console.log(`zurück:  ${zurueck}`);
if (zurueck !== vorher) fehl('Nach dem Wechsel zurück sind abgezogene oder verschobene Felder weg');

// Nach dem Neuladen: das andere Papier gewählt, dann zurück: die abgezogenen Felder sind wieder da.
await nimmPapier(anderes);
await p.reload();
await p.waitForFunction(() => window.__bsFoto && window.__bsFoto.bereit(), null, { timeout: 60000 });
await zumSticker();
await p.locator('#sticker-teil-papier').click(); await w(300);
if ((await papier()) !== anderes) fehl(`Nach dem Neuladen anderes Papier: ${await papier()}`);
await nimmPapier(erstes);
const neu = await blatt();
console.log(`neu geladen, zurück: ${neu}`);
const x = (b) => b.split(' | ').map((t, i) => (t === 'X' ? i : -1)).filter((i) => i >= 0).join(',');
if (x(neu) !== x(vorher)) fehl(`Abgezogene Felder nach dem Neuladen anders: ${x(neu)} statt ${x(vorher)}`);

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
