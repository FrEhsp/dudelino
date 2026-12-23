// Klick-Test „Zuschneiden wie GarageBand“ (Frank 14.11.2026): Wellenbild, Griff ziehen, Marke setzen, Stück herausschneiden,
// Rückgängig, Speichern, Rückgängig in der Meldung holt das Original zurück, „Original zurückholen“ im Dialog.
// DIST=/tmp/bs BENCH_CARD=mia node scripts/bs/klick-schnitt.mjs [OUTDIR]
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const out = process.argv[2] ?? '/tmp/klick-schnitt';
const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const warte = (p, ms = 300) => p.waitForTimeout(ms);

async function neu(groesse, dunkel) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, colorScheme: dunkel ? 'dark' : 'light' });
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
  await warte(p, 400);
  return { p, ctx };
}
const fach = (p) => p.locator('.split-sidebar');
async function oeffneSchnitt(p) {
  await p.locator('.shelf-card').first().click(); await warte(p, 600);
  const z = fach(p).locator('.titel-zeile').first();
  await z.getByRole('button', { name: /^Mehr zu/ }).click(); await warte(p, 200);
  await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Zuschneiden' }).first().click();
  await p.waitForSelector('.modal canvas.schnitt-welle', { timeout: 20000 }); await warte(p, 500);
}
const groesse = async (p) => p.evaluate(async () => { const f = window.__bsFoto; return f.dateiGroesse ? f.dateiGroesse() : null; });

for (const [g, dunkel, name] of [[[1366, 900], false, 'hell'], [[1366, 900], true, 'dunkel'], [[390, 844], false, 'handy']]) {
  const { p, ctx } = await neu(g, dunkel);
  await oeffneSchnitt(p);
  const cv = p.locator('.modal canvas.schnitt-welle');
  const b = await cv.boundingBox();
  ok(b && b.width > 250, `${name}: Wellenbild ${Math.round(b?.width)} px breit`);
  // Anfang-Griff ziehen
  await p.mouse.move(b.x + 1, b.y + 100); await p.mouse.down(); await p.mouse.move(b.x + 20, b.y + 100, { steps: 4 }); await p.mouse.move(b.x + b.width * 0.06, b.y + 100, { steps: 4 }); await p.mouse.up(); await warte(p);
  const knopf = p.locator('.modal .modal-footer .btn-suggested, .modal .modal-footer .btn').filter({ hasText: 'Speichern' }).first();
  ok(/Speichern \(/.test(await knopf.innerText()), `${name}: Anfang gezogen, ${await knopf.innerText()}`);
  // Marke setzen, Stück herausschneiden
  await p.mouse.click(b.x + b.width * 0.5, b.y + 100); await warte(p);
  await p.locator('.modal').getByRole('button', { name: 'Stück herausschneiden' }).click(); await warte(p);
  ok(await p.locator('.modal').getByText('Herausgeschnitten').count() > 0, `${name}: Stück herausgeschnitten`);
  await p.screenshot({ path: `${out}-${name}.png` });
  await p.keyboard.press('Control+z'); await warte(p);
  ok(await p.locator('.modal').getByText('Herausgeschnitten').count() === 0, `${name}: Strg+Z nimmt das Stück zurück`);
  if (name === 'hell') {
    // Zoom
    await p.locator('.modal').getByRole('button', { name: /Vergrößern/ }).click(); await warte(p);
    ok(await p.locator('.modal .schnitt-rollen').count() === 1, 'Vergrößert: Rollbalken da');
    // Speichern, dann Rückgängig in der Meldung
    await knopf.click();
    await p.waitForSelector('.modal canvas.schnitt-welle', { state: 'detached', timeout: 20000 }).catch(() => undefined);
    await warte(p, 800);
    const r = p.getByRole('button', { name: 'Rückgängig' }).last();
    ok(await r.isVisible().catch(() => false), 'Meldung mit „Rückgängig“');
    await p.screenshot({ path: `${out}-meldung.png` });
    await r.click(); await warte(p, 1500);
    ok(await p.getByText('ist wieder wie vor dem Schnitt').count() > 0, 'Rückgängig holt das Original zurück');
    // Noch einmal schneiden, Dialog wieder öffnen: „Original zurückholen“
    const z = fach(p).locator('.titel-zeile').first();
    if (!(await z.isVisible().catch(() => false))) { await p.locator('.shelf-card').first().click(); await warte(p, 600); }
    await z.getByRole('button', { name: /^Mehr zu/ }).click(); await warte(p, 200);
    await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Zuschneiden' }).first().click();
    await p.waitForSelector('.modal canvas.schnitt-welle'); await warte(p, 500);
    const b2 = await p.locator('.modal canvas.schnitt-welle').boundingBox();
    await p.mouse.move(b2.x + 1, b2.y + 100); await p.mouse.down(); await p.mouse.move(b2.x + b2.width * 0.1, b2.y + 100, { steps: 6 }); await p.mouse.up(); await warte(p);
    await p.locator('.modal .modal-footer .btn').filter({ hasText: 'Speichern' }).first().click(); await warte(p, 2000);
    await z.getByRole('button', { name: /^Mehr zu/ }).click(); await warte(p, 200);
    await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Zuschneiden' }).first().click(); await warte(p, 1500);
    const og = p.locator('.modal').getByRole('button', { name: 'Original zurückholen' });
    ok(await og.count() === 1, 'Dialog bietet „Original zurückholen“');
    await p.screenshot({ path: `${out}-original.png` });
    if (await og.count()) { await og.click(); await warte(p, 1500); ok(await p.getByText('ist wieder wie vor dem Schnitt').count() > 0, 'Original zurückgeholt'); }
  }
  await ctx.close();
}
await browser.close(); await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
