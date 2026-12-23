// Klick-Test der Hauptwege nach dem Zusammenführen: Zurück im Browser, Escape, jede Zeile der Werkstatt,
// Lötplan mit 3 Extras und „Schritt für Schritt“, Titel hinzufügen bis zur Übertragung, Karte einrichten,
// Sticker als PDF, SD-Karte im offenen Dialog ziehen. Meldet Fehler aus der Konsole der Seite.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-fertig.mjs   (Bilder nach OUT, Vorgabe /tmp/bs-klick-fertig)
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const OUT = process.env.OUT ?? '/tmp/bs-klick-fertig';
mkdirSync(OUT, { recursive: true });
const MP3 = new URL('../../tests/fixtures/library/tagged.mp3', import.meta.url).pathname;
const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (w, was) => { console.log(`${w ? 'ok  ' : 'FEHL'} ${was}`); if (!w) fehler++; };

async function neu(groesse = [1366, 768], mitKarte = true) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, acceptDownloads: true });
  if (mitKarte) await ctx.addInitScript(PROBE);
  // Dateiwahl und Speichern über <input> und Download, damit Playwright sie bedienen kann.
  await ctx.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; window.__gedruckt = 0; window.print = () => { window.__gedruckt++; window.dispatchEvent(new Event('afterprint')); }; });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*(404|net::ERR_INTERNET)/.test(m.text())) console.log(`   konsole: ${m.text().slice(0, 240)}`); });
  if (mitKarte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (mitKarte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.waitForTimeout(300);
  return { p, ctx };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const w = (p, ms = 400) => p.waitForTimeout(ms);
const ebenen = (p) => p.evaluate(() => document.querySelectorAll('.nav-page').length + document.querySelectorAll('.modal.d-block').length);
const titel = (p) => p.locator('.headerbar-title').last().innerText().catch(() => '');
async function allesZu(p) { for (let i = 0; i < 8 && (await ebenen(p)); i++) { await p.keyboard.press('Escape'); await w(p, 250); } }

{ // Zurück im Browser und Escape über Reiter, Unterseite, Dialog
  const { p, ctx } = await neu();
  await p.getByRole('button', { name: 'Werkstatt' }).click(); await w(p);
  await p.locator('.werkstatt').getByText('Sichern und umziehen').click(); await w(p);
  ok(await titel(p) === 'Sichern und umziehen', 'Werkstatt › Sichern und umziehen');
  await p.locator('.nav-page').getByText('SD-Karte neu aufbauen').click(); await w(p, 600);
  const tiefe = await ebenen(p);
  ok(tiefe >= 2, `Neu aufbauen öffnet eine weitere Ebene (${tiefe})`);
  await p.goBack(); await w(p);
  ok(await ebenen(p) === tiefe - 1, 'Zurück schließt die oberste Ebene');
  await p.goBack(); await w(p);
  ok(await ebenen(p) === 0 && await p.locator('.werkstatt').count() === 1, 'Zurück: wieder in der Werkstatt');
  await p.goBack(); await w(p);
  ok((await p.locator('nav.view-switcher .active').first().innerText()) === 'Meine Box', 'Zurück: Meine Box');
  ok(p.url().startsWith(server.url), 'App nicht verlassen');
  await zeige(p, 'fach', '3'); await w(p, 500);
  await zeige(p, 'dlg', 'nummer.3'); await w(p, 600);
  ok(await p.locator('.modal.d-block').count() === 1, 'Dialog über dem Fach');
  await p.keyboard.press('Escape'); await w(p);
  ok(await p.locator('.modal.d-block').count() === 0 && await p.locator('.split-sidebar').count() === 1, 'Escape: Dialog zu, Fach bleibt');
  await p.keyboard.press('Escape'); await w(p);
  ok(await p.evaluate(() => !document.querySelector('.split-sidebar') || !document.querySelector('.split-sidebar .fach, .split-sidebar [aria-label="Mehr für diesen Ordner"]')), 'Escape: Fach zu');
  await ctx.close();
}

{ // Jede Zeile der Werkstatt öffnet etwas, ohne Fehler; dazu die Unterseiten
  const { p, ctx } = await neu();
  await zeige(p, 'werkstatt'); await w(p);
  const zeilen = await p.locator('.werkstatt .row-item').allInnerTexts();
  ok(zeilen.length === 13, `Werkstatt: ${zeilen.length} Zeilen (${zeilen.map((z) => z.split('\n')[0]).join(', ')})`);
  for (const z of zeilen.map((x) => x.split('\n')[0])) {
    await p.locator('.werkstatt .row-item', { hasText: z }).first().click();
    await w(p, 900);
    const n = await ebenen(p);
    ok(n >= 1, `Werkstatt › ${z}: ${n ? (await titel(p)) || 'offen' : 'nichts offen'}`);
    if (z === 'Tasten beschriften' || z === 'Sichern und umziehen') {
      const unter = (await p.locator('.nav-page .row-item').allInnerTexts()).map((x) => x.split('\n')[0]);
      for (const u of unter) {
        await p.locator('.nav-page .row-item', { hasText: u }).first().click(); await w(p, 900);
        ok(await ebenen(p) >= 2, `  › ${u}: ${(await titel(p)) || 'offen'}`);
        await p.keyboard.press('Escape'); await w(p, 300);
        if (await ebenen(p) > 1) { await p.keyboard.press('Escape'); await w(p, 300); }
      }
    }
    await allesZu(p);
    ok(await ebenen(p) === 0 && await p.locator('.werkstatt').count() === 1, `  zurück in der Werkstatt`);
  }
  await ctx.close();
}

{ // Lötplan mit 3 Extras und Schritt für Schritt
  const { p, ctx } = await neu([1366, 768]);
  await zeige(p, 'loetplan', 'classic-3-buchse|'); await w(p, 900);
  for (const x of ['Drehknopf für die Lautstärke', 'Tasten mit LED', 'Dauerlicht gegen das Abschalten der Powerbank']) {
    await p.locator('.lp-links .row-item', { hasText: x }).locator('input').first().check({ force: true }).catch(async () => { await p.locator('.lp-links').getByText(x, { exact: true }).click(); });
    await w(p, 500);
  }
  const src = await p.locator('.zoom-flaeche img').getAttribute('data-src').catch(() => '');
  ok(/gesamt\//.test(src ?? '') && /drehgeber/.test(src ?? '') && /ledtasten/.test(src ?? '') && /dauerled/.test(src ?? ''), `3 Extras: Gesamtplan ${src}`);
  const imgOk = await p.locator('.zoom-flaeche img').evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false);
  ok(imgOk, 'Bild geladen');
  ok(await p.locator('.lp-links').getByText('Teile', { exact: true }).count() >= 1, 'Gruppe „Teile“');
  await p.getByRole('radio', { name: /^Schritt(e| für Schritt)$/ }).click(); await w(p, 600);
  const s1 = await p.locator('.zoom-flaeche img').getAttribute('data-src');
  await p.getByRole('button', { name: 'Nächster Schritt' }).click(); await w(p, 600);
  const s2 = await p.locator('.zoom-flaeche img').getAttribute('data-src');
  ok(s1 !== s2, `Schritt für Schritt blättert (${s1?.split('/').pop()} → ${s2?.split('/').pop()})`);
  await p.screenshot({ path: `${OUT}/loetplan-3-extras-schritte.png` });
  await ctx.close();
}

{ // Titel hinzufügen bis zur Übertragung
  const { p, ctx } = await neu([1366, 768]);
  const vorher = await p.evaluate(() => document.querySelectorAll('.shelf-card').length);
  await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await w(p, 600);
  ok(await p.locator('.modal.d-block').count() === 1, 'Titel hinzufügen: Dialog');
  const wahl = p.waitForEvent('filechooser', { timeout: 8000 }).catch(() => null);
  await p.locator('.modal').getByRole('button', { name: 'Dateien auswählen …' }).click();
  const fc = await wahl;
  ok(!!fc, 'Dateiwahl geht auf');
  if (fc) await fc.setFiles([MP3]);
  await w(p, 2500);
  const los = p.locator('.modal').getByRole('button', { name: 'Auf die SD-Karte übertragen' });
  ok(await los.count() === 1, 'Knopf „Auf die SD-Karte übertragen“');
  await p.screenshot({ path: `${OUT}/hinzufuegen-vorher.png` });
  if (await los.count()) {
    await los.click();
    await p.waitForFunction(() => /fertig|übertragen|Fertig/i.test(document.querySelector('.modal')?.textContent ?? '') && !document.querySelector('.modal .progress'), null, { timeout: 30000 }).catch(() => {});
    await w(p, 1500);
    await p.screenshot({ path: `${OUT}/hinzufuegen-fertig.png` });
    await allesZu(p); await w(p, 800);
    const nachher = await p.evaluate(() => document.querySelectorAll('.shelf-card').length);
    ok(nachher === vorher + 1, `Ein neuer Ordner im Regal (${vorher} → ${nachher})`);
  }
  await ctx.close();
}

{ // Karte einrichten
  const { p, ctx } = await neu([1366, 768]);
  await zeige(p, 'fach', '3'); await w(p, 500);
  await p.locator('.split-sidebar').getByRole('button', { name: 'Karte einrichten' }).first().click(); await w(p, 1200);
  ok(await ebenen(p) >= 1, `Karte einrichten aus dem Fach: ${await titel(p)}`);
  ok(await p.getByText('Karte einrichten mit').count() >= 1, 'Zeile „Karte einrichten mit“');
  await p.screenshot({ path: `${OUT}/karte-einrichten.png` });
  await allesZu(p);
  await p.getByRole('button', { name: 'Hauptmenü' }).first().click();
  await p.locator('.dropdown-menu').getByText('Karte einrichten').click(); await w(p, 1000);
  ok(await ebenen(p) >= 1, 'Karte einrichten aus dem Hauptmenü');
  await ctx.close();
}

{ // Sticker als PDF
  const { p, ctx } = await neu([1366, 768]);
  await p.getByRole('button', { name: 'Sticker drucken' }).first().click(); await w(p, 2500);
  const knopf = p.locator('.sticker-fuss').getByRole('button', { name: 'Als PDF speichern' });
  ok(await knopf.count() === 1, 'Knopf „Als PDF speichern“');
  const dl = p.waitForEvent('download', { timeout: 60000 }).catch(() => null);
  await knopf.click(); await w(p, 800);
  // Frage nach fehlenden Covern: ohne Cover weiter.
  const frage = p.locator('.modal.d-block');
  if (await frage.count()) {
    const weiter = frage.getByRole('button').filter({ hasNotText: /Abbrechen|Schließen|suchen/i }).last();
    console.log(`   Frage: ${(await frage.innerText()).replace(/\s+/g, ' ').slice(0, 120)}`);
    await weiter.click();
  }
  const d = await dl;
  const pfad = d && (await d.path());
  const kopf = pfad ? readFileSync(pfad).subarray(0, 5).toString() : '';
  ok(kopf === '%PDF-', `Sticker-PDF: ${d?.suggestedFilename()} ${pfad ? statSync(pfad).size : 0} Bytes`);
  await ctx.close();
}

{ // SD-Karte im offenen Dialog ziehen
  const { p, ctx } = await neu([1366, 768]);
  for (const [modus, arg] of [['dlg', 'nummer.3'], ['ansagen', 'dialog'], ['kopieren', ''], ['inhaltsliste', '']]) {
    await zeige(p, modus, arg); await w(p, 1300);
    const offen = await p.locator('.modal.d-block, .nav-page').count();
    await p.evaluate(() => window.__bsFoto.karteWeg()); await w(p, 800);
    const zu = await p.locator('.modal.d-block').count();
    if (zu) await p.screenshot({ path: `${OUT}/gezogen-${modus}.png` });
    const meldung = await p.locator('.toast-stack .toast-text').allInnerTexts().catch(() => []);
    ok(offen >= 1 && zu === 0 && meldung.some((m) => m.includes('SD-Karte nicht mehr da')), `SD-Karte gezogen in ${modus}${arg ? ':' + arg : ''}: Dialog zu, Meldung (${meldung.join(' | ').slice(0, 80)})`);
    await allesZu(p);
    // Wieder einlesen für den nächsten Fall.
    await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }).catch(() => {});
    await w(p, 400);
  }
  await ctx.close();
}

await browser.close(); await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
