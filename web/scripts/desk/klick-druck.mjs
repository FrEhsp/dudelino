// Sticker: als PDF speichern (Dialog „Speichern unter“) und drucken. Windows: Druckdialog des Fensters oder das PDF im
// PDF-Programm; Mac: eigener Dialog mit zwei Druckern (CUPS). Dazu der Lötplan ohne „Bild nicht gefunden“ und Firmware
// mit dem Anschluss der Box.
//   DIST=/tmp/desk-win node scripts/desk/klick-druck.mjs
import { chromium } from 'playwright';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
/** Seitenzahl und erste Blattgröße in mm, aus dem PDF selbst. */
const pdf = (b) => {
  const t = b.toString('latin1');
  const m = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(t);
  return { ok: t.startsWith('%PDF'), seiten: (t.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length, mm: m ? [m[1], m[2]].map((x) => Math.round((Number(x) * 25.4) / 72)) : null };
};
for (const os of SYSTEME) {
  const f = await falschesTauri({ os });
  const { p, ctx } = await f.seite(browser);
  const oben = () => p.evaluate(() => (([...document.querySelectorAll('.modal')].at(-1)) ?? document.body).innerText.replace(/\s+/g, ' '));
  const da = (re, ms = 20000) => p.waitForFunction(([s]) => new RegExp(s, 'i').test(document.body.innerText.replace(/\s+/g, ' ')), [re.source], { timeout: ms }).then(() => true, () => false);
  const ohneCover = async () => { const so = p.getByRole('button', { name: /^So (drucken|speichern)$/ }); await so.waitFor({ timeout: 1500 }).then(() => so.click(), () => undefined); };
  // Vier Ordner reichen.
  await p.evaluate(() => window.__bsFoto.zeige('stickerwahl', '1+3+4+5'));
  await p.waitForTimeout(1800);

  // Speichern
  f.antwort.speichern = true;
  await p.getByRole('button', { name: 'Als PDF speichern' }).first().click();
  await ohneCover();
  ok(await da(/gespeichert/), `${os}: „Als PDF speichern“ meldet es`, await oben());
  const namen = f.rufe('dialog_save').map((x) => x.args.suggestedName);
  const ziel = f.echt(f.heim);
  const dateien = readdirSync(ziel).filter((n) => n.endsWith('.pdf'));
  const g = dateien[0] ? pdf(readFileSync(`${ziel}/${dateien[0]}`)) : null;
  ok(dateien.length === 1 && g.ok && g.seiten >= 1 && g.mm?.join('x') === '210x297', `${os}: PDF in A4 liegt am gewählten Ort`, { namen, dateien, g });
  ok(!/[\\/:*?"<>|]/.test(namen[0] ?? '?'), `${os}: Dateiname geht unter Windows (${namen[0]})`);
  // Abgebrochen: keine Fehlermeldung.
  f.antwort.speichern = null;
  await p.getByRole('button', { name: 'Als PDF speichern' }).first().click();
  await p.waitForTimeout(2500);
  ok(!(await p.locator('.toast-adw.fehler, [role=alert]').count()), `${os}: Speichern abgebrochen, keine Fehlermeldung`);

  // Drucken
  await p.getByRole('button', { name: /Sticker drucken$/ }).last().click();
  await ohneCover();
  const dlg = p.locator('.modal').last();
  await dlg.waitFor({ timeout: 20000 });
  await p.waitForTimeout(300);
  if (os === 'windows') {
    await dlg.getByRole('button', { name: 'Drucker wählen …' }).click();
    ok(await p.waitForFunction(() => window.__gedruckt === 1, null, { timeout: 20000 }).then(() => true, () => false), `${os}: Druckdialog des Fensters geht auf`);
    await p.waitForTimeout(500);
    await p.getByRole('button', { name: /Sticker drucken$/ }).last().click();
    await dlg.getByRole('button', { name: 'Im PDF-Programm öffnen' }).click();
    await da(/PDF im PDF-Programm geöffnet/);
    ok(f.rufe('print_pdf').length === 1 && f.rufe('print_pdf')[0].args.open === true, `${os}: das PDF geht ans PDF-Programm`, f.rufe('print_pdf'));
  } else {
    const t = await oben();
    ok(/EPSON ET[ -]2850|EPSON/i.test(t + (await dlg.locator('option').allInnerTexts()).join(' ')), `${os}: Dialog zeigt die Drucker`, t);
    const sel = dlg.locator('select').first();
    if (await sel.count()) await sel.selectOption({ label: (await sel.locator('option').allInnerTexts()).find((x) => /Brother/i.test(x)) });
    await dlg.getByRole('button', { name: 'Drucken', exact: true }).click();
    ok(await da(/An „.*Brother.*“ geschickt/), `${os}: an den gewählten Drucker geschickt`, await oben());
    const a = f.rufe('print_pdf').at(-1)?.args;
    ok(a?.printer === 'Brother_HL_L3210CW' && !a.open, `${os}: print_pdf mit dem Drucker`, a);
  }
  const g2 = f.letztesPdf ? pdf(f.letztesPdf) : null;
  ok(g2?.ok && g2.mm?.join('x') === '210x297', `${os}: gedruckt wird ein PDF in A4`, g2);
  for (let k = 0; k < 4; k++) await p.keyboard.press('Escape');

  // Lötplan: nie „Bild nicht gefunden“, auch nicht kurz (im Desktop-Bau gibt es nur die Vektorbilder).
  await p.evaluate(() => { window.__fehlbild = 0; new MutationObserver(() => { if (/Bild nicht gefunden/.test(document.body.innerText)) window.__fehlbild++; }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
  const nicht = []; // gesamtplaene.json fehlt nur im schnellen Bau mit LOETPLAN_GESAMT=off
  p.on('response', (r) => { if (r.status() === 404 && !/gesamtplaene\.json$/.test(r.url())) nicht.push(r.url().split('/').slice(-2).join('/')); });
  for (const plan of ['classic-3-platine', 'aio-3', 'classic-3-platine|drehgeber']) {
    await p.evaluate((a) => window.__bsFoto.zeige('loetplan', a), plan);
    await p.waitForTimeout(2200);
    const bild = await p.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.getBoundingClientRect().width > 300).map((i) => [i.complete, i.naturalWidth])[0]);
    ok(bild?.[0] && bild[1] > 0, `${os}: Lötplan ${plan} ist zu sehen`, bild);
  }
  ok(!(await p.evaluate(() => window.__fehlbild)), `${os}: „Bild nicht gefunden“ blitzt nie auf`);
  ok(!nicht.length, `${os}: keine Anfrage ins Leere`, nicht);
  for (let k = 0; k < 4; k++) await p.keyboard.press('Escape');

  // Firmware: der Anschluss der Box steht zur Wahl.
  const box = os === 'windows' ? 'COM5' : '/dev/cu.usbserial-1410';
  f.anschluesse = [{ id: box, path: box, label: `USB-Serial CH340 (${box.split('/').at(-1)})`, usbVendorId: 0x1a86, usbProductId: 0x7523, manufacturer: 'wch.cn', product: 'USB-SERIAL CH340', serialNumber: null }];
  if (os === 'windows') f.anschluesse.unshift({ id: 'COM3', path: 'COM3', label: 'Serieller Anschluss (COM3)', usbVendorId: null, usbProductId: null, manufacturer: null, product: null, serialNumber: null });
  await p.evaluate(() => window.__bsFoto.zeige('firmware', ''));
  await p.waitForTimeout(1500);
  ok(await da(os === 'windows' ? /COM5/ : /usbserial-1410|CH340/), `${os}: Firmware zeigt den Anschluss der Box`, (await oben()).slice(0, 700));
  ok(!p.fehler.length, `${os}: keine Fehler in der Seite`, p.fehler);
  const uebel = await p.evaluate(() => window.__uebel);
  ok(!uebel.length && !f.unbekannt.size, `${os}: nichts, was das Fenster nicht kann`, [...uebel, ...f.unbekannt]);
  await ctx.close(); await f.ende();
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
