// Arbeitskopie: Fälle, in denen etwas verloren gehen könnte. Karte mitten im Holen gezogen und danach am Computer
// weitergearbeitet, Unterordner auf der Karte, gelöschte Ordner, leer geräumte Kopie.
//   DIST=/tmp/desk-win node scripts/desk/klick-kopie-sicher.mjs
import { chromium } from 'playwright';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureCard } from '../bench/card.mjs';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
const text = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const steht = (p, was, ms = 25000) => p.waitForFunction((w) => new RegExp(w).test(document.body.innerText.replace(/\s+/g, ' ')), was, { timeout: ms }).then(() => true, () => false);

const klein = mkdtempSync(join(tmpdir(), 'kleine-karte-'));
cpSync((await ensureCard()).card, klein, { recursive: true, preserveTimestamps: true });
for (const n of readdirSync(klein)) if (/^\d\d$/.test(n) ? Number(n) > 6 : n === 'mp3' || n === 'advert') rmSync(join(klein, n), { recursive: true });

for (const os of SYSTEME) {
  const f = await falschesTauri({ os, karte: false });
  await f.einstecken({ inhalt: klein });
  const { p, ctx } = await f.seite(browser);
  let karte = f.laufwerke[0].ordner;
  await p.evaluate(() => window.__bsFoto.zeige('einstellungen', ''));
  await p.getByText('Arbeitskopie auf dem Computer', { exact: true }).last().click();
  await p.keyboard.press('Escape');
  ok(await steht(p, 'Arbeitskopie angelegt', 60000), `${os}: Kopie angelegt`, (await text(p)).slice(0, 300));
  const dudelino = join(f.tmp, 'heim', 'Musik', 'Dudelino');
  const kopie = join(dudelino, readdirSync(dudelino)[0]);
  const titel = (o, u) => readdirSync(join(o, u)).filter((n) => /\.mp3$/i.test(n)).sort();
  const datei = (o, u) => join(o, u, titel(o, u)[0]);
  const kuerzer = (o, u, n) => { const d = datei(o, u); writeFileSync(d, readFileSync(d).subarray(0, statSync(d).size - n)); };
  const groesse = (o, u) => statSync(datei(o, u)).size;

  // Auf der Karte sind 02 und 04 neu. Beim Holen von 02 wird sie gezogen, danach am Computer 04 geändert.
  await f.ziehen();
  await steht(p, 'Arbeitskopie auf dem Computer');
  kuerzer(karte, '02', 100); kuerzer(karte, '04', 200);
  f.schreibPause = 300;
  let v = await f.einstecken({ inhalt: karte });
  karte = v.ordner;
  ok(await steht(p, 'holt Ordner 02'), `${os}: Ordner 02 wird geholt`, (await text(p)).slice(0, 300));
  await p.waitForTimeout(500);
  await f.ziehen();
  f.schreibPause = 0;
  await steht(p, 'Arbeitskopie auf dem Computer');
  kuerzer(kopie, '04', 300);
  const meins = groesse(kopie, '04');
  v = await f.einstecken({ inhalt: karte });
  karte = v.ordner;
  ok(await steht(p, '1 Unterschied zwischen SD-Karte und Arbeitskopie'), `${os}: nach dem Abbruch wird für Ordner 04 gefragt`, (await text(p)).slice(0, 300));
  ok(groesse(kopie, '04') === meins, `${os}: die Arbeit am Computer ist noch da`);
  ok(groesse(kopie, '02') === groesse(karte, '02') && titel(kopie, '02').length === titel(karte, '02').length, `${os}: Ordner 02 ist jetzt ganz geholt`);
  await p.getByRole('button', { name: 'Auswählen …' }).click();
  await p.getByRole('button', { name: 'Fassungen übernehmen' }).click();
  ok(await steht(p, '1 Änderung aus der Arbeitskopie'), `${os}: Fassung vom Computer wartet`, (await text(p)).slice(0, 300));

  // Ein Unterordner auf der Karte überlebt das Übertragen.
  mkdirSync(join(karte, '04', 'extras')); writeFileSync(join(karte, '04', 'extras', 'original.wav'), 'w');
  await p.getByRole('button', { name: 'Auf die SD-Karte' }).click();
  ok(await steht(p, 'auf dem Stand der Arbeitskopie'), `${os}: übertragen`, (await text(p)).slice(0, 300));
  ok(groesse(karte, '04') === meins && existsSync(join(karte, '04', 'extras', 'original.wav')), `${os}: Ordner 04 übertragen, der Unterordner ist noch da`);

  // Ein Ordner der Kopie ist im Explorer/Finder gelöscht: auf der Karte erst nach einem Ja.
  await f.ziehen();
  await steht(p, 'Arbeitskopie auf dem Computer');
  rmSync(join(kopie, '03'), { recursive: true });
  v = await f.einstecken({ inhalt: karte });
  karte = v.ordner;
  ok(await steht(p, 'In der Arbeitskopie fehlt 1 Ordner'), `${os}: der fehlende Ordner wird gezeigt`, (await text(p)).slice(0, 300));
  await p.getByRole('button', { name: 'Auswählen …' }).click();
  ok(await steht(p, 'Zurück auf den Computer'), `${os}: vorgewählt ist, was nichts löscht`, (await text(p)).slice(0, 300));
  const wahl = p.getByRole('dialog').locator('select');
  if (await wahl.count()) await wahl.first().selectOption({ label: 'Auch auf der SD-Karte löschen' });
  else { await p.getByRole('dialog').getByRole('combobox').first().click(); await p.getByRole('option', { name: 'Auch auf der SD-Karte löschen' }).click(); }
  await p.getByRole('button', { name: 'Löschen und übernehmen' }).click();
  await steht(p, '1 Änderung aus der Arbeitskopie');
  ok(existsSync(join(karte, '03')), `${os}: bis zum Übertragen bleibt der Ordner auf der Karte`);
  await p.getByRole('button', { name: 'Auf die SD-Karte' }).click();
  ok(await steht(p, 'auf dem Stand der Arbeitskopie') && !existsSync(join(karte, '03')), `${os}: gewählt und übertragen ist er weg`);

  // Alles aus der Kopie gelöscht: die Karte bleibt, wie sie ist, und die Kopie lässt sich neu holen.
  await f.ziehen();
  await steht(p, 'Arbeitskopie auf dem Computer');
  for (const n of readdirSync(kopie)) if (/^\d\d$/.test(n)) rmSync(join(kopie, n), { recursive: true });
  v = await f.einstecken({ inhalt: karte });
  karte = v.ordner;
  ok(await steht(p, 'Arbeitskopie auf dem Computer ist leer'), `${os}: leere Kopie wird gemeldet`, (await text(p)).slice(0, 300));
  ok(!(await p.getByRole('button', { name: 'Auf die SD-Karte' }).count()), `${os}: kein Übertragen der leeren Kopie`);
  await p.getByRole('button', { name: 'Neu von der SD-Karte holen' }).click();
  ok(await steht(p, 'Arbeitskopie angelegt', 60000) && titel(kopie, '01').length === titel(karte, '01').length, `${os}: Kopie neu geholt`, (await text(p)).slice(0, 300));
  ok(!p.fehler.length && !f.unbekannt.size, `${os}: keine Fehler in der Seite`, [...p.fehler, ...f.unbekannt]);
  await ctx.close(); await f.ende();
}
await browser.close();
rmSync(klein, { recursive: true, force: true });
process.exit(ok.schluss() ? 1 : 0);
