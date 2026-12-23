// Gelöschtes zurückholen: der Papierkorb liegt in einem Ordner der App, „Rückgängig“ und nach einem Neustart
// „Gelöschtes zurückholen …“ im Menü der Box; ist der Ordner nicht zu haben, sagt die Rückfrage „endgültig“.
//   DIST=/tmp/desk-win node scripts/desk/klick-papierkorb.mjs
import { chromium } from 'playwright';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
const text = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const steht = (p, was, ms = 25000) => p.waitForFunction((w) => new RegExp(w).test(document.body.innerText.replace(/\s+/g, ' ')), was, { timeout: ms }).then(() => true, () => false);
const musik = (o) => (existsSync(o) ? readdirSync(o).filter((n) => /\.mp3$/i.test(n)).sort().map((n) => `${n}:${statSync(join(o, n)).size}`).join() : 'weg');

for (const os of SYSTEME) {
  const f = await falschesTauri({ os });
  let { p, ctx } = await f.seite(browser);
  const karte = f.laufwerke[0].ordner;
  const o3 = join(karte, '03'), korb = join(f.tmp, 'heim', 'Cache', 'papierkorb');
  const vorher = musik(o3);
  const da = () => p.waitForFunction(() => document.querySelectorAll('.shelf-card').length > 5, null, { timeout: 30000 });
  const loesche = async (nr) => {
    await p.locator(`.shelf-card[data-ordner="${nr}"]`).click({ button: 'right' });
    await p.getByRole('menuitem', { name: /^Löschen/ }).click();
  };
  await da();
  await loesche(3);
  ok(await steht(p, '“ gelöscht'), `${os}: Ordner gelöscht, ohne Rückfrage`, (await text(p)).slice(0, 300));
  ok(musik(o3) === 'weg' && existsSync(korb) && readdirSync(korb).length > 0, `${os}: Kopie liegt im Ordner der App`);
  await p.getByRole('button', { name: 'Rückgängig' }).click();
  ok(await steht(p, '“ zurückgeholt') && musik(o3) === vorher, `${os}: „Rückgängig“ bringt alles zurück`, musik(o3));

  await p.waitForTimeout(600);
  await loesche(3);
  await steht(p, '“ gelöscht');
  await p.waitForTimeout(600);
  ok(musik(o3) === 'weg', `${os}: noch einmal gelöscht`);
  await p.reload();
  await da();
  await p.getByRole('button', { name: 'Mehr zur Box' }).click();
  await p.getByRole('menuitem', { name: 'Gelöschtes zurückholen …' }).click();
  ok(await steht(p, 'höchstens 30 Tage auf diesem Computer'), `${os}: Liste nach dem Neustart`, (await text(p)).slice(0, 300));
  ok(!/Browser/.test(await text(p)), `${os}: kein Wort vom Browser`);
  if (process.env.FOTOS) await p.screenshot({ path: `${process.env.FOTOS}/papierkorb-${os}.png` });
  await p.getByRole('dialog').getByRole('button', { name: 'Zurückholen' }).first().click();
  ok(await steht(p, '“ zurückgeholt') && musik(o3) === vorher, `${os}: aus der Liste zurückgeholt`, musik(o3));
  ok(!p.fehler.length && !f.unbekannt.size, `${os}: keine Fehler in der Seite`, [...p.fehler, ...f.unbekannt]);
  await ctx.close(); await f.ende();
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
