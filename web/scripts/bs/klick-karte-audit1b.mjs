// Klick-Test nach Audit-Schleife 1b für Karte einrichten, Spezialkarten und Lötplan:
// K1 (kein „Nächste Karte“ nach einer festen Karte), KG1 (der Knopf schreibt die Nummer, die er nennt), KG3 (nächste
// Nummer mit Titeln), K2 (zwei Spalten, Schritte ohne Scrollen), KG2 (Hauptmenü öffnet immer den allgemeinen Dialog),
// KG4 (Spielart bleibt markiert), K4 (Titel, den es nicht gibt), K10 (gelöschte Karte), K14 (Liste einfügen zählt nur neue),
// KG5 (Spezialkarte aus der Liste nehmen), K11 (Überraschungsnummer), K6 (USB ohne Box: nur der Zustand), K13 (Lötplan-Schritt nach dem Neuladen), KG6/K16 (PDF-Name und Meldung).
//   DIST=/tmp/bs-karte BENCH_CARD=mia node scripts/bs/klick-karte-audit1b.mjs   (nur einige: NUR=K1,KG1)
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

async function neu(groesse = [1366, 768], init) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, acceptDownloads: true });
  await ctx.addInitScript(PROBE);
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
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
const M = (p) => p.locator('.modal.d-block');
const txt = async (l) => (await l.innerText()).replace(/\n+/g, ' | ');
const toast = (p) => p.evaluate(() => [...document.querySelectorAll('.toast-adw')].map((t) => t.innerText.replace(/\n+/g, ' ')).join(' ‖ '));
const auflegen = (p) => p.evaluate(() => window.__bsLeser.auflegen());
const weg = (p) => p.evaluate(() => window.__bsLeser.weg());
/** The folder number on the card in the probe reader (byte 5 of 1337b347…). */
const nummerAufKarte = async (p) => parseInt((await p.evaluate(() => window.__bsLeser.karte())).slice(10, 12), 16);
const einrichten = (p) => M(p).first().locator('.modal-footer').getByRole('button', { name: 'Karte einrichten' });
const spezialHinzu = async (p, name = 'Stopptanz') => {
  await M(p).first().getByText('Andere Karte').click(); await w(p);
  await M(p).last().getByText('Spezialkarte').click(); await w(p, 600);
  await M(p).last().getByText(name, { exact: true }).click(); await w(p, 300);
};
const menueKarte = async (p) => { await p.locator('[aria-label="Hauptmenü"]').click(); await w(p); await p.locator('.dropdown-menu').getByText('Karte einrichten').first().click(); await w(p, 1500); };

if (teil('K1')) { // feste Karte: kein „Nächste Karte“ (Spezialkarte im Dialog, Spezialkarten-Seite › Einrichten)
  const { p, ctx } = await neu();
  await zeige(p, 'karte', 'probeleser'); await w(p, 1200);
  await spezialHinzu(p);
  await M(p).last().getByRole('button', { name: 'Hinzufügen' }).click(); await w(p, 900);
  await einrichten(p).click(); await w(p);
  await auflegen(p); await w(p, 2500);
  const blatt = await txt(M(p).last());
  ok(/Fertig/.test(blatt), `K1: Spezialkarte geschrieben (${blatt.slice(0, 80)})`);
  ok(!(await M(p).last().getByRole('button', { name: /Nächste Karte/ }).count()), 'K1: nach der Spezialkarte kein „Nächste Karte“');
  await M(p).last().getByRole('button', { name: 'Fertig', exact: true }).click(); await w(p);
  await M(p).first().getByRole('button', { name: 'Schließen' }).click(); await w(p, 500);
  await weg(p);
  await zeige(p, 'spezial'); await w(p, 1200);
  await p.getByRole('button', { name: 'Einrichten', exact: true }).first().click(); await w(p, 1200);
  await einrichten(p).click(); await w(p);
  await auflegen(p); await w(p, 2500);
  ok(!(await M(p).last().getByRole('button', { name: /Nächste Karte/ }).count()), 'K1: Spezialkarten › Einrichten: kein „Nächste Karte“');
  await ctx.close();
}

if (teil('KG1')) { // „Nächste Karte“ mehrmals: jede Karte bekommt die Nummer, die der Knopf nennt
  const { p, ctx } = await neu();
  await zeige(p, 'karte', 'probeleser'); await w(p, 1200);
  await einrichten(p).click(); await w(p);
  await auflegen(p); await w(p, 2500);
  let vorher = await nummerAufKarte(p);
  ok(vorher === 5, `KG1: erste Karte Nr. ${vorher}`);
  for (let i = 0; i < 3; i++) {
    await weg(p); await w(p, 500);
    const k = M(p).last().getByRole('button', { name: /Nächste Karte/ });
    if (!(await k.count())) { ok(false, `KG1: Runde ${i + 1}: kein „Nächste Karte“`); break; }
    const nr = Number((await k.innerText()).match(/Nr\. (\d+)/)?.[1]);
    ok(nr > vorher, `KG1: Runde ${i + 1}: Knopf nennt Nr. ${nr} (vorher ${vorher})`);
    await k.click(); await w(p, 700);
    await auflegen(p); await w(p, 2500);
    const auf = await nummerAufKarte(p);
    ok(auf === nr, `KG1: Runde ${i + 1}: auf der Karte steht Nr. ${auf}, der Knopf sagte ${nr}`);
    vorher = auf;
  }
  await ctx.close();
}

if (teil('KG3')) { // nach Nr. 09 kommt auf Mias SD-Karte Nr. 13
  const { p, ctx } = await neu();
  await p.evaluate(() => window.__bsFoto.zeige('karte', 'probeleser'));
  await w(p, 1200);
  await M(p).first().getByText('Andere Karte').click(); await w(p);
  await M(p).last().locator('.list-group-item', { hasText: /^09/ }).first().click(); await w(p, 600);
  await einrichten(p).click(); await w(p);
  await auflegen(p); await w(p, 2500);
  ok((await nummerAufKarte(p)) === 9, 'KG3: Karte für Nr. 09 geschrieben');
  const k = M(p).last().getByRole('button', { name: /Nächste Karte/ });
  const label = (await k.count()) ? await k.innerText() : '';
  ok(label.includes('Nr. 13'), `KG3: Knopf „${label}“ nennt Nr. 13`);
  await ctx.close();
}

if (teil('KG2')) { // Hauptmenü › Karte einrichten nach einer Spezialkarte: wieder der allgemeine Dialog
  for (const groesse of [[1366, 768], [390, 844]]) {
    const { p, ctx } = await neu(groesse);
    await menueKarte(p);
    await spezialHinzu(p);
    await M(p).last().getByRole('button', { name: 'Hinzufügen' }).click(); await w(p, 900);
    await M(p).first().getByRole('button', { name: 'Schließen' }).click(); await w(p, 600);
    await menueKarte(p);
    const d = M(p).first();
    ok((await d.getByText('Andere Karte').count()) > 0, `KG2 ${groesse[0]}: „Andere Karte“ da`);
    ok((await d.getByRole('button', { name: /Viele Karten/ }).count()) > 0, `KG2 ${groesse[0]}: „Viele Karten“ da`);
    ok(!(await txt(d)).includes('Pausen alle'), `KG2 ${groesse[0]}: Dialog nicht fest auf Stopptanz`);
    await ctx.close();
  }
}

if (teil('K2')) { // zwei Spalten ab md, „Schritt 1“ ohne Scrollen
  for (const [b, h] of [[1366, 768], [2000, 1250], [768, 1024], [390, 844]]) {
    const { p, ctx } = await neu([b, h]);
    await zeige(p, 'karte', 'box'); await w(p, 1200);
    const m = await M(p).first().locator('.modal-content').boundingBox();
    const schritt = await M(p).first().getByText('Jetzt an der Box').boundingBox();
    const womit = await M(p).first().locator('.combo-row', { hasText: 'Karte einrichten mit' }).boundingBox();
    const breit = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(breit, `K2 ${b}x${h}: nichts ragt seitlich heraus`);
    if (b >= 768) {
      ok(m.width > 700, `K2 ${b}x${h}: Dialog ${Math.round(m.width)} px breit`);
      ok(schritt && schritt.y + schritt.height < m.y + m.height - 60, `K2 ${b}x${h}: „Jetzt an der Box“ bei y ${Math.round(schritt?.y)} sichtbar (Dialog bis ${Math.round(m.y + m.height)})`);
      const kopf = await M(p).first().getByText('Andere Karte').boundingBox();
      ok(womit && kopf && womit.x > kopf.x + 200, `K2 ${b}x${h}: „Karte einrichten mit“ rechts neben der Karte`);
    }
    await ctx.close();
  }
}

if (teil('KG4')) { // Karte mit freier Nummer › Abbrechen: die Spielart bleibt markiert
  const { p, ctx } = await neu();
  await zeige(p, 'karte', '9'); await w(p, 1200);
  const vorher = await M(p).first().locator('input[type=radio]:checked').count();
  await M(p).first().getByRole('button', { name: 'Mehr zur Karte' }).click(); await w(p, 300);
  await p.getByText('Karte mit freier Nummer …').click(); await w(p, 700);
  await M(p).last().getByRole('button', { name: 'Abbrechen' }).click(); await w(p, 600);
  const nachher = await M(p).first().locator('input[type=radio]:checked').count();
  ok(vorher === 1 && nachher === 1, `KG4: markierte Spielart vorher ${vorher}, nachher ${nachher}`);
  await ctx.close();
}

if (teil('K4')) { // Nr. 45, Einzel, Titel 3: die Auswahl zeigt Titel 3
  const { p, ctx } = await neu();
  await zeige(p, 'karte', '9'); await w(p, 1200);
  await M(p).first().getByRole('button', { name: 'Mehr zur Karte' }).click(); await w(p, 300);
  await p.getByText('Karte mit freier Nummer …').click(); await w(p, 700);
  const d = M(p).last();
  await d.locator('input[type=number]').first().fill('45'); await w(p, 300);
  await d.getByText('Mehr Arten').click(); await w(p, 300);
  await d.getByText('Einzel', { exact: true }).click(); await w(p, 300);
  await d.locator('.combo-row', { hasText: 'Welcher Titel?' }).locator('select').selectOption({ index: 2 }); await w(p, 300);
  await d.getByRole('button', { name: 'In die Liste' }).click(); await w(p, 1200);
  const sel = M(p).first().locator('.combo-row', { hasText: 'Welcher Titel?' }).locator('select');
  const gewaehlt = await sel.evaluate((e) => e.selectedOptions[0]?.textContent ?? '');
  ok(gewaehlt === 'Titel 3', `K4: „Welcher Titel?“ zeigt „${gewaehlt}“`);
  await ctx.close();
}

if (teil('K10')) { // gelöschte Karte wird ohne Rückfrage wieder beschrieben
  const { p, ctx } = await neu();
  await zeige(p, 'karte', 'probeleser'); await w(p, 1200);
  await einrichten(p).click(); await w(p);
  await auflegen(p); await w(p, 2500);
  await M(p).last().getByRole('button', { name: 'Fertig', exact: true }).click(); await w(p, 600);
  await M(p).first().getByRole('button', { name: 'Mehr zum NFC-Leser' }).click(); await w(p, 300);
  await p.getByText('Karte löschen …').click(); await w(p, 1500);
  await M(p).last().getByRole('button', { name: 'Karte löschen' }).click(); await w(p, 1200);
  await M(p).last().getByRole('button', { name: 'Fertig' }).click(); await w(p, 1500);
  await einrichten(p).click(); await w(p, 2500);
  const blatt = await txt(M(p).last());
  ok(!blatt.includes('eben schon eingerichtet') && blatt.includes('Fertig'), `K10: gelöschte Karte neu eingerichtet (${blatt.slice(0, 70)})`);
  await ctx.close();
}

if (teil('K14')) { // Liste einfügen: der Knopf zählt nur Karten, die neu in die Liste kommen
  const { p, ctx } = await neu();
  await zeige(p, 'karte', 'viele'); await w(p, 1000);
  const frei = '1337b347022a04030000';
  // first one line, so it is in the list already
  await p.getByRole('button', { name: 'Mehr Karten' }).click(); await w(p, 300);
  await p.getByText('Liste einfügen …').click(); await w(p, 600);
  await M(p).last().locator('textarea').fill(`${frei};Frei 42`); await w(p, 400);
  await M(p).last().locator('.modal-footer .btn-primary').click(); await w(p, 900);
  await p.getByRole('button', { name: 'Mehr Karten' }).click(); await w(p, 300);
  await p.getByText('Liste einfügen …').click(); await w(p, 600);
  await M(p).last().locator('textarea').fill(`${frei};Frei 42\n1337b347022b04030000;Frei 43\n1337b3470200010f00;Schlummer`); await w(p, 600);
  const knopf = await M(p).last().locator('.modal-footer .btn-primary').innerText();
  ok(knopf === '2 Karten in die Liste', `K14: Knopf „${knopf}“`);
  ok((await txt(M(p).last())).includes('Schon in der Liste.'), 'K14: Zeile mit vorhandener Karte gekennzeichnet');
  await M(p).last().locator('.modal-footer .btn-primary').click(); await w(p, 900);
  ok((await toast(p)).includes('2 Karten stehen jetzt in der Liste'), `K14: Meldung „${await toast(p)}“`);
  await ctx.close();
}

if (teil('KG5')) { // Andere Karte › Spezialkarte: eine Karte aus der Liste lässt sich nehmen
  const { p, ctx } = await neu();
  await zeige(p, 'karte', '9'); await w(p, 1200);
  await spezialHinzu(p);
  await M(p).last().getByRole('button', { name: 'Hinzufügen' }).click(); await w(p, 900);
  await M(p).first().getByRole('button', { name: 'Schließen' }).click(); await w(p, 600);
  await zeige(p, 'karte', '9'); await w(p, 1200);
  await spezialHinzu(p);
  const nehmen = M(p).last().getByRole('button', { name: 'Diese Karte nehmen' });
  ok((await nehmen.count()) === 1, 'KG5: „Diese Karte nehmen“ da');
  ok(!(await txt(M(p).last())).includes('beschreiben'), 'KG5: kein „beschreiben“ im Hinweis');
  if (await nehmen.count()) {
    await nehmen.click(); await w(p, 900);
    ok((await M(p).count()) === 1 && (await txt(M(p).first())).includes('Stopptanz'), 'KG5: Dialog zeigt jetzt Stopptanz');
  }
  await ctx.close();
}

if (teil('K11')) { // Karte mit freier Nummer: Überraschungsnummer nur über Nummern mit Titeln (nach 09 fehlen 10 bis 12)
  const { p, ctx } = await neu();
  await zeige(p, 'karte', '9'); await w(p, 1200);
  await M(p).first().getByRole('button', { name: 'Mehr zur Karte' }).click(); await w(p, 300);
  await p.getByText('Karte mit freier Nummer …').click(); await w(p, 700);
  const d = M(p).last();
  await d.locator('input[type=number]').first().fill('9'); await w(p, 300);
  const n = await d.locator('.combo-row', { hasText: 'Welche Ordner?' }).locator('option').count();
  ok(n <= 1, `K11: Nr. 09: ${Math.max(0, n - 1)} Überraschungsnummern angeboten`);
  await ctx.close();
}

if (teil('K6')) { // USB an die Box: Auswahlfenster ohne Box zu, dann nur der Zustand
  const { p, ctx } = await neu();
  await zeige(p, 'karte', 'usb'); await w(p, 1200);
  const b = M(p).first().getByRole('button', { name: /Box verbinden/ });
  if (!(await b.count())) console.log('K6: kein „Box verbinden …“ in diesem Browser, übersprungen');
  else {
    await b.first().click(); await w(p, 2500);
    const t = await txt(M(p).first());
    ok(!t.includes('brltty') && !t.includes('Keine Box im Auswahlfenster'), 'K6: keine Anleitung im Dialog');
    ok(t.includes('Keine Box ausgewählt'), 'K6: Zustand „Keine Box ausgewählt“');
    ok(!t.includes('Werkstatt › Firmware aufspielen'), 'K6: „Vorschau“ ohne Weg-Beschreibung');
  }
  await ctx.close();
}

if (teil('K13')) { // Lötplan: „Schritt für Schritt“ bleibt nach dem Neuladen
  const { p, ctx } = await neu();
  await zeige(p, 'loetplan', 'classic-5-platine'); await w(p, 1500);
  const umschalter = p.getByText(/^Schritt(e| für Schritt)$/);
  if (!(await umschalter.count())) ok(false, 'K13: kein „Schritt für Schritt“ in diesem Plan');
  else {
    await umschalter.first().click(); await w(p, 600);
    await p.getByRole('button', { name: 'Nächster Schritt' }).click(); await w(p, 600);
    const vor = await p.locator('.lp-schritt .heading').innerText();
    await p.reload(); await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 }); await w(p, 2500);
    const nach = await p.locator('.lp-schritt .heading').innerText().catch(() => '(ganzer Plan)');
    ok(vor.startsWith('Schritt 2') && nach === vor, `K13: vor dem Neuladen „${vor}“, danach „${nach}“`);
  }
  await ctx.close();
}

if (teil('KG6')) { // Lötplan: PDF-Name nennt Ton und Extras, Meldung mit Dateiname wie beim Bild
  // Without the file picker of Chromium the PDF goes out as a download (as in Firefox).
  const { p, ctx } = await neu([1366, 768], () => { delete window.showSaveFilePicker; });
  const namen = [];
  for (const arg of ['classic-5-platine', 'classic-5-buchse|ring']) {
    await zeige(p, 'loetplan', arg); await w(p, 2000);
    const vorher = (await toast(p)).split(' ‖ ').filter((x) => /gespeichert/i.test(x)).length;
    await p.getByRole('button', { name: 'Mehr', exact: true }).click(); await w(p, 300);
    await p.locator('.dropdown-menu.show').getByText('Als PDF speichern …').click();
    await p.waitForFunction((n) => [...document.querySelectorAll('.toast-adw')].filter((t) => /gespeichert/i.test(t.innerText)).length > n, vorher, { timeout: 30000 }).catch(() => {});
    const t = (await toast(p)).split(' ‖ ').filter((x) => /gespeichert/i.test(x)).pop() ?? '';
    const name = /Gespeichert: „(.+\.pdf)“/.exec(t)?.[1] ?? '';
    ok(!!name, `K16: Meldung „${t}“ nennt die Datei`);
    namen.push(name);
    await p.keyboard.press('Escape'); await w(p, 300);
  }
  ok(namen[0] && namen[1] && namen[0] !== namen[1], `KG6: verschiedene PDF-Namen: ${namen.join(' / ')}`);
  ok(/Kopfhörerplatine/.test(namen[0]) && /Kopfhörerbuchse/.test(namen[1]) && /LED-Ring/.test(namen[1]), 'KG6: Name nennt Ton und Extras');
  await ctx.close();
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
