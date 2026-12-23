// Klick-Test der Desktop-App (nachgemachtes Tauri, siehe falsches-tauri.mjs): Karte einstecken → Regal, zweite Karte,
// Laufwerk wählen, auswerfen (auch während ein Titel spielt), Abspielen über den Spieler des Computers.
//   DIST=/tmp/desk-win node scripts/desk/klick-karte.mjs        (SYSTEME=windows für nur eins)
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
const text = (p) => p.evaluate(() => document.body.innerText);
for (const os of SYSTEME) {
  const f = await falschesTauri({ os, karte: false });
  const { p, ctx } = await f.seite(browser);
  const da = (t, ms = 8000) => p.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
  ok(await da('SD-Karte der Box einstecken') && await da('SD-Karte wählen …'), `${os}: ohne Karte die Startseite`);
  await p.waitForTimeout(500);
  const v = await f.einstecken();
  ok(await p.locator('.shelf-card').first().waitFor({ timeout: 30000 }).then(() => true, () => false), `${os}: eingesteckt, das Regal steht da`);

  // Zweite Karte: Meldung mit „Öffnen“, die erste bleibt offen.
  const zwei = await f.einstecken({ inhalt: null, name: 'KINDER' });
  ok(await da('Weitere SD-Karte eingesteckt: KINDER'), `${os}: zweite Karte wird gemeldet`);
  await p.getByRole('button', { name: 'Öffnen', exact: true }).click();
  ok(await da('Leere SD-Karte'), `${os}: „Öffnen“ öffnet sie`);
  // Von dort über das Laufwerk zurück: Taste Strg+O öffnet ohne bereite Karte die Wahl; hier über das Foto.
  await p.evaluate(() => window.__bsFoto.zeige('laufwerke', ''));
  ok(await da('SD-Karte wählen') && await da('jetzt offen'), `${os}: Laufwerke zur Wahl, das offene steht dabei`);
  await p.keyboard.press('Escape');
  await f.ziehen(zwei.id);
  ok(await p.locator('.shelf-card').first().waitFor({ timeout: 30000 }).then(() => true, () => false), `${os}: gezogen, die andere öffnet sich von selbst`);

  // Anhören: der Spieler des Computers bekommt den Pfad, nicht die Bytes.
  await p.locator('.shelf-card').first().dblclick();
  await p.waitForTimeout(1500);
  const geladen = f.rufe('player_load').at(-1);
  ok(geladen?.args.path.startsWith(v.mountPath), `${os}: Titel spielt über den Spieler des Computers`, geladen);
  ok(await p.locator('audio').count() === 0 && f.rufe('player_load_data').length === 0, `${os}: nichts geht durch das Fenster`);

  // Reiter wechseln hält an; zurück, weiterspielen, dann auswerfen: die Datei wird vorher losgelassen.
  await p.evaluate(() => window.__bsFoto.zeige('werkstatt', ''));
  await p.waitForTimeout(400);
  ok(f.rufe('player_pause').length === 1, `${os}: anderer Reiter, der Ton hält an`);
  ok(await da('Karte lesen oder löschen'), `${os}: Werkstatt hat den NFC-Leser`);
  const aus = p.getByRole('button', { name: /SD-Karte auswerfen/ }).first();
  if (await aus.isVisible().catch(() => false)) await aus.click();
  else { await p.getByText('Meine Box', { exact: true }).first().click(); await p.getByRole('button', { name: 'Mehr zur Box' }).first().click(); await p.getByText('SD-Karte auswerfen').last().click(); }
  ok(await da('SD-Karte ausgeworfen'), `${os}: ausgeworfen, obwohl ein Titel offen war`, (await text(p)).slice(-300));
  ok(f.rufe('volume_eject').length === 1 && !f.laufwerke.length, `${os}: das System wirft aus`);
  await p.waitForTimeout(300);
  ok(!(await text(p)).includes('nicht mehr da'), `${os}: keine zweite Meldung, sie sei weg`);
  await p.getByText('Meine Box', { exact: true }).first().click();
  ok(await da('SD-Karte der Box einstecken'), `${os}: wieder die Startseite`);
  if (process.env.BILD) await p.screenshot({ path: `${process.env.BILD}-${os}.png` });
  ok(existsSync(join(v.ordner, '01')), `${os}: auf der Karte ist alles noch da`);
  // Dieselbe Karte wieder hinein, auch nach „Andere SD-Karte“ (gleicher Laufwerksbuchstabe).
  ok(!p.fehler.length, `${os}: keine Fehler in der Seite`, p.fehler);
  ok(!(await p.evaluate(() => window.__uebel.length)) && !p.fenster.length, `${os}: nichts, was das Fenster nicht kann`, await p.evaluate(() => window.__uebel));
  if (f.unbekannt.size) console.log('     unbekannte Befehle:', [...f.unbekannt].join(', '));
  await ctx.close();
  await f.ende();
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
