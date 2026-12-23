// Klick-Test für „Meine Box“ und das Fach nach Audit 2: Nr. 1 (alte Reihenfolge löscht nach „Titel hinzufügen“ Titel),
// Nr. 3 (Tag-Leser oder Mess-Helfer lädt nicht), Nr. 6 (Name geht bei Zurück und Escape verloren), Nr. 7 (Doppelklick
// trifft „Anhalten“), Nr. 8 (Doppelklick auf eine Kachel öffnet das falsche Fach oder „Titel hinzufügen“), Nr. 17
// (Neu aufbauen bleibt ohne SD-Karte offen), Nr. 27 („Neu laden“ verwirft Getipptes), Nr. 40 (Titel spielt weiter).
// DIST=/tmp/bs3-fach BENCH_CARD=mia node scripts/bs/klick-fach-audit2.mjs   (nur einige: NUR=1,8)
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

async function neu(groesse = [1366, 768], sperre = null) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  // Nachgeladene Teile, die der Server nicht mehr hat (neue Version): 404.
  if (sperre) await ctx.route(sperre, (r) => r.fulfill({ status: 404, body: 'weg' }));
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.waitForTimeout(400);
  return { p, ctx };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const text = (p) => p.evaluate(() => document.body.innerText);
const kachel = (p, nr) => p.locator(`.shelf-card[aria-label^="${nr} "]`).first();
const fach = (p) => p.locator('.split-sidebar');
const dialogTitel = (p) => p.locator('.modal').allInnerTexts().catch(() => []);

/** Doppelklick wie im Audit: zwei Klicks im Abstand von 140 ms an derselben Stelle (der zweite mit detail 1 oder 2). */
async function zweiKlicks(p, loc, zweiter = 1) {
  const b = await loc.boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await p.mouse.click(x, y);
  await p.waitForTimeout(140);
  await p.mouse.click(x, y, { clickCount: zweiter });
}
/** Im offenen Fach den ersten Titel eine Stelle nach unten schieben (nicht speichern). */
async function ersterNachUnten(p) {
  await fach(p).locator('.titel-zeile').first().getByRole('button', { name: /^Mehr zu/ }).click(); await warte(p, 200);
  await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Nach unten' }).click(); await warte(p, 300);
}

if (teil('1')) {
  // Nr. 1a: „Titel hinzufügen“ über der Liste fragt erst, statt die ungespeicherte Reihenfolge mitzunehmen.
  const { p, ctx } = await neu();
  await kachel(p, '09').click(); await warte(p, 900);
  await ersterNachUnten(p);
  ok((await fach(p).innerText()).includes('Neue Reihenfolge noch nicht gespeichert'), 'Nr. 1: Reihenfolge geändert, Banner steht');
  await fach(p).getByRole('button', { name: 'Titel hinzufügen' }).click(); await warte(p, 500);
  const t = (await dialogTitel(p)).join('|');
  ok(t.includes('Nicht gespeichert') && !t.includes('Neue Titel für'), `Nr. 1: „Titel hinzufügen“ fragt erst (${t.replace(/\s+/g, ' ').slice(0, 60)})`);
  const verwerfen = p.locator('.modal').getByRole('button', { name: 'Verwerfen' });
  if (await verwerfen.count()) { await verwerfen.click(); await warte(p, 700); }
  const t2 = (await dialogTitel(p)).join('|');
  ok(t2.includes('Neue Titel für') && !t2.includes('Nicht gespeichert'), `Nr. 1: nach „Verwerfen“ geht „Titel hinzufügen“ auf (${t2.replace(/\s+/g, ' ').slice(0, 60)})`);
  await ctx.close();
}
if (teil('1')) {
  // Nr. 1b: Ungespeicherte Reihenfolge, dann kommen Titel in den Ordner (hier über den Foto-Modus, wie von außen):
  // die Reihe wird verworfen, es steht nie „… Titel löschen?“.
  const { p, ctx } = await neu();
  await kachel(p, '09').click(); await warte(p, 900);
  await ersterNachUnten(p);
  await zeige(p, 'titelhinzu', 'stelle'); await warte(p, 2500);
  await p.locator('.modal').getByRole('button', { name: /Auf die SD-Karte übertragen/ }).click();
  await p.waitForFunction(() => /Fertig|Zum Ordner/.test(document.querySelector('.modal')?.innerText ?? ''), null, { timeout: 120000 }).catch(() => undefined);
  await warte(p, 800);
  const zu = p.locator('.modal').getByRole('button', { name: /Fertig|Zum Ordner/ }).first();
  if (await zu.count()) await zu.click();
  await warte(p, 1200);
  const f = await fach(p).innerText().catch(() => '');
  const t = await text(p);
  ok(!/Titel löschen\?/.test(f) && !/Neue Reihenfolge noch nicht gespeichert/.test(f), 'Nr. 1: nach neuen Titeln will das Fach nichts löschen');
  ok(t.includes('Ordner 09 hat sich geändert. Ungespeicherte Änderungen verworfen.'), 'Nr. 1: Meldung „Ordner 09 hat sich geändert …“');
  await ctx.close();
}

if (teil('6')) {
  // Nr. 6: Name tippen, dann Zurück (bis 1100 px liegt das Regal gesperrt darunter): gespeichert. Escape beendet nur
  // die Eingabe, wie in der GTK-App.
  for (const [g, wie] of [[[390, 844], 'zurueck'], [[768, 1024], 'escape'], [[1100, 800], 'zurueck'], [[1366, 768], 'escape']]) {
    const { p, ctx } = await neu(g);
    await kachel(p, '09').click(); await warte(p, 900);
    // Am Handy hochkant stecken Name, Interpret und Art unter „Angaben“.
    const angaben = fach(p).getByRole('button', { name: /^Angaben/ });
    if (await angaben.count()) { await angaben.first().click(); await warte(p, 500); }
    const feld = fach(p).getByLabel('Name', { exact: true });
    await feld.fill('Oma Lieder 1'); await warte(p, 150);
    if (wie === 'zurueck') await p.goBack(); else await p.keyboard.press('Escape');
    await warte(p, 900);
    const zu = await fach(p).count() === 0;
    const k = await kachel(p, '09').innerText().catch(() => '');
    if (wie === 'zurueck') ok(zu && k.includes('Oma Lieder 1'), `Nr. 6: ${g.join('x')} ${wie}: Fach zu, Name gespeichert (${k.replace(/\s+/g, ' ').slice(0, 40)})`);
    else ok(!zu && await feld.inputValue() !== 'Oma Lieder 1' && !k.includes('Oma Lieder 1'), `Nr. 6: ${g.join('x')} ${wie}: beendet nur die Eingabe, alter Name, Fach bleibt offen`);
    await ctx.close();
  }
}

if (teil('7')) {
  // Nr. 7: Doppelklick auf „Speichern“ in „Titel-Infos bearbeiten“ speichert alle Dateien und hält nicht an.
  const { p, ctx } = await neu();
  await zeige(p, 'dlg', 'infos.9');
  await p.waitForFunction(() => document.querySelector('.modal')?.innerText.includes('Für den ganzen Ordner'), null, { timeout: 30000 });
  await warte(p, 300);
  const feld = p.locator('.modal').getByLabel(/^Interpret/).first();
  const vorher = await feld.inputValue();
  await feld.fill('Oma Hilde'); await warte(p, 200);
  await zweiKlicks(p, p.locator('.modal .modal-footer').getByRole('button', { name: 'Speichern' }));
  await p.waitForFunction(() => !document.querySelector('.modal') || /Titel-Infos gespeichert|Angehalten/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => undefined);
  await warte(p, 800);
  const t = await text(p);
  ok(/Titel-Infos gespeichert/.test(t) && !/Angehalten/.test(t), `Nr. 7: Doppelklick auf „Speichern“ speichert alles (vorher „${vorher}“)`);
  await ctx.close();
}
if (teil('7')) {
  // Nr. 7: Doppelklick auf „Prüfen“ in „Gründlich prüfen“ hält nicht gleich an.
  const { p, ctx } = await neu();
  await zeige(p, 'pruefen'); await warte(p, 1500);
  await p.locator('.modal').getByText('Gründlich prüfen …').click(); await warte(p, 600);
  await zweiKlicks(p, p.locator('.modal .modal-footer').getByRole('button', { name: 'Prüfen' }));
  await p.waitForFunction(() => /Fertig/.test(document.querySelector('.modal .modal-footer')?.innerText ?? ''), null, { timeout: 120000 }).catch(() => undefined);
  const t = await p.locator('.modal').innerText();
  ok(!/angehalten/i.test(t), `Nr. 7: Doppelklick auf „Prüfen“ hält nicht an (${t.replace(/\s+/g, ' ').slice(0, 90)})`);
  await ctx.close();
}

if (teil('8')) {
  // Nr. 8: Doppelklick auf Kachel 05. Breit rückt das Regal zusammen, am Handy liegt das Fach darüber.
  for (const [g, wie] of [[[1366, 768], 'dblclick'], [[1366, 768], 1], [[1366, 768], 2], [[390, 844], 'dblclick'], [[390, 844], 1]]) {
    const { p, ctx } = await neu(g);
    if (wie === 'dblclick') await kachel(p, '05').dblclick(); else await zweiKlicks(p, kachel(p, '05'), wie);
    await warte(p, 900);
    const name = await fach(p).getAttribute('aria-label').catch(() => null);
    const dlg = await p.locator('.modal').count();
    ok(name === 'Nr. 05' && dlg === 0, `Nr. 8: ${g.join('x')} ${wie === 'dblclick' ? 'dblclick' : `zwei Klicks (detail ${wie})`} auf 05 öffnet nur Nr. 05 (${name}, ${dlg} Dialoge)`);
    // Ein einzelner Klick danach geht wie immer.
    if (g[0] > 1100 && wie === 'dblclick') { await warte(p, 400); await kachel(p, '04').click(); await warte(p, 500); ok(await fach(p).getAttribute('aria-label') === 'Nr. 04', 'Nr. 8: danach öffnet ein Klick auf 04 Nr. 04'); }
    await ctx.close();
  }
}

if (teil('40')) {
  // Nr. 40: Titel im Fach anhören, dann Reiter „Werkstatt“: er hört auf.
  const { p, ctx } = await neu();
  await kachel(p, '09').click(); await warte(p, 900);
  await fach(p).locator('.titel-zeile').first().getByRole('button').first().click(); await warte(p, 1200);
  const spielt = await fach(p).locator('.titel-zeile.spielt').count();
  await p.getByRole('tab', { name: 'Werkstatt' }).first().click().catch(async () => { await p.getByText('Werkstatt', { exact: true }).first().click(); });
  await warte(p, 800);
  await p.getByText('Meine Box', { exact: true }).first().click(); await warte(p, 800);
  const noch = await fach(p).locator('.titel-zeile.spielt').count();
  ok(spielt === 1 && noch === 0, `Nr. 40: Titel spielte (${spielt}) und hört beim Reiterwechsel auf (${noch})`);
  await ctx.close();
}

if (teil('3')) {
  // Nr. 3: Lassen sich der Tag-Leser oder der Mess-Helfer nicht laden (neue Version auf dem Server), kommt eine Meldung,
  // statt still „Neues Album“ ohne Namen oder ohne gleiche Lautstärke zu übertragen.
  for (const [was, muster] of [['Tag-Leser', /\/assets\/(core|tokenizer|[A-Za-z0-9]*Parser|AbstractTokenizer)-[^/]*\.js$/], ['Mess-Helfer', /\/assets\/analyze\.worker-[^/]*\.js$/]]) {
    const { p, ctx } = await neu(undefined, muster);
    await zeige(p, 'titelhinzu', 'stelle'); await warte(p, 2500);
    const knopf = p.locator('.modal').getByRole('button', { name: /Auf die SD-Karte übertragen/ });
    if (was === 'Mess-Helfer' && await knopf.count()) { await knopf.click(); await warte(p, 2500); }
    const t = await text(p);
    const ueberträgt = /Wird übertragen|Fertig|Zum Ordner/.test(await p.locator('.modal').innerText().catch(() => ''));
    ok(t.includes('Ein Teil der App ließ sich nicht laden.') && !ueberträgt, `Nr. 3: ${was} fehlt: Meldung, nichts übertragen`);
    await ctx.close();
  }
}

if (teil('17')) {
  // Nr. 17: „SD-Karte neu aufbauen“ und „Umziehen“ gehen zu, wenn die SD-Karte vor der Sicherung gezogen wird.
  for (const art of ['rebuild', 'move']) {
    const { p, ctx } = await neu();
    await zeige(p, 'aufbauen', art); await warte(p, 1200);
    const vorher = await p.locator('.modal').count();
    await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 700);
    const t = await text(p);
    ok(vorher === 1 && await p.locator('.modal').count() === 0 && (t.match(/SD-Karte nicht mehr da\./g) ?? []).length === 1, `Nr. 17: ${art}: SD-Karte weg vor der Sicherung schließt mit einer Meldung`);
    await ctx.close();
  }
}

if (teil('27')) {
  // Nr. 27: Hinweis „Neue Version“ › „Neu laden“ mit halb getipptem Namen im Fach: erst speichern, dann neu laden.
  const { p, ctx } = await neu([390, 844]);
  await zeige(p, 'swneu'); await warte(p, 300);
  await kachel(p, '09').click(); await warte(p, 900);
  await fach(p).getByRole('button', { name: /^Angaben/ }).click(); await warte(p, 600); // am Handy zugeklappt
  await fach(p).getByLabel('Name', { exact: true }).fill('Halb getippt'); await warte(p, 150);
  // Am Handy liegt das Fach über allem; der Hinweis steht über dem Regal. Den Knopf direkt auslösen wie ein Klick.
  // Die erfundene SD-Karte kommt nach dem Neuladen frisch vom Testserver: was im Katalog stand, wird kurz vorher gemerkt.
  await p.evaluate(() => addEventListener('beforeunload', () => { try { sessionStorage.setItem('vorher09', document.querySelector('.shelf-card[aria-label^="09 "]')?.getAttribute('aria-label') ?? ''); } catch {} }));
  const [geladen, gefunden] = await Promise.all([p.waitForEvent('load', { timeout: 15000 }).then(() => true, () => false), p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Neu laden'); b?.click(); return !!b; })]);
  if (!geladen || !gefunden) console.log(`  (Knopf ${gefunden ? 'da' : 'fehlt'}, neu geladen: ${geladen})`);
  await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await warte(p, 600);
  const k = await p.evaluate(() => sessionStorage.getItem('vorher09') ?? '');
  ok(k.includes('Halb getippt'), `Nr. 27: vor dem Neuladen ist der getippte Name gespeichert (${k})`);
  await ctx.close();
}

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
