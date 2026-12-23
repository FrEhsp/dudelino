// Wünsche vom 14.11. (GTK 0.4.26): Doppelklick auf einen Ordner in „Meine Box“ spielt ihn ab dem ersten Titel,
// „Keine“ nimmt alle Haken und leert das Blatt.
//   LOETPLAN_GESAMT=off SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir /tmp/bs-st --emptyOutDir
//   DIST=/tmp/bs-st BENCH_CARD=mia node scripts/bs/klick-wuensche-1411.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR ? new Set(process.env.NUR.split(',')) : null;
const teil = async (name, f) => { if (nur && !nur.has(name)) return; console.log(`-- ${name}`); try { await f(); } catch (e) { fehler++; console.log(`FEHL ${name}: ${e.message.split('\n')[0]}`); } };
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);

/** Desktop with Mias Box; touch (phone browser: no SD card there) with own pictures. */
async function neu(groesse = [1366, 768], touch = false) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, serviceWorkers: 'block' });
  if (!touch) await ctx.addInitScript(PROBE);
  // The page's own file chooser (an <input>), so that Playwright can answer it.
  await ctx.addInitScript(() => { for (const o of [window, Window.prototype]) { delete o.showOpenFilePicker; delete o.showSaveFilePicker; } });
  const p = await ctx.newPage();
  // Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
  p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  if (touch) {
    await p.goto(`${server.url}bootstrap.html`);
    await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
    await p.locator('.start-gross, .start-knoepfe .btn:has(.bi-printer)').first().tap();
    await p.waitForSelector('.sticker-fuss');
    await warte(p, 800);
    const farben = ['#c0392b', '#2e86c1', '#27ae60', '#8e44ad', '#d35400', '#16a085', '#2c3e50', '#f39c12', '#7f8c8d', '#e84393', '#00b894', '#6c5ce7'];
    const bilder = [];
    for (const [i, f] of farben.entries()) bilder.push(await bild(p, `Bild ${String(i + 1).padStart(2, '0')}.png`, f));
    const [wahl] = await Promise.all([p.waitForEvent('filechooser'), p.getByText('Eigene Bilder …').first().tap()]);
    await wahl.setFiles(bilder);
  } else {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
    await p.goto(`${server.url}bootstrap.html`);
    await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
    await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
    await p.locator('nav.view-switcher, nav.view-switcher-bar').first().getByText('Sticker').first().click();
  }
  await p.waitForSelector('.sticker-fuss');
  await p.waitForSelector('.sheet-hit:not(.empty)', { timeout: 30000 });
  await warte(p, 1200);
  return { p, ctx };
}


await teil('sticker', async () => {
  const { p, ctx } = await neu([1366, 768], false);
  const haken = () => p.locator('.auswahl-zeile input[type=checkbox]:checked').count();
  await p.locator('.sticker-kopf').getByRole('button', { name: 'Keine', exact: true }).click(); await warte(p, 1200);
  ok(await haken() === 0, '„Keine“ nimmt alle Haken');
  ok(await p.locator('.sheet-hit').count() === 0, 'Das Blatt ist leer');
  await p.locator('#sticker-teil-papier').click(); await warte(p, 300); await p.locator('#sticker-teil-sticker').click(); await warte(p, 600);
  ok(await haken() === 0, 'Nach dem Blick auf „Papier“ weiter keine Haken');
  await ctx.close();
});

await teil('doppelklick', async () => {
  const { p, ctx } = await neu([1366, 768], false);
  await p.locator('nav.view-switcher, nav.view-switcher-bar').first().getByText('Meine Box').first().click(); await warte(p, 1500);
  const kachel = p.locator('.shelf-card').nth(2);
  const name = (await kachel.locator('.name').innerText()).trim();
  await kachel.dblclick(); await warte(p, 2500);
  const knopf = p.locator('button[aria-label$="anhalten"]');
  ok(await knopf.count() === 1 && (await knopf.getAttribute('aria-label')).includes(name), `Doppelklick spielt den Ordner (${await knopf.first().getAttribute('aria-label').catch(() => 'nichts')})`);
  ok((await knopf.getAttribute('aria-label')).includes('1'), 'ab dem ersten Titel');
  await ctx.close();
});

await browser.close(); await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
