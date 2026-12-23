// Klick-Test nach dem Zusammenführen von Audit 2: was die Wünsche an fremde Dateien geändert haben.
// Nr. 5 (Sticker: ohne Schrift kein PDF, mit Schrift wie bisher), Nr. 9 (Karte einrichten ohne X, Escape schließt),
// Nr. 64 (Hilfe und Karte einrichten laden die Werkzeuge nicht mit; Links der Hilfe öffnen das Werkzeug trotzdem),
// Nr. 20 (Fehlermeldungen bleiben stehen).
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-zusammen-audit2.mjs   (nur einige: NUR=5,64)
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR ? process.env.NUR.split(',') : null;
const teil = (n) => !nur || nur.includes(n);

async function neu(o = {}) {
  const groesse = o.groesse ?? [1366, 768];
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await ctx.addInitScript(PROBE);
  // Speichern ohne Dateidialog: festhalten, welche Datei gespeichert würde.
  await ctx.addInitScript(() => {
    window.__gespeichert = [];
    window.showSaveFilePicker = async (a) => { window.__gespeichert.push(a?.suggestedName ?? '?'); return { createWritable: async () => ({ write: async () => {}, close: async () => {} }) }; };
  });
  if (o.ohneSchrift) await ctx.route(/\.(ttf|otf|woff2)(\?|$)/, (r) => r.abort());
  const p = await ctx.newPage();
  // Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
  p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  return { p, ctx };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const w = (p, ms = 400) => p.waitForTimeout(ms);
const dialoge = (p) => p.locator('.modal.d-block').count();
const oben = (p) => p.locator('.headerbar-title').last().innerText().catch(() => '');

/** Sticker drucken › „Als PDF speichern“ (fragt es nach fehlenden Covern: „So speichern“). */
async function pdfSpeichern(p) {
  await zeige(p, 'sticker'); await w(p, 1500);
  await p.getByRole('button', { name: 'Als PDF speichern' }).first().click();
  await w(p, 600);
  const so = p.getByRole('button', { name: 'So speichern' });
  if (await so.count()) await so.click();
  await p.waitForFunction(() => window.__gespeichert.length > 0 || [...document.querySelectorAll('body *')].some((e) => /nicht geladen/.test(e.textContent ?? '') && e.children.length === 0), null, { timeout: 30000 }).catch(() => {});
  await w(p, 500);
}

if (teil('5')) {
  {
    const { p, ctx } = await neu();
    await pdfSpeichern(p);
    ok((await p.evaluate(() => window.__gespeichert.length)) === 1, 'Nr. 5: mit Schrift wird das PDF gespeichert');
    await ctx.close();
  }
  {
    const { p, ctx } = await neu({ ohneSchrift: true });
    await pdfSpeichern(p);
    ok((await p.evaluate(() => window.__gespeichert.length)) === 0, 'Nr. 5: ohne Schrift wird nichts gespeichert');
    const text = (await p.locator('body').innerText()).match(/[^\n]*nicht geladen[^\n]*/)?.[0] ?? '';
    ok(/Schrift/.test(text), `Nr. 5: Meldung „${text}“`);
    await w(p, 6000);
    ok((await p.locator('body').innerText()).includes(text) && !!text, 'Nr. 5/20: die Meldung steht nach 6 s noch');
    await ctx.close();
  }
}

if (teil('9')) {
  const { p, ctx } = await neu();
  await zeige(p, 'karte'); await w(p, 1500);
  const kopf = p.locator('.modal.d-block .modal-header').first();
  ok(await kopf.isVisible(), 'Nr. 9: Karte einrichten offen');
  ok((await kopf.locator('.btn-close, [aria-label="Schließen"]').count()) === 0, 'Nr. 9: kein X neben „Schließen“');
  ok((await kopf.getByRole('button', { name: 'Schließen' }).count()) === 1, 'Nr. 9: „Schließen“ da');
  await p.keyboard.press('Escape'); await w(p);
  ok((await dialoge(p)) === 0, 'Nr. 9: Escape schließt');
  // Ein anderer Dialog behält sein X („Box umbenennen“ ist eine Frage, die hat nie eins: „Tastenkürzel“).
  await zeige(p, 'kuerzel'); await w(p, 800);
  ok((await p.locator('.modal.d-block .modal-header [aria-label="Schließen"]').count()) === 1, 'Nr. 9: andere Dialoge haben ihr X');
  await ctx.close();
}

if (teil('64')) {
  const { p, ctx } = await neu();
  const geladen = [];
  p.on('response', async (r) => { if (/\/assets\/.+\.js$/.test(r.url())) geladen.push({ url: r.url(), n: (await r.body().catch(() => Buffer.alloc(0))).length }); });
  const kb = () => Math.round(geladen.reduce((a, x) => a + x.n, 0) / 1024);
  const namen = () => geladen.map((x) => x.url.split('/').pop().replace(/-[\w-]{8}\.js$/, '')).join(' ');
  // Über das Hauptmenü wie ein Mensch: zeige() lädt für einen noch unbekannten Foto-Modus erst alle Teile mit.
  const ausMenue = async (was) => { await p.getByRole('button', { name: 'Hauptmenü' }).first().click(); await w(p); await p.locator('.dropdown-menu.show').getByText(was, { exact: true }).first().click(); };
  await w(p, 6000); geladen.length = 0;
  await ausMenue('Hilfe'); await w(p, 2000);
  ok(/Hilfe/.test(await oben(p)), 'Nr. 64: Hilfe offen');
  ok(kb() < 400, `Nr. 64: Hilfe lädt ${kb()} kB nach (vorher 735): ${namen()}`);
  ok(!/\b(ansagen|firmware|loetplan|aufbauen|boxeinstellen|bastler)\b/.test(namen()), 'Nr. 64: Hilfe lädt keine Werkzeuge mit');
  // Ein Link der Hilfe auf ein Werkzeug öffnet es trotzdem (über fenster.tsx); Links im Text haben href="#".
  await zeige(p, 'hilfe', 'box-bleibt-stumm'); await w(p, 1200);
  const link = p.locator('.nav-page a', { hasText: 'Box-Logbuch' }).last();
  const da = await link.count();
  ok(da > 0, 'Nr. 64: Link „Box-Logbuch“ in der Hilfe');
  if (da) {
    const vorher = await oben(p);
    await link.click(); await w(p, 2500);
    const jetzt = await oben(p);
    ok(jetzt !== vorher && /Logbuch/.test(jetzt), `Nr. 64: Link öffnet „${jetzt}“`);
  }
  await p.keyboard.press('Escape'); await w(p); await p.keyboard.press('Escape'); await w(p); await p.keyboard.press('Escape'); await w(p);
  await ctx.close();
}

if (teil('64')) {
  // Karte einrichten ganz frisch (ohne Hilfe davor), über das Hauptmenü.
  const { p, ctx } = await neu();
  const geladen = [];
  p.on('response', async (r) => { if (/\/assets\/.+\.js$/.test(r.url())) geladen.push({ url: r.url(), n: (await r.body().catch(() => Buffer.alloc(0))).length }); });
  const kb = () => Math.round(geladen.reduce((a, x) => a + x.n, 0) / 1024);
  const namen = () => geladen.map((x) => x.url.split('/').pop().replace(/-[\w-]{8}\.js$/, '')).join(' ');
  await w(p, 6000); geladen.length = 0;
  await p.getByRole('button', { name: 'Hauptmenü' }).first().click(); await w(p);
  await p.locator('.dropdown-menu.show').getByText('Karte einrichten', { exact: true }).first().click(); await w(p, 2500);
  ok((await dialoge(p)) === 1, 'Nr. 64: Karte einrichten offen');
  ok(kb() < 450, `Nr. 64: Karte einrichten lädt ${kb()} kB JS nach (vor Audit 2: 715): ${namen()}`);
  ok(!/\b(ansagen|firmware|gesundheit|aufbauen|boxeinstellen)\b/.test(namen()), 'Nr. 64: Karte einrichten lädt Firmware und SD-Karte prüfen nicht mit');
  await ctx.close();
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} FEHLER` : 'alles ok');
process.exit(fehler ? 1 : 0);
