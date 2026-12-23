// Die Arbeitskopie der SD-Karte auf dem Computer: einschalten, ohne Karte weiterarbeiten, Karte wieder einstecken,
// Änderungen in beide Richtungen, auf beiden Seiten geändert, abbrechen und fortsetzen.
//   DIST=/tmp/desk-win node scripts/desk/klick-kopie.mjs
import { chromium } from 'playwright';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureCard } from '../bench/card.mjs';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
const text = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const steht = (p, was, ms = 25000) => p.waitForFunction((w) => new RegExp(w).test(document.body.innerText.replace(/\s+/g, ' ')), was, { timeout: ms }).then(() => true, () => false);
const alle = (o, vorn = '') => readdirSync(o, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? alle(join(o, e.name), `${vorn}${e.name}/`) : [`${vorn}${e.name}:${statSync(join(o, e.name)).size}`])).sort();
const musik = (o) => alle(o).filter((x) => /^(\d\d|mp3|advert)\//i.test(x)).join('\n');
const katalog = (o) => JSON.parse(readFileSync(join(o, 'tonuino-studio.json'), 'utf8'));

// Eine kleine Karte reicht: Ordner 01 bis 08 und ein paar Ansagen.
const klein = mkdtempSync(join(tmpdir(), 'kleine-karte-'));
cpSync((await ensureCard()).card, klein, { recursive: true, preserveTimestamps: true });
for (const n of readdirSync(klein)) if (/^\d\d$/.test(n) && Number(n) > 8) rmSync(join(klein, n), { recursive: true });
for (const n of ['mp3', 'advert']) if (existsSync(join(klein, n))) for (const x of readdirSync(join(klein, n)).slice(10)) rmSync(join(klein, n, x));

for (const os of SYSTEME) {
  const f = await falschesTauri({ os, karte: false });
  await f.einstecken({ inhalt: klein });
  const { p, ctx } = await f.seite(browser);
  let karte = f.laufwerke[0].ordner;
  const an = async () => {
    await p.evaluate(() => window.__bsFoto.zeige('einstellungen', ''));
    await p.getByText('Arbeitskopie auf dem Computer', { exact: true }).last().click();
    await p.keyboard.press('Escape');
  };
  // Mitten im Anlegen abbrechen, dann fortsetzen.
  f.schreibPause = 60;
  await an();
  ok(await steht(p, 'Arbeitskopie wird angelegt'), `${os}: nach dem Einschalten wird die Kopie angelegt`, (await text(p)).slice(0, 300));
  await p.getByText('Meine Box', { exact: true }).first().click();
  await p.locator('.banner-adw').getByRole('button', { name: 'Abbrechen' }).click();
  ok(await steht(p, 'Arbeitskopie unvollständig'), `${os}: Abbrechen hält an`);
  f.schreibPause = 0;
  const vorher = f.rufe('fs_copy').length;
  await p.getByRole('button', { name: 'Fortsetzen' }).click();
  ok(await steht(p, 'Arbeitskopie angelegt', 60000), `${os}: Fortsetzen macht fertig`, (await text(p)).slice(0, 300));
  const dudelino = join(f.tmp, 'heim', 'Musik', 'Dudelino');
  const kopie = join(dudelino, readdirSync(dudelino)[0]);
  ok(readdirSync(dudelino).length === 1 && musik(kopie) === musik(karte) && existsSync(join(kopie, 'tonuino-studio-cover.zip')) === existsSync(join(karte, 'tonuino-studio-cover.zip')), `${os}: die Kopie ist wie die SD-Karte (${f.rufe('fs_copy').length - vorher} Dateien nachgeholt)`);
  await p.waitForTimeout(2500);
  ok(await p.locator('.banner-adw').filter({ hasText: 'Arbeitskopie' }).count() === 0, `${os}: danach keine Zeile mehr`);

  // Karte weg: die Kopie ist offen, ein Name wird darin geändert.
  await f.ziehen();
  ok(await steht(p, 'Arbeitskopie auf dem Computer'), `${os}: ohne SD-Karte ist die Kopie offen`, (await text(p)).slice(0, 300));
  await p.waitForFunction(() => document.querySelectorAll('.shelf-card').length > 5, null, { timeout: 20000 });
  ok(!(await p.getByRole('button', { name: 'SD-Karte auswerfen' }).count()), `${os}: kein Auswerfen für die Kopie`);
  await p.evaluate(() => window.__bsFoto.zeige('fach', '3'));
  await p.waitForTimeout(600);
  await p.locator('.split-sidebar input:not([type=checkbox], [type=radio], [type=search])').first().fill('Ohne Karte getippt');
  await p.keyboard.press('Enter');
  ok(await steht(p, '1 Änderung noch nicht auf der SD-Karte'), `${os}: die Änderung steht da`, (await text(p)).slice(0, 400));
  ok(JSON.stringify(katalog(kopie)).includes('Ohne Karte getippt') && !JSON.stringify(katalog(karte)).includes('Ohne Karte getippt'), `${os}: der Name liegt nur in der Kopie`);
  await p.keyboard.press('Escape');
  const datei = (o, u) => join(o, u, readdirSync(join(o, u)).filter((n) => /\.mp3$/i.test(n)).sort()[0]);
  const kuerzer = (o, u, n) => { const d = datei(o, u); writeFileSync(d, readFileSync(d).subarray(0, statSync(d).size - n)); };
  // Auf dem Computer Ordner 02, auf der Karte Ordner 04, auf beiden Ordner 05.
  kuerzer(kopie, '02', 100); kuerzer(karte, '04', 200); kuerzer(kopie, '05', 300); kuerzer(karte, '05', 400);
  const k05 = statSync(datei(karte, '05')).size;

  const v = await f.einstecken({ inhalt: karte });
  karte = v.ordner;
  ok(await steht(p, '1 Unterschied zwischen SD-Karte und Arbeitskopie'), `${os}: die SD-Karte geht auf, ein Ordner wird gefragt`, (await text(p)).slice(0, 400));
  ok(statSync(datei(kopie, '04')).size === statSync(datei(karte, '04')).size, `${os}: Ordner 04 kam von der Karte in die Kopie`);
  ok(statSync(datei(kopie, '02')).size !== statSync(datei(karte, '02')).size, `${os}: Ordner 02 wartet auf einen Klick`);
  await p.getByRole('button', { name: 'Auswählen …' }).click();
  ok(await steht(p, 'Welche Fassung bleibt\\?'), `${os}: Frage nach der Fassung`);
  const wahl = p.getByRole('dialog').locator('select');
  if (await wahl.count()) await wahl.first().selectOption({ label: 'Von der SD-Karte' });
  else { await p.getByRole('dialog').getByRole('combobox').first().click(); await p.getByRole('option', { name: 'Von der SD-Karte' }).click(); }
  await p.getByRole('button', { name: 'Fassungen übernehmen' }).click();
  ok(await steht(p, '2 Änderungen aus der Arbeitskopie'), `${os}: Ordner 02 und der Name warten`, (await text(p)).slice(0, 400));
  ok(statSync(datei(kopie, '05')).size === k05, `${os}: Ordner 05 in der Kopie ist jetzt der von der Karte`);
  await p.getByRole('button', { name: 'Auf die SD-Karte' }).click();
  ok(await steht(p, 'auf dem Stand der Arbeitskopie'), `${os}: übertragen`, (await text(p)).slice(0, 400));
  ok(musik(kopie) === musik(karte), `${os}: Karte und Kopie sind gleich`);
  ok(JSON.stringify(katalog(karte)).includes('Ohne Karte getippt'), `${os}: der Name ist auf der Karte`);
  await p.waitForTimeout(3000);
  ok(await p.locator('.banner-adw').filter({ hasText: 'Arbeitskopie' }).count() === 0, `${os}: danach wartet nichts mehr`, (await text(p)).slice(0, 300));

  // Mitten in „Auf die SD-Karte“ gezogen: beim nächsten Einstecken in dieselbe Richtung, nie die halbe Karte zurück.
  await f.ziehen();
  await steht(p, 'Arbeitskopie auf dem Computer');
  kuerzer(kopie, '01', 500);
  const soll = musik(kopie);
  let w = await f.einstecken({ inhalt: karte });
  ok(await steht(p, '1 Änderung aus der Arbeitskopie'), `${os}: Ordner 01 wartet`);
  f.schreibPause = 300;
  await p.getByRole('button', { name: 'Auf die SD-Karte' }).click();
  await steht(p, 'Ordner 01 kommt auf die SD-Karte');
  await p.waitForTimeout(700);
  await f.ziehen();
  f.schreibPause = 0;
  karte = w.ordner;
  await steht(p, 'Arbeitskopie auf dem Computer');
  ok(musik(kopie) === soll && musik(karte) !== soll, `${os}: gezogen, die Kopie ist ganz geblieben`);
  w = await f.einstecken({ inhalt: karte });
  ok(await steht(p, 'aus der Arbeitskopie'), `${os}: der Rest wartet`, (await text(p)).slice(0, 300));
  await p.getByRole('button', { name: 'Auf die SD-Karte' }).click();
  await steht(p, 'auf dem Stand der Arbeitskopie');
  ok(musik(w.ordner) === soll && musik(kopie) === soll, `${os}: jetzt ist alles auf der Karte`);

  await an();
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('dudelo-arbeitskopie')).an === false), `${os}: ausgeschaltet, die Kopie bleibt liegen`);
  ok(existsSync(join(kopie, 'tonuino-studio.json')), `${os}: Ordner noch da`);
  ok(!p.fehler.length && !f.unbekannt.size, `${os}: keine Fehler in der Seite`, [...p.fehler, ...f.unbekannt]);
  await ctx.close(); await f.ende();
}
await browser.close();
rmSync(klein, { recursive: true, force: true });
process.exit(ok.schluss() ? 1 : 0);
