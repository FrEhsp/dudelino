// NFC-Leser am USB: Karte einrichten und beschreiben, Leser fehlt, erscheint, wird abgezogen; Werkstatt liest und löscht.
//   DIST=/tmp/desk-win node scripts/desk/klick-nfc.mjs
import { chromium } from 'playwright';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
const text = (p) => p.evaluate(() => (([...document.querySelectorAll('.modal')].at(-1)) ?? document.body).innerText.replace(/\s+/g, ' '));
const PICC = (os) => (os === 'macos' ? 'ACS ACR122U PICC Interface' : 'ACS ACR122U PICC Interface 0');
for (const os of SYSTEME) {
  const f = await falschesTauri({ os });
  const { p, ctx } = await f.seite(browser);
  const da = (re, ms = 8000) => p.waitForFunction(([s, i]) => new RegExp(s, i).test((([...document.querySelectorAll('.modal')].at(-1)) ?? document.body).innerText.replace(/\s+/g, ' ')), [re.source, re.flags], { timeout: ms }).then(() => true, () => false);
  const modal = p.locator('.modal').last();
  await p.evaluate(() => window.__bsFoto.zeige('karte', '3'));
  await p.waitForTimeout(800);
  // Je nach Baukasten eine Auswahl (select) oder anklickbare Zeilen.
  const wahl = modal.locator('select', { has: p.locator('option', { hasText: 'NFC-Leser am Computer' }) });
  if (await wahl.count()) await wahl.first().selectOption({ label: 'NFC-Leser am Computer' });
  else await modal.getByText('NFC-Leser am Computer').first().click();
  ok(await da(/NFC-Leser nicht gefunden/), `${os}: kein Leser, das steht da`, await text(p));
  ok(await da(/Geht auch ohne Leser/), `${os}: und wie es ohne geht`);
  // Eingesteckt: erscheint von selbst. Der ACR122U meldet zwei Leser, der Chipkartenschacht (SAM) ist nicht gemeint.
  f.leser = ['ACS ACR122U SAM Interface 0', PICC(os)];
  ok(await da(/Keine Karte auf dem Leser/, 9000), `${os}: Leser eingesteckt, erscheint von selbst`, await text(p));
  f.nfcKarte = { uid: '04A1B2C3', data: Array(16).fill(0) };
  await p.waitForTimeout(1500);
  ok(f.rufe('nfc_wait_card').every((x) => x.args.reader === PICC(os)), `${os}: nimmt den Leser für Karten, nicht den Schacht`);
  const los = modal.getByRole('button', { name: /beschreiben|einrichten/i }).last();
  await los.click();
  // Karte liegt: wird geschrieben und geprüft; auf Rückfrage („Karte auflegen“) neu auflegen.
  for (let i = 0; i < 40 && !f.rufe('nfc_write').length; i++) { await p.waitForTimeout(250); if (i === 8) { f.nfcKarte = null; await p.waitForTimeout(500); f.nfcKarte = { uid: '04A1B2C4', data: Array(16).fill(0) }; } }
  const d = f.nfcKarte?.data ?? [];
  ok(d[0] === 0x13 && d[1] === 0x37 && d[2] === 0xb3 && d[3] === 0x47, `${os}: Karte trägt den TonUINO-Kopf`, d);
  ok(d[5] === 3, `${os}: und den Ordner 3`, d);
  ok(await da(/fertig|beschrieben|eingerichtet/i), `${os}: sagt, dass sie fertig ist`, await text(p));
  // Leser abgezogen.
  await p.waitForTimeout(1200);
  f.nfcKarte = null; f.leser = [];
  await p.waitForTimeout(500);
  for (let k = 0; k < 4; k++) await p.keyboard.press('Escape');
  await p.waitForTimeout(300);

  // Werkstatt: dieselbe Karte lesen und löschen.
  f.leser = [PICC(os)];
  f.nfcKarte = { uid: '04A1B2C4', data: d.length ? d : Array(16).fill(0) };
  await p.evaluate(() => window.__bsFoto.zeige('werkstatt', ''));
  await p.waitForTimeout(500);
  await p.getByText('Karte lesen oder löschen').first().click();
  ok(await da(/Ordner 0?3|Nr\. 0?3|Morning Songs/), `${os} Werkstatt: liest die Karte`, await text(p));
  const vorher = f.rufe('nfc_write').length;
  const loeschen = modal.getByRole('button', { name: /Löschen/ }).first();
  await loeschen.click();
  await p.waitForTimeout(400);
  const nochmal = p.locator('.modal').last().getByRole('button', { name: /löschen/i }).last();
  if (f.rufe('nfc_write').length === vorher && await nochmal.count()) await nochmal.click();
  await p.waitForTimeout(1200);
  ok(f.nfcKarte.data.every((x) => x === 0), `${os} Werkstatt: Karte ist wieder leer`, f.nfcKarte.data);
  for (let k = 0; k < 4; k++) await p.keyboard.press('Escape');

  // Kein PC/SC-Dienst: eine Zeile, keine Fehlermeldung vom System.
  f.leser = null; f.nfcKarte = null;
  await p.evaluate(() => window.__bsFoto.zeige('karte', '3'));
  await p.waitForTimeout(1500);
  const t = await text(p);
  ok(/Dienst für NFC-Leser läuft nicht|NFC-Leser nicht gefunden/.test(t) && !/pcsc|sudo|apt/i.test(t), `${os}: ohne Dienst ein verständlicher Satz`, t.slice(0, 900));
  ok(!p.fehler.length, `${os}: keine Fehler in der Seite`, p.fehler);
  ok(!f.unbekannt.size, `${os}: keine unbekannten Befehle`, [...f.unbekannt]);
  await ctx.close(); await f.ende();
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
