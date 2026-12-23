// „Namen auf der SD-Karte nicht lesbar“ → „Neu anlegen …“ (Kern GTK-Runde 3, Titel 1): die neue tonuino-studio.json
// hat für jeden Ordner mit Titeln einen Eintrag, Namen aus der alten Datei, dem gemerkten Stand oder den Titeln,
// Cover bleiben, die Box behält ihre id. Die Rückfrage sagt das.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-neuanlegen.mjs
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

const text = (n) => p.evaluate(async (n) => { const h = await window.showDirectoryPicker({}); return (await (await h.getFileHandle(n)).getFile()).text(); }, n);
/** Ordner mit MP3 auf der SD-Karte. */
const ordner = () => p.evaluate(async () => {
  const h = await window.showDirectoryPicker({}); const out = [];
  for await (const [n, e] of h.entries()) {
    if (e.kind !== 'directory' || !/^\d\d$/.test(n)) continue;
    for await (const [f] of e.entries()) if (/\.mp3$/i.test(f)) { out.push(n); break; }
  }
  return out.sort();
});
const alt = JSON.parse(await text('tonuino-studio.json'));
const mitTiteln = await ordner();
// Die Datei bricht mitten im Eintrag von 03 ab: 01 und 02 sind ganz, der Rest kommt aus dem gemerkten Stand oder den Titeln.
const roh = JSON.stringify(alt);
const KAPUTT = roh.slice(0, roh.indexOf('"03"') + 20);
await p.evaluate(async (k) => { const h = await window.showDirectoryPicker({}); const fh = await h.getFileHandle('tonuino-studio.json', { create: true }); const wr = await fh.createWritable(); await wr.write(k); await wr.close(); }, KAPUTT);

await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await w(300);
await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Neu einlesen' }).click(); await w(3000);
await p.getByRole('button', { name: 'Neu einlesen', exact: true }).first().click(); await w(3000);
const knopf = p.getByRole('button', { name: 'Neu anlegen …' });
if (!(await knopf.count())) fehl('Nach „Neu einlesen“ kein „Neu anlegen …“');
else {
  await knopf.click(); await w(500);
  const dlg = p.locator('.modal').last();
  const frage = (await dlg.innerText()).replace(/\s+/g, ' ');
  console.log(`Rückfrage: ${frage}`);
  if (/nicht mehr zu sehen/.test(frage)) fehl('Rückfrage sagt, Namen und Cover gingen verloren');
  await dlg.getByRole('button', { name: 'Neu anlegen', exact: true }).click(); await w(3000);
  const neu = JSON.parse(await text('tonuino-studio.json'));
  const fehlt = mitTiteln.filter((n) => !neu.folders?.[n]);
  console.log(`Ordner mit Titeln: ${mitTiteln.length}, Einträge: ${Object.keys(neu.folders ?? {}).length}`);
  if (fehlt.length) fehl(`Ohne Eintrag: ${fehlt.join(', ')}`);
  if (neu.id !== alt.id) fehl(`Andere id: ${neu.id} statt ${alt.id}`);
  const namen = mitTiteln.filter((n) => alt.folders?.[n]?.title && neu.folders?.[n]?.title === alt.folders[n].title);
  console.log(`Namen wie vorher: ${namen.length} von ${mitTiteln.filter((n) => alt.folders?.[n]?.title).length}`);
  for (const n of ['01', '02']) if (alt.folders?.[n] && neu.folders?.[n]?.title !== alt.folders[n].title) fehl(`Ordner ${n}: „${neu.folders?.[n]?.title}“ statt „${alt.folders[n].title}“`);
  const cover = mitTiteln.filter((n) => alt.folders?.[n]?.cover && neu.folders?.[n]?.cover);
  const coverVorher = mitTiteln.filter((n) => alt.folders?.[n]?.cover);
  console.log(`Cover: ${cover.length} von ${coverVorher.length}`);
  if (cover.length !== coverVorher.length) fehl('Cover verloren');
  if (await p.locator('.banner-adw').filter({ hasText: 'nicht lesbar' }).count()) fehl('Hinweis danach noch da');
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
