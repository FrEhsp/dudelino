// Cover auswählen (Audit TG4): die Namen der Treffer sind so weit lesbar, dass man sie unterscheiden kann. Der Titel
// bricht um (bis drei Zeilen), der Urheber bis zwei; gekürzt wird erst danach. Gemessen am Handy und am Laptop.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-cover-treffer.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const c = await ensureCard();
const server = await serve(dist, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const fehl = (w) => { fehler++; console.log(`FEHL ${w}`); };
for (const [w, h] of [[390, 844], [1366, 768]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => fehl(`Seitenfehler: ${e.message}`));
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto && window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.evaluate(() => window.__bsFoto.zeige('dlg', 'cover.9'));
  const da = await p.waitForSelector('.cover-treffer .t', { timeout: 30000 }).then(() => true, () => false);
  if (!da) { fehl(`${w}x${h}: keine Treffer`); await ctx.close(); continue; }
  await p.waitForTimeout(1500);
  const m = await p.evaluate(() => [...document.querySelectorAll('.cover-treffer .btn')].map((b) => {
    const t = b.querySelector('.t'), a = b.querySelector('.a');
    const zeilen = (e) => (e ? Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)) : 0);
    const ganz = (e) => !e || (e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1);
    return { t: t?.textContent ?? '', tGanz: ganz(t), tZeilen: zeilen(t), a: a?.textContent ?? '', aGanz: ganz(a), breite: Math.round(t?.clientWidth ?? 0) };
  }));
  const gekuerzt = m.filter((x) => !x.tGanz);
  console.log(`${w}x${h}: ${m.length} Treffer, ${m[0]?.breite} px breit, Titel gekürzt: ${gekuerzt.length}, Urheber gekürzt: ${m.filter((x) => !x.aGanz).length}`);
  for (const x of gekuerzt) console.log(`   gekürzt: „${x.t}“ (${x.tZeilen} Zeilen)`);
  // Der Titel eines Treffers bis rund 45 Zeichen steht ganz da.
  for (const x of m) if (!x.tGanz && x.t.length <= 45) fehl(`${w}x${h}: Titel „${x.t}“ abgeschnitten`);
  for (const x of m) if (!x.aGanz && x.a.length <= 30) fehl(`${w}x${h}: Urheber „${x.a}“ abgeschnitten`);
  await ctx.close();
}
await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
