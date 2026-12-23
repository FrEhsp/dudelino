// Entdecken am Handy (Audit T20): die kleine Zeile unter einer Kachel („2 Teile · 1 Std. 30 Min.“) steht ganz da.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-entdecken-zeilen.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';
const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.addInitScript(PROBE);
const p = await ctx.newPage();
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto && window.__bsFoto.bereit(), null, { timeout: 60000 });
await p.evaluate(() => window.__bsFoto.zeige('entdecken', ''));
await p.waitForTimeout(4000);
const r = await p.evaluate(() => [...document.querySelectorAll('.quelle-kachel .caption')].map((e) => ({ t: e.textContent, cut: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1, h: e.clientHeight })));
console.log(r.length, 'Zeilen; abgeschnitten:', r.filter((x) => x.cut).map((x) => x.t).join(' | ') || 'keine');
const fehler = r.filter((x) => x.cut).length;
for (const x of r.filter((x) => x.cut)) console.log(`FEHL „${x.t}“ abgeschnitten`);
await browser.close(); await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
