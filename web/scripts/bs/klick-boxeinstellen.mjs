// Werkstatt › Box einstellen (Audit-Runde 1, E6): Nach einer Wahl stehen die Schritte an der Box im Bild: ab 1100 px
// rechts neben der Wahl, schmaler über den Knopf „… Schritte ansehen“ in der Fußzeile.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-boxeinstellen.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };

/** Is the first numbered step inside the window, above the bottom bar? */
const ersterSchrittImBild = (p) => p.evaluate(() => {
  const nr = document.querySelector('.nav-page .schritt-nr');
  if (!nr) return 'kein Schritt';
  const r = nr.getBoundingClientRect();
  const fuss = document.querySelector('.nav-page .be-fuss')?.getBoundingClientRect().top ?? innerHeight;
  return r.top >= 0 && r.bottom <= fuss && r.left >= 0 && r.right <= innerWidth ? true : `Schritt bei y=${Math.round(r.top)}, Fuß bei ${Math.round(fuss)}`;
});

for (const [w, h] of [[1366, 768], [2000, 1250], [390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.evaluate(() => window.__bsFoto.zeige('einstellen', 'satz'));
  await p.waitForTimeout(1500);
  const was = `${w}x${h}`;
  if (w > 1100) {
    const sicht = await ersterSchrittImBild(p);
    ok(sicht === true, `${was}: Schritte gleich im Bild (${sicht})`);
  } else {
    const knopf = p.locator('.nav-page .be-fuss').getByRole('button', { name: /Schritte? ansehen$/ });
    if (ok(await knopf.count() === 1, `${was}: Knopf „… Schritte ansehen“ in der Fußzeile`)) {
      await knopf.click();
      await p.waitForTimeout(1200);
      const sicht = await ersterSchrittImBild(p);
      ok(sicht === true, `${was}: nach dem Knopf Schritte im Bild (${sicht})`);
    }
  }
  await ctx.close();
}
await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
