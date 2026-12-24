// „Jetzt aktualisieren“ in der Windows- und der Mac-App: Hinweis ab Werk, Balken, Abbrechen, eine veränderte Datei,
// Warten auf laufendes Schreiben, Einspielen; ein Programm, das sich nicht ersetzen kann, öffnet die Seite.
//   DIST=/tmp/desk-win SYSTEME=… node scripts/desk/klick-update.mjs     (Bilder nach $BILDER)
import { chromium } from 'playwright';
import { falschesTauri, fehler, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
const seite = 'https://github.com/FrEhsp/dudelino/releases/tag/v9.9.9';
for (const os of SYSTEME) for (const theme of ['light', 'dark']) {
  const n = `${os} ${theme}`;
  const f = await falschesTauri({ os });
  const { p, ctx } = await f.seite(browser, { theme });
  const gefragt = [];
  await ctx.route('https://api.github.com/**', (r) => { gefragt.push(r.request().url()); return r.fulfill({ json: { tag_name: 'v9.9.9', html_url: seite, assets: [] }, headers: { 'access-control-allow-origin': '*' } }); });
  // Die erste Frage beim Öffnen ging noch hinaus: warten, bis sie beantwortet ist.
  await p.waitForTimeout(1500);
  const neu = async (geht) => { f.update.geht = geht; await p.evaluate(() => localStorage.removeItem('tonuino-studio:update-check')); await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await p.getByText('Dudelino 9.9.9 ist da.').waitFor({ timeout: 8000 }); };
  const foto = (was) => (process.env.BILDER ? p.screenshot({ path: `${process.env.BILDER}/${os}-${theme}-${was}.png` }) : null);
  const knopf = (name) => p.getByRole('button', { name, exact: true });
  const dlg = p.getByRole('dialog');

  await neu(false);
  ok(gefragt[0] === 'https://api.github.com/repos/FrEhsp/dudelino/releases/latest', `${n}: fragt ab Werk bei GitHub`, gefragt);
  ok(await knopf('Jetzt aktualisieren').count() === 0, `${n}: nicht ersetzbar, kein Update-Knopf`);
  await knopf('Ansehen').click(); await p.waitForTimeout(300);
  ok(f.rufe('open_external').at(-1)?.args.url === seite, `${n}: „Ansehen“ öffnet die Seite`);

  await neu(true);
  await foto('hinweis');
  // Laden, abbrechen
  f.update.laden = (stand) => new Promise((_ja, nein) => { void stand(12e6, 26e6); f.update.abgebrochen = () => nein(fehler('cancelled')); });
  await knopf('Jetzt aktualisieren').click();
  ok(await dlg.getByText('12 von 26 MB geladen').waitFor({ timeout: 4000 }).then(() => true, () => false), `${n}: zeigt, wie weit es ist`);
  await foto('laden');
  await dlg.getByRole('button', { name: 'Abbrechen' }).click(); await p.waitForTimeout(500);
  ok(await dlg.count() === 0 && f.rufe('update_abbrechen').length > 0 && !f.eingespielt, `${n}: Abbrechen bricht ab`);
  // Verändert
  f.update.laden = async () => { throw fehler('update-altered'); };
  await knopf('Jetzt aktualisieren').click();
  ok(await dlg.getByText('stimmt nicht mit der veröffentlichten überein').waitFor({ timeout: 4000 }).then(() => true, () => false) && !f.eingespielt, `${n}: eine veränderte Datei wird nicht installiert`);
  await foto('veraendert');
  // Noch einmal, während geschrieben wird
  await p.evaluate(() => window.__bsFoto.zeige('schreibt', ''));
  f.update.laden = async (stand) => { await stand(26e6, 26e6); return '9.9.9'; };
  await dlg.getByRole('button', { name: 'Erneut versuchen' }).click();
  ok(await dlg.getByText('Das Update wartet noch').waitFor({ timeout: 4000 }).then(() => true, () => false), `${n}: wartet auf das Schreiben`);
  await p.waitForTimeout(1000); await foto('wartet');
  ok(!f.eingespielt && f.rufe('update_einspielen').length === 0, `${n}: solange wird nichts installiert`);
  f.update.einspielen = () => new Promise(() => undefined);
  await p.evaluate(() => window.__bsFoto.zeige('schreibt', 'fertig'));
  ok(await dlg.getByText('Dudelino schließt sich und startet neu').waitFor({ timeout: 4000 }).then(() => true, () => false) && f.eingespielt, `${n}: danach von selbst`);
  await foto('einspielen');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(await dlg.count() === 1, `${n}: beim Installieren bleibt der Dialog stehen`);
  ok(!p.fehler.length && !f.unbekannt.size, `${n}: keine Fehler in der Seite`, [...p.fehler, ...f.unbekannt]);
  await ctx.close(); await f.ende();
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
