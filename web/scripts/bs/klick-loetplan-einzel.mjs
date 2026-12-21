// Lötplan (13.11.: jedes Extra hat einen Plan, Quellen mit Link): keine Gruppe „Extras ohne Plan“ mehr; ein Extra, das nicht im
// Gesamtplan steckt (hier „Kein Knacken“), hat unter „Teile“ „Plan zeigen“, das seinen Einzelplan mit Zoom öffnet.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-loetplan-einzel.mjs [Fotoordner]
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const fotos = process.argv[2];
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
await p.evaluate(() => window.__bsFoto.zeige('loetplan', 'frei-3-keine-nano|lsaus'));
await p.waitForSelector('.zoom-flaeche img', { timeout: 15000 });
await p.waitForTimeout(1200);

const titel = (await p.locator('.lp-links .row-title').allTextContents()).map((t) => t.trim());
if (titel.some((t) => t === 'Extras ohne Plan')) fehl('Gruppe „Extras ohne Plan“ ist noch da');
if (await p.getByText('Ohne Fritzing-Plan', { exact: false }).count()) fehl('Text „Ohne Fritzing-Plan“ ist noch da');
if (await p.getByText('Wecker', { exact: false }).count()) fehl('Wecker-Start ist noch da');
if (fotos) await p.screenshot({ path: `${fotos}/einzel-auswahl.png` });

// Quellen (Frank 13.11.): Grundplan und Extra mit Forum-Beiträgen als Link.
const quellen = await p.evaluate(() => [...document.querySelectorAll('.lp-links .group-title, .lp-links h2, .lp-links [class*=title]')].map((h) => h.textContent.trim()).filter((t) => t.startsWith('Quellen')));
console.log(`Quellen: ${quellen.join(', ')}`);
if (!quellen.includes('Quellen: Grundplan') || !quellen.some((q) => /Knacken/.test(q))) fehl('Quellen für Grundplan und Extra fehlen');
const links = await p.locator('.lp-links button.list-group-item', { has: p.locator('.bi-box-arrow-up-right, [class*=box-arrow-up-right]') }).count();
if (links < 2) fehl(`Zu wenige Quellen-Links (${links})`);
const teil = p.locator('.lp-links .list-group-item', { hasText: 'Knacken' }).last();
await teil.click().catch(() => undefined);
await p.waitForTimeout(300);
const knopf = p.getByRole('button', { name: 'Plan zeigen' }).first();
if (!(await knopf.count())) fehl('„Plan zeigen“ fehlt bei „Kein Knacken“');
else {
  await knopf.click();
  const bild = await p.waitForFunction(() => { const i = [...document.querySelectorAll('.zoom-flaeche img')].at(-1); return i && i.complete && i.naturalWidth > 0 ? i.dataset.src : null; }, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => null);
  console.log(`Einzelplan: ${bild}`);
  if (!bild || !/extras\/TonUINO-Extra-lsaus-frei-nano-3Tasten\.png$/.test(bild)) fehl(`Einzelplan falsch: ${bild}`);
  await p.waitForTimeout(800);
  const vektor = await p.evaluate(() => [...document.querySelectorAll('.zoom-flaeche img')].at(-1)?.src.startsWith('blob:'));
  if (!vektor) fehl('Einzelplan ohne Vektorbild');
  if (fotos) await p.screenshot({ path: `${fotos}/einzel-plan.png` });
}
await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
