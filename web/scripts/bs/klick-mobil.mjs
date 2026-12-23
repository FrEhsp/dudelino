// Handy quer, hochkant, Tablet, 400 % vergrößert und doppelte Schrift (Bewertung Web 22.12.2026, Nr. 5 bis 9; Messung, Fund 10).
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-mobil.mjs   (nur einige: NUR=quer,tablet)
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
let browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR?.split(',');
const teil = async (n, f) => { if (nur && !nur.includes(n)) return; try { await f(); } catch (e) { ok(false, `${n}: ${String(e.message).split('\n')[0]}`); } };
const w = (p, ms = 500) => p.waitForTimeout(ms);
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
async function neu(breit, hoch, karte = true) {
  const ctx = await browser.newContext({ viewport: { width: breit, height: hoch }, hasTouch: true, isMobile: !karte, serviceWorkers: 'block', ...(karte ? { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' } : {}) });
  if (karte) await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  // Playwrights serviceWorkers: 'block' stolpert im abgeschotteten Rahmen der Cover-Suche; das ist kein Fehler der Seite.
  p.on('pageerror', (e) => /'serviceWorker' property/.test(e.message) || ok(false, `Seitenfehler: ${e.message}`));
  if (karte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (karte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await w(p);
  return { p, ctx };
}
/** Wie viele davon ganz zu sehen sind: im Fenster und nicht zugedeckt. */
const ganz = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => {
  const r = e.getBoundingClientRect(), x = r.left + r.width / 2;
  return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && [r.top + 4, r.bottom - 4].every((y) => { const t = document.elementFromPoint(x, y); return !!t && e.contains(t); });
}).length, sel);
const quer = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const mass = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.left), Math.round(r.right)]; }), sel);

await teil('quer', async () => { // Nr. 5: Reiter oben, mehr Zeilen, Dialoge im Vollbild, Hauptknöpfe daneben
  const { p, ctx } = await neu(844, 390);
  ok(await p.locator('.view-switcher-bar').count() === 0 && await ganz(p, '.headerbar .view-switcher .btn') === 4, 'quer: vier Reiter im Kopf, keine Leiste unten');
  ok(await ganz(p, '.shelf-card') >= 4 && await p.getByRole('button', { name: 'Titel hinzufügen' }).isVisible(), `quer: ${await ganz(p, '.shelf-card')} Ordner und „Titel hinzufügen“ ohne Rollen`);
  await zeige(p, 'fach', '2'); await w(p, 1000);
  ok(await ganz(p, '.titel-zeile') >= 4 && await ganz(p, '.fach-knoepfe .btn') === 2, `quer: Ordner zeigt ${await ganz(p, '.titel-zeile')} Titel und beide Knöpfe`);
  await p.locator('.titel-liste').getByRole('button', { name: 'Auswählen' }).tap(); await w(p);
  await p.locator('.titel-zeile').first().tap(); await w(p);
  ok(await ganz(p, '.titel-zeile') >= 3, `quer: beim Auswählen ${await ganz(p, '.titel-zeile')} Titel zu sehen`);
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await w(p);
  await zeige(p, 'sticker'); await w(p, 1500);
  ok(await ganz(p, '.auswahl-zeile') >= 3 && await ganz(p, '.sticker-fuss .btn') >= 1, `quer: Sticker-Liste zeigt ${await ganz(p, '.auswahl-zeile')} Zeilen und die Hauptknöpfe`);
  for (const [n, a, knopf] of [['anpassen', '', 'Übernehmen'], ['karte', '', 'Karte ist fertig'], ['titelhinzu', 'ansehen', 'Auf die SD-Karte übertragen']]) {
    await zeige(p, n, a); await w(p, 1500);
    const [d] = await mass(p, '.modal-content');
    const k = await p.locator('.modal-content').getByRole('button', { name: knopf }).boundingBox();
    ok(d[0] === 844 && d[1] === 390 && k && k.y < 60, `quer: „${knopf}“ im Vollbild oben neben dem Titel (${d.slice(0, 2)}, y=${Math.round(k?.y ?? -1)})`);
    ok(await quer(p) === 0, `quer: ${n} ohne Querrollen`);
    await p.goBack(); await w(p, 700);
  }
  await ctx.close();
});
await teil('klein', async () => { // kleine Handys quer
  for (const [b, h] of [[667, 375], [640, 360], [568, 320]]) {
    const { p, ctx } = await neu(b, h);
    ok(await ganz(p, '.headerbar .view-switcher .btn') === 4 && await quer(p) === 0, `${b}x${h}: vier Reiter im Kopf`);
    await zeige(p, 'sticker'); await w(p, 1200);
    ok(await ganz(p, '.sticker-fuss .btn-primary') === 1 && await ganz(p, '.auswahl-zeile') >= 1, `${b}x${h}: Liste (${await ganz(p, '.auswahl-zeile')}) und Hauptknopf zu sehen`);
    await ctx.close();
  }
});
await teil('zoom', async () => { // 1280x1024 auf 400 % vergrößert
  const { p, ctx } = await neu(320, 256);
  ok(await ganz(p, '.headerbar .view-switcher .btn') === 4 && await p.getByRole('button', { name: 'Werkstatt' }).count() === 1, '400 %: vier Reiter als Symbole, mit Namen für Vorleser');
  await zeige(p, 'sticker'); await w(p, 1200);
  await p.locator('.auswahl-zeile').nth(2).scrollIntoViewIfNeeded(); await w(p);
  ok(await ganz(p, '.auswahl-zeile') >= 1 && await quer(p) === 0, '400 %: Sticker-Liste nicht verdeckt');
  await p.locator('.sticker-fuss .btn-primary').scrollIntoViewIfNeeded(); await w(p);
  ok(await ganz(p, '.sticker-fuss .btn-primary') === 1, '400 %: Hauptknopf erreichbar');
  await zeige(p, 'loetplan'); await w(p, 1200);
  ok((await p.locator('.lp-bild').boundingBox()).y < 100, '400 %: Lötplan oben');
  await ctx.close();
});
await teil('handy', async () => { // Nr. 6, 7, 9
  const { p, ctx } = await neu(390, 844, false);
  const [m] = await mass(p, '.headerbar [aria-label="Hauptmenü"]');
  ok(m[0] >= 44 && m[1] >= 44, `Handy: Hauptmenü ${m[0]}x${m[1]}`);
  await p.getByRole('button', { name: 'Hauptmenü' }).tap(); await w(p);
  const punkte = await p.locator('.dropdown-menu.show').innerText();
  ok(!/Tastenkürzel/.test(punkte) && /Hilfe/.test(punkte), 'Handy: Menü ohne „Tastenkürzel“');
  await p.keyboard.press('Escape');
  await zeige(p, 'loetplan'); await w(p, 1200);
  const plan = await p.locator('.zoom-flaeche').boundingBox(), wahl = await p.locator('.lp-links').boundingBox();
  ok(plan.width > 350 && wahl.y > plan.y + plan.height && await p.locator('.lp-links').getByText('Platine', { exact: true }).isVisible(), 'Handy: unter dem Plan steht die Box zur Wahl');
  await ctx.close();
});
await teil('tablet', async () => { // Nr. 8
  const { p, ctx } = await neu(768, 1024);
  await zeige(p, 'fach', '2'); await w(p, 1000);
  const pf = await mass(p, '.titel-zeile .zeilen-pfeile .btn-icon');
  if (pf.length) ok(pf[0][0] >= 44 && pf[0][1] >= 44 && pf[1][2] - pf[0][3] >= 8, `Tablet: „Nach oben“ und „Nach unten“ ${pf[0][0]}x${pf[0][1]}, Abstand ${pf[1][2] - pf[0][3]}`);
  const felder = await mass(p, '.split-sidebar .entry-row input');
  ok(felder.length > 0 && felder.every((f) => f[1] >= 44), `Tablet: Namensfelder ${felder.map((f) => f[1])} px hoch`);
  await zeige(p, 'sticker'); await w(p, 1200);
  const eng = (await mass(p, '.blatt-leiste .btn-icon')).filter((b) => b[0] < 44 || b[1] < 44);
  ok(!eng.length, `Tablet: Knöpfe über dem Blatt ab 44 px (${JSON.stringify(eng)})`);
  await ctx.close();
});
await teil('schrift', async () => { // Schrift im Browser auf 200 %
  await browser.close();
  browser = await chromium.launch({ args: ['--blink-settings=defaultFontSize=32'] });
  const { p, ctx } = await neu(390, 844);
  const ueber = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), k = b.getBoundingClientRect(); return t.left < k.left - 1 || t.right > k.right + 1; }).map((b) => b.textContent), sel);
  ok(!(await ueber('.view-switcher-bar .btn')).length, `200 % Schrift: Reiter unten passen (${await ueber('.view-switcher-bar .btn')})`);
  await zeige(p, 'sticker'); await w(p, 1200);
  ok(!(await ueber('.sticker-teile .btn')).length && await quer(p) === 0, '200 % Schrift: die Teile von „Sticker“ überlappen nicht');
  ok(await ganz(p, '.sticker-fuss .btn-primary') === 1, '200 % Schrift: Hauptknopf zu sehen');
  await ctx.close();
});

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'Alles gut');
process.exit(fehler ? 1 : 0);
