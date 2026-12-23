// Klick-Test für das Fach nach Audit-Runde 1b: M1 (Doppelklick auf „Löschen“ oder „Verschieben“ trifft die
// Kachel darunter), M2 („Speichern“ in langen Listen aus dem Bild), M3 (Pfeilknöpfe an der Titelzeile), M7 (Satz beim
// Löschen des letzten Titels), M8 (Fokus nach Enter im Feld „Name“), M10 („Titel hinzufügen“ im Fach), MG1 (Zusammenfügen:
// Liste springt, Leiste aus dem Bild), MG2 (Dateien aufs Fach ziehen fragt erst), MG4 (Zeilenmenü bei vorgemerktem
// Löschen), CG6 („Ohne Cover“ bei einem neuen Album).
// DIST=/tmp/bs-musik BENCH_CARD=mia node scripts/bs/klick-fach-1b.mjs   (nur einige: NUR=M1,M3)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

async function neu(groesse = [1366, 768], { zusammenfuegen = false, netz } = {}) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  if (zusammenfuegen) await ctx.addInitScript(() => { try { const k = 'tonuino-studio:settings'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), joinTracks: true })); } catch { /* ohne */ } });
  // Kein Netz nach außen; wer welches braucht, beantwortet es selbst.
  await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
  if (netz) await netz(ctx);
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
const offenesFach = (p) => fach(p).getAttribute('aria-label').catch(() => null);
const titelZeile = (p, i) => fach(p).locator('.titel-zeile').nth(i);
const titelNamen = (p) => fach(p).locator('.titel-zeile .row-title').allInnerTexts();
async function titelMenue(p, i, punkt) {
  await titelZeile(p, i).getByRole('button', { name: /^Mehr zu/ }).click(); await warte(p, 200);
  await p.locator('.dropdown-menu.show .dropdown-item', { hasText: punkt }).first().click(); await warte(p, 300);
}
/** Doppelklick wie im Audit: zwei Klicks im Abstand von 140 ms an derselben Stelle (der zweite mit detail 1 oder 2). */
async function zweiKlicks(p, loc, zweiter = 2) {
  const b = await loc.boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await p.mouse.click(x, y);
  await p.waitForTimeout(140);
  await p.mouse.click(x, y, { clickCount: zweiter });
}
/** Liegt die Mitte des Elements im Fenster und trifft ein Klick dort genau dieses Element? */
const sichtbar = (loc) => loc.evaluate((el) => {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) return false;
  const da = document.elementFromPoint(x, y);
  return !!da && (da === el || el.contains(da));
}).catch(() => false);
/** Im Fach bis zum Titel `i` scrollen (er steht dann in der Mitte). */
const scrolleZu = (p, i) => titelZeile(p, i).evaluate((el) => el.scrollIntoView({ block: 'center' }));

if (teil('M1')) {
  for (const [was, zweiter] of [['loeschen', 2], ['loeschen', 1], ['stelle', 2]]) {
    const { p, ctx } = await neu([1366, 768]);
    await kachel(p, '08').click(); await warte(p, 1000);
    let knopf;
    if (was === 'loeschen') {
      await titelMenue(p, 1, 'Löschen');
      knopf = fach(p).locator('.fach-leiste').getByRole('button', { name: 'Löschen' });
    } else {
      await titelMenue(p, 0, 'An eine andere Stelle'); await warte(p, 900);
      await modal(p).locator('input').first().fill('3');
      knopf = modal(p).getByRole('button', { name: 'Verschieben' });
    }
    await zweiKlicks(p, knopf, zweiter);
    await warte(p, 2500);
    const jetzt = await offenesFach(p);
    const dialoge = await p.locator('.modal').count();
    ok(jetzt === 'Nr. 08' && dialoge === 0, `M1: Doppelklick auf „${was === 'loeschen' ? 'Löschen' : 'Verschieben'}“ (zweiter Klick detail ${zweiter}) lässt Fach 08 offen (offen: ${jetzt}, Dialoge: ${dialoge})`);
    if (was === 'loeschen') {
      // Der Fix schluckt nur Klicks an derselben Stelle: ein Klick woanders gleich danach geht.
      await titelMenue(p, 0, 'Löschen'); await titelMenue(p, 1, 'Zuschneiden'); await warte(p, 900);
      await modal(p).getByRole('button', { name: 'Zurück' }).click();
      await warte(p, 100);
      await fach(p).getByRole('button', { name: 'Verwerfen' }).click(); await warte(p, 300);
      ok(!(await fach(p).getByRole('button', { name: 'Verwerfen' }).count()), 'M1: ein Klick an anderer Stelle gleich nach dem Schließen wirkt');
    }
    await ctx.close();
  }
}

if (teil('M2')) {
  for (const g of [[1366, 768], [390, 844]]) {
    const { p, ctx } = await neu(g);
    await kachel(p, '16').click(); await warte(p, 1000);
    for (const punkt of ['Nach unten', 'Löschen']) {
      await scrolleZu(p, 19); await warte(p, 200);
      await titelMenue(p, 19, punkt);
      const speichern = fach(p).locator('.fach-leiste').getByRole('button', { name: punkt === 'Löschen' ? 'Löschen' : 'Speichern', exact: true });
      ok(await sichtbar(speichern), `M2 ${g.join('x')}: nach „${punkt}“ bei Titel 20 ist der Knopf ohne Scrollen zu sehen`);
      ok(await sichtbar(fach(p).getByRole('button', { name: 'Verwerfen' })), `M2 ${g.join('x')}: „Verwerfen“ daneben`);
      await fach(p).getByRole('button', { name: 'Verwerfen' }).click(); await warte(p, 300);
    }
    await ctx.close();
  }
}

if (teil('M3')) {
  const { p, ctx } = await neu([1366, 768]);
  // Mit der Maus nur der Griff (Bewertung 22.12.2026, Nr. 16), am Finger die Pfeile an der Zeile.
  await kachel(p, '08').click(); await warte(p, 1000);
  ok(await titelZeile(p, 3).locator('.zieh-griff').count() === 1 && await titelZeile(p, 3).getByRole('button', { name: 'Nach oben', exact: true }).count() === 0, 'M3: mit der Maus Griff ohne Pfeile an der Zeile');
  await fach(p).getByRole('button', { name: 'Schließen', exact: true }).click(); await warte(p, 500);
  await p.evaluate(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/pointer: coarse/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q)); });
  await kachel(p, '08').click(); await warte(p, 1000);
  const vorher = await titelNamen(p);
  const hoch = titelZeile(p, 3).getByRole('button', { name: 'Nach oben', exact: true });
  ok(await hoch.count() === 1, 'M3: Knopf „Nach oben“ an der Titelzeile');
  ok(await titelZeile(p, 0).getByRole('button', { name: 'Nach oben', exact: true }).isDisabled().catch(() => false), 'M3: beim ersten Titel ist „Nach oben“ gesperrt');
  if (await hoch.count()) {
    await hoch.click(); await warte(p, 300);
    // Weiter mit der Tastatur: der Fokus ist mitgewandert.
    await p.keyboard.press('Enter'); await warte(p, 300);
    const nachher = await titelNamen(p);
    ok(nachher[1] === vorher[3] && nachher[2] === vorher[1] && nachher[3] === vorher[2], `M3: zweimal „Nach oben“ schiebt Titel 4 an Stelle 2 (${nachher.slice(0, 4).join(' | ')})`);
    ok((await fach(p).innerText()).includes('Neue Reihenfolge noch nicht gespeichert'), 'M3: Leiste „Neue Reihenfolge noch nicht gespeichert“');
    await titelZeile(p, 1).getByRole('button', { name: 'Nach unten', exact: true }).click(); await warte(p, 300);
    ok((await titelNamen(p))[2] === vorher[3], 'M3: „Nach unten“ schiebt zurück');
  }
  await ctx.close();
  // Am Handy passen Pfeile und Name in die Zeile.
  const h = await neu([390, 844]);
  await kachel(h.p, '08').click(); await warte(h.p, 1000);
  const breite = await titelZeile(h.p, 2).locator('.row-title').evaluate((el) => el.getBoundingClientRect().width);
  ok(breite >= 120, `M3 390x844: Platz für den Namen neben den Pfeilen (${Math.round(breite)} px)`);
  await h.ctx.close();
}

if (teil('M7')) {
  const { p, ctx } = await neu([1366, 768]);
  await kachel(p, '15').click(); await warte(p, 1000);
  await titelMenue(p, 0, 'Löschen');
  const t = await fach(p).locator('.fach-leiste').innerText();
  ok(t.includes('Danach ist der Ordner leer.') && t.includes('Karten für diesen Ordner spielen danach nichts.') && !t.includes('andere Titel'), `M7: Satz beim Löschen des letzten Titels (${t.replace(/\s+/g, ' ').slice(0, 160)})`);
  await ctx.close();
}

if (teil('M8')) {
  const { p, ctx } = await neu([1366, 768]);
  await kachel(p, '09').click(); await warte(p, 1000);
  const feld = fach(p).getByLabel('Name', { exact: true }).first();
  await feld.click(); await feld.fill('Omas Lieder'); await p.keyboard.press('Enter'); await warte(p, 900);
  const a = await p.evaluate(() => `${document.activeElement?.tagName}|${document.activeElement?.closest('.entry-row')?.querySelector('label')?.textContent ?? ''}`);
  ok(a === 'INPUT|Name', `M8: Fokus bleibt nach Enter im Feld „Name“ (${a})`);
  ok(await feld.inputValue() === 'Omas Lieder', 'M8: Name steht im Feld');
  await ctx.close();
}

if (teil('M10')) {
  const { p, ctx } = await neu([1366, 768]);
  await kachel(p, '09').click(); await warte(p, 1000);
  ok(await fach(p).getByRole('button', { name: 'Titel hinzufügen', exact: true }).count() === 1, 'M10: im Fach heißt der Knopf „Titel hinzufügen“');
  await ctx.close();
}

if (teil('MG4')) {
  const { p, ctx } = await neu([1366, 768]);
  await kachel(p, '08').click(); await warte(p, 1000);
  await titelMenue(p, 1, 'Löschen');
  // Nicht mehr grau ohne Grund (Bewertung 22.12.2026, Nr. 1): erst die Frage nach dem Vorgemerkten, dann der Dialog.
  await titelMenue(p, 2, 'Zuschneiden');
  const t = (await p.locator('.modal').allInnerTexts()).join('|');
  ok(t.includes('Nicht gespeichert') && t.includes('zum Löschen vorgemerkt'), `MG4: „Zuschneiden …“ fragt bei vorgemerktem Löschen erst (${t.replace(/\s+/g, ' ').slice(0, 60)})`);
  await p.locator('.modal').getByRole('button', { name: 'Zurück' }).click(); await warte(p, 300);
  ok((await fach(p).innerText()).includes('1 Titel löschen?'), 'MG4: „Zurück“ lässt alles vorgemerkt');
  await ctx.close();
}

if (teil('MG1')) {
  for (const g of [[1366, 768], [390, 844]]) {
    const { p, ctx } = await neu(g, { zusammenfuegen: true });
    await kachel(p, '16').click(); await warte(p, 1000);
    await scrolleZu(p, 19); await warte(p, 200);
    const vorher = await titelZeile(p, 19).evaluate((el) => el.getBoundingClientRect().top);
    await titelMenue(p, 19, 'Mit anderen zusammenfügen'); await warte(p, 400);
    const reihe = fach(p).locator('.pref-group:has(> .pref-group-head h2:text-is("Titel")) > .list-group > .list-group-item');
    const nachher = await reihe.nth(19).evaluate((el) => el.getBoundingClientRect().top);
    ok(Math.abs(nachher - vorher) < 40, `MG1 ${g.join('x')}: Titel 20 bleibt an seiner Stelle (${Math.round(vorher)} → ${Math.round(nachher)})`);
    await reihe.nth(20).click(); await warte(p, 300);
    ok(await sichtbar(fach(p).getByRole('button', { name: 'Zusammenfügen …' })), `MG1 ${g.join('x')}: „Zusammenfügen …“ nach dem Ankreuzen von Titel 21 zu sehen`);
    ok((await fach(p).innerText()).includes('(2 gewählt)'), `MG1 ${g.join('x')}: 2 gewählt`);
    await ctx.close();
  }
}

if (teil('MG2')) {
  const { p, ctx } = await neu([1366, 768]);
  await kachel(p, '08').click(); await warte(p, 1000);
  await titelMenue(p, 0, 'Nach unten');
  // Eine MP3 aufs offene Fach fallen lassen (erzeugtes Ereignis, wie in der Prüfung).
  const mp3 = join(mkdtempSync(join(tmpdir(), 'klick-mp3-')), 'neu.mp3');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:a', 'libmp3lame', '-b:a', '128k', '-y', mp3]);
  await fach(p).evaluate((el, b64) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), (x) => x.charCodeAt(0))], 'Neues Lied.mp3', { type: 'audio/mpeg' }));
    el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, readFileSync(mp3).toString('base64'));
  await warte(p, 800);
  const t = await modal(p).innerText().catch(() => '');
  ok(t.includes('Nicht gespeichert'), `MG2: Fallenlassen aufs Fach fragt erst (${t.replace(/\s+/g, ' ').slice(0, 60)})`);
  if (t.includes('Nicht gespeichert')) {
    await modal(p).getByRole('button', { name: 'Verwerfen' }).click(); await warte(p, 2500);
    const t2 = await modal(p).locator('[role=dialog]').getAttribute('aria-label').catch(() => '');
    ok(/Nr\. 08/.test(t2 ?? ''), `MG2: nach „Verwerfen“ geht „Titel hinzufügen“ für Nr. 08 auf (${t2})`);
  }
  await ctx.close();
}

if (teil('CG6')) {
  // Ein erfundener Treffer bei iTunes mit einem Bild; das Bild macht ffmpeg.
  const dir = mkdtempSync(join(tmpdir(), 'klick-cover-'));
  const jpg = join(dir, 'cover.jpg');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x3366cc:s=600x600', '-frames:v', '1', '-y', jpg]);
  const bild = readFileSync(jpg);
  const CORS = { 'access-control-allow-origin': '*' };
  const netz = async (ctx) => {
    await ctx.route('https://itunes.apple.com/**', (route) => {
      const u = new URL(route.request().url());
      const term = u.searchParams.get('term') ?? 'Album';
      const body = JSON.stringify({ resultCount: 1, results: [{ wrapperType: 'collection', collectionId: 4711, artistName: 'Testinterpret', collectionName: term, artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/test/100x100bb.jpg', releaseDate: '2020-01-01T00:00:00Z' }] });
      const cb = u.searchParams.get('callback');
      return route.fulfill({ headers: { ...CORS, 'content-type': cb ? 'application/javascript' : 'application/json' }, body: cb ? `${cb}(${body})` : body });
    });
    await ctx.route(/https:\/\/is\d-ssl\.mzstatic\.com\/.*/, (route) => route.fulfill({ headers: { ...CORS, 'content-type': 'image/jpeg' }, body: bild }));
  };
  const { p, ctx } = await neu([1366, 768], { netz });
  await p.evaluate(() => window.__bsFoto.zeige('titelhinzu', 'ansehen')); await warte(p, 3500);
  const kopf = p.locator('.album-kopf').first();
  await kopf.getByRole('button', { name: /Cover suchen …|Anderes Cover …/ }).click(); await warte(p, 2500);
  const suche = modal(p).locator('input[type=search]');
  if (!(await suche.inputValue())) { await suche.fill('Testalbum'); await suche.press('Enter'); await warte(p, 2000); }
  await modal(p).locator('.cover-treffer button').first().click(); await warte(p, 1500);
  await modal(p).getByRole('button', { name: 'Übernehmen' }).click(); await warte(p, 1200);
  await kopf.getByRole('button', { name: 'Mehr zum Cover' }).click(); await warte(p, 300);
  const knoepfe = (await kopf.getByRole('menuitem').allInnerTexts()).map((x) => x.trim());
  ok(knoepfe.includes('Ohne Cover'), `CG6: nach „Übernehmen“ gibt es „Ohne Cover“ (${knoepfe.join(' | ')})`);
  if (knoepfe.includes('Ohne Cover')) {
    await kopf.getByRole('menuitem', { name: 'Ohne Cover' }).click(); await warte(p, 400);
    ok((await kopf.innerText()).includes('Cover suchen'), 'CG6: „Ohne Cover“ nimmt das Cover weg');
  }
  await ctx.close();
}

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
