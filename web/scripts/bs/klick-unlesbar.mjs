// „Namen auf der SD-Karte nicht lesbar“ (GTK-Runde 2, startOverUnreadable): nach „Neu einlesen“ gibt es am Hinweis
// „Neu anlegen …“; nach der Rückfrage liegt die kaputte Datei unter neuem Namen auf der SD-Karte, eine neue
// tonuino-studio.json ist geschrieben und der Hinweis ist weg.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-unlesbar.mjs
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
await w(800);

const KAPUTT = '{"app":"tonuino-studio","format":1,"folders":{"01":{"title":"abgeschn';
await p.evaluate(async (k) => { const h = await window.showDirectoryPicker({}); const fh = await h.getFileHandle('tonuino-studio.json', { create: true }); const wr = await fh.createWritable(); await wr.write(k); await wr.close(); }, KAPUTT);
const dateien = () => p.evaluate(async () => { const h = await window.showDirectoryPicker({}); const out = []; for await (const [n, e] of h.entries()) if (e.kind === 'file') out.push(n); return out.sort(); });
const text = (n) => p.evaluate(async (n) => { const h = await window.showDirectoryPicker({}); return (await (await h.getFileHandle(n)).getFile()).text(); }, n);

await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await w(300);
await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Neu einlesen' }).click(); await w(3000);
const banner = p.locator('.banner-adw').filter({ hasText: 'Namen auf der SD-Karte nicht lesbar' }).first();
if (!(await banner.count())) fehl('Kein Hinweis „Namen auf der SD-Karte nicht lesbar“');
if (await p.getByRole('button', { name: 'Neu anlegen …' }).count()) fehl('„Neu anlegen …“ schon vor dem Neu einlesen am Hinweis');
await p.getByRole('button', { name: 'Neu einlesen', exact: true }).first().click(); await w(3000);
const knopf = p.getByRole('button', { name: 'Neu anlegen …' });
if (!(await knopf.count())) fehl('Nach „Neu einlesen“ kein „Neu anlegen …“');
else {
  await knopf.click(); await w(500);
  const dlg = p.locator('.modal').last();
  const frage = (await dlg.innerText()).replace(/\s+/g, ' ');
  console.log(`Rückfrage: ${frage}`);
  if (!frage.includes('Namen neu anlegen?') || !frage.includes('Die kaputte Datei bleibt auf der SD-Karte, unter neuem Namen.')) fehl('Rückfrage anders als in GTK');
  await dlg.getByRole('button', { name: 'Neu anlegen', exact: true }).click(); await w(2000);
  const toast = (await p.locator('.toast-adw').allInnerTexts()).join(' | ');
  console.log(`Meldung: ${toast}`);
  const liste = await dateien();
  const gesichert = liste.find((n) => /^tonuino-studio-kaputt-\d{4}-\d\d-\d\d\.json$/.test(n));
  if (!gesichert) fehl(`Keine gesicherte Datei: ${liste.join(', ')}`);
  else if ((await text(gesichert)) !== KAPUTT) fehl('Gesicherte Datei hat nicht den alten Inhalt');
  if (!toast.includes(`Gesichert als ${gesichert}`)) fehl('Keine Meldung „Gesichert als …“');
  try { JSON.parse(await text('tonuino-studio.json')); } catch { fehl('tonuino-studio.json danach nicht lesbar'); }
  if (await p.locator('.banner-adw').filter({ hasText: 'nicht lesbar' }).count()) fehl('Hinweis danach noch da');
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
