// Lötplan: Vektorbild statt PNG, nur Strg+Mausrad zoomt (Frank 13.11.: doch nicht das Rad allein), Extras haben einen Tooltip (Frank 13.11.).
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-loetplan-rad.mjs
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
await p.evaluate(() => window.__bsFoto.zeige('loetplan', 'classic'));
await p.waitForFunction(() => document.querySelector('.zoom-flaeche img')?.complete, null, { timeout: 15000 });
// Vektorfassung (.svgz) ersetzt das PNG, sobald sie da ist.
const vektor = await p.waitForFunction(() => { const i = document.querySelector('.zoom-flaeche img'); return i?.src.startsWith('blob:') && i.complete && i.naturalWidth > 0 ? i.naturalWidth : null; }, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => null);
console.log(`Vektorbild: ${vektor ? `da (${vektor} px breit)` : 'fehlt'}`);
if (!vektor) fehl('Lötplan zeigt nicht die Vektorfassung');
const prozent = () => p.evaluate(() => (document.body.innerText.match(/(\d+) %/) ?? [])[1] ?? '100');
const vorher = await prozent();
const f = await p.$('.zoom-flaeche');
const bb = await f.boundingBox();
await p.mouse.move(bb.x + bb.width * 0.7, bb.y + bb.height * 0.4);
await p.mouse.wheel(0, -300);
await p.waitForTimeout(100);
const ohne = await prozent();
console.log(`Rad allein: ${vorher} % -> ${ohne} %`);
if (ohne !== vorher) fehl('Rad ohne Strg zoomt (Frank 13.11.: nur Strg+Rad)');
await p.keyboard.down('Control');
for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(60); }
await p.keyboard.up('Control');
const mit = await prozent();
console.log(`Strg+Rad: ${vorher} % -> ${mit} %`);
if (!(Number(mit) > Number(vorher))) fehl('Strg+Rad zoomt nicht');
const gruppen = await p.evaluate(() => [...document.querySelectorAll('.lp-links h2, .lp-links .group-title, .lp-links [class*=title]')].map((h) => h.textContent.trim()).filter((t) => t.startsWith('Extras')));
console.log(`Gruppen: ${gruppen.join(', ')}`);
// 13.11.: jedes Extra hat einen Plan, also wieder eine Gruppe „Extras“.
if (gruppen.join() !== 'Extras') fehl(`Gruppe „Extras“ erwartet, da: ${gruppen.join(', ')}`);
if (await p.getByText('Ohne Fritzing-Plan, nur Beschreibung').count()) fehl('Untertitel „Ohne Fritzing-Plan“ noch da');
const tips = await p.evaluate(() => [...document.querySelectorAll('.lp-links label[title]')].map((l) => l.getAttribute('title')));
console.log(`${tips.length} Extras mit Tooltip, z. B. „${tips[0]}“`);
if (tips.length < 5) fehl('Tooltips fehlen');
await browser.close(); await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
