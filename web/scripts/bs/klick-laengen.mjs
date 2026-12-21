// Längen der Titel nach dem Ändern der Dateien im Fach (Audit-Runde 1, E1 und EG1): Umsortieren, Löschen, Lücken
// schließen und Nummern tauschen. Die Länge gehört zur Datei: nach dem Speichern steht im Katalog bei jeder Datei die
// Länge, die ihr Inhalt vorher hatte, und die Liste zeigt sie.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-laengen.mjs   (nur einige: NUR=reihe,loeschen)
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const nur = process.env.NUR ? process.env.NUR.split(',') : null;
const teil = (n) => !nur || nur.includes(n);

async function neu() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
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
  await p.waitForTimeout(400);
  return { p, ctx };
}
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const kachel = (p, nr) => p.locator(`.shelf-card[aria-label^="${nr} "]`).first();
const fach = (p) => p.locator('.split-sidebar');
const modal = (p) => p.locator('.modal').last();
const titelZeile = (p, i) => fach(p).locator('.titel-zeile').nth(i);
async function titelMenue(p, i, punkt) {
  await titelZeile(p, i).getByRole('button', { name: /^Mehr zu/ }).click(); await warte(p, 200);
  await p.locator('.dropdown-menu.show .dropdown-item', { hasText: punkt }).first().click(); await warte(p, 300);
}

/** Files of the folders (name and size) and the catalog, as they are on the made-up card. */
const aufKarte = (p, ordner) => p.evaluate(async (ordner) => {
  const root = await window.showDirectoryPicker({});
  const dateien = {};
  for (const o of ordner) {
    dateien[o] = {};
    const d = await root.getDirectoryHandle(o);
    for await (const [n, h] of d.entries()) if (h.kind === 'file' && /^\d{3}.*\.mp3$/i.test(n)) dateien[o][n.toLowerCase()] = (await h.getFile()).size;
  }
  const f = await (await root.getFileHandle('tonuino-studio.json')).getFile();
  return { dateien, kat: JSON.parse(await f.text()) };
}, ordner);

/** Lengths of the folders' files in the order of their names, once every file has an exact length in the catalog. */
async function laengenVorher(p, ordner) {
  for (let i = 0; i < 60; i++) {
    const { dateien, kat } = await aufKarte(p, ordner);
    const l = {};
    let alle = true;
    for (const o of ordner) {
      l[o] = Object.keys(dateien[o]).sort().map((n) => {
        const t = kat.folders[o]?.tracks.find((x) => x.file.toLowerCase() === n);
        if (!t || t.durationSec === undefined || !t.durationExact) alle = false;
        return t?.durationSec;
      });
    }
    if (alle) return l;
    await warte(p, 500);
  }
  return null;
}

/**
 * After the change: each file has the length its content had before (`soll`: per folder the lengths in the order of
 * the file names), in the catalog and in the list of the open folder. The made-up card has only four file sizes, so
 * the lengths are followed by place, not by size.
 */
async function pruefe(p, was, soll, offen) {
  // Let the folder page read and note what it finds (useBefunde writes a little later).
  await warte(p, 4000);
  const ordner = Object.keys(soll);
  const { dateien, kat } = await aufKarte(p, ordner);
  const falsch = [];
  for (const o of ordner) {
    const namen = Object.keys(dateien[o]).sort();
    if (namen.length !== soll[o].length) falsch.push(`${o}: ${namen.length} statt ${soll[o].length} Dateien`);
    namen.forEach((n, i) => {
      const t = kat.folders[o]?.tracks.find((x) => x.file.toLowerCase() === n);
      if (!t || t.durationSec === undefined || Math.abs(t.durationSec - soll[o][i]) >= 0.5) falsch.push(`${o}/${n}: ${t?.durationSec} statt ${soll[o][i]}`);
    });
  }
  ok(!falsch.length, `${was}: Längen im Katalog${falsch.length ? ` (${falsch.slice(0, 4).join(', ')}${falsch.length > 4 ? ` und ${falsch.length - 4} weitere` : ''})` : ''}`);
  // The list of the open folder shows the same lengths (m:ss in the subtitle).
  const zeilen = await fach(p).locator('.titel-zeile').evaluateAll((els) => els.map((el) => el.querySelector('.row-sub')?.textContent ?? ''));
  const zeit = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  const anders = soll[offen].map((d, i) => (zeilen[i]?.includes(zeit(d)) ? null : `Titel ${i + 1}: „${zeilen[i]}“ statt ${zeit(d)}`)).filter(Boolean);
  ok(!anders.length, `${was}: Längen in der Liste${anders.length ? ` (${anders.slice(0, 3).join(', ')})` : ''}`);
}

if (teil('reihe')) {
  const { p, ctx } = await neu();
  await kachel(p, '04').click(); await warte(p, 800);
  const vorher = await laengenVorher(p, ['04']);
  if (ok(vorher, 'Umsortieren: Längen vorher bekannt')) {
    await titelZeile(p, 0).locator('.zeilen-pfeile button[aria-label="Nach unten"]').click(); await warte(p, 300);
    await fach(p).getByRole('button', { name: 'Speichern', exact: true }).click(); await warte(p, 500);
    if (await modal(p).isVisible().catch(() => false)) { await modal(p).getByRole('button', { name: 'Speichern', exact: true }).click(); }
    const l = vorher['04'];
    await pruefe(p, 'Umsortieren', { '04': [l[1], l[0], ...l.slice(2)] }, '04');
  }
  await ctx.close();
}

if (teil('loeschen')) {
  const { p, ctx } = await neu();
  await kachel(p, '06').click(); await warte(p, 800);
  const vorher = await laengenVorher(p, ['06']);
  if (ok(vorher, 'Löschen: Längen vorher bekannt')) {
    await titelMenue(p, 1, 'Löschen');
    await fach(p).getByRole('button', { name: 'Speichern', exact: true }).click(); await warte(p, 600);
    await modal(p).getByRole('button', { name: 'Endgültig löschen' }).click();
    await pruefe(p, 'Löschen', { '06': vorher['06'].filter((_, i) => i !== 1) }, '06');
  }
  await ctx.close();
}

if (teil('luecken')) {
  const { p, ctx } = await neu();
  await kachel(p, '07').click(); await warte(p, 800);
  const vorher = await laengenVorher(p, ['07']);
  if (ok(vorher, 'Lücken schließen: Längen vorher bekannt')) {
    await fach(p).getByRole('button', { name: 'Lücken schließen', exact: true }).first().click(); await warte(p, 600);
    await modal(p).getByRole('button', { name: 'Lücken schließen', exact: true }).click();
    await pruefe(p, 'Lücken schließen', { '07': vorher['07'] }, '07');
  }
  await ctx.close();
}

if (teil('tauschen')) {
  const { p, ctx } = await neu();
  await kachel(p, '06').click(); await warte(p, 800);
  await laengenVorher(p, ['06']);
  await kachel(p, '04').click(); await warte(p, 800);
  const vorher = await laengenVorher(p, ['04', '06']);
  if (ok(vorher, 'Tauschen: Längen vorher bekannt')) {
    await fach(p).getByRole('button', { name: 'Mehr für diesen Ordner' }).click(); await warte(p, 200);
    await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Nummer ändern oder tauschen' }).first().click(); await warte(p, 500);
    const sel = modal(p).locator('select').first();
    const wert = await sel.evaluate((s) => [...s.options].find((o) => o.textContent.startsWith('06'))?.value);
    await sel.selectOption(wert); await warte(p, 300);
    await modal(p).getByRole('button', { name: 'Mit 06 tauschen' }).click();
    await pruefe(p, 'Tauschen', { '04': vorher['06'], '06': vorher['04'] }, '06');
  }
  await ctx.close();
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
