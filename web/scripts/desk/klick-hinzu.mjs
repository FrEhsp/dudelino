// Titel auf die Karte: über den Dateidialog, ins Fenster gezogen, in einen offenen Ordner gezogen; dazu Karte gezogen
// und Fenster geschlossen mitten in der Übertragung, und „Entdecken“ über den Ordner „Downloads“.
//   DIST=/tmp/desk-win node scripts/desk/klick-hinzu.mjs      (SYSTEME=macos, NUR=2,4)
import { chromium } from 'playwright';
import { cpSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const nur = process.env.NUR?.split(',');
const teil = (n) => !nur || nur.includes(String(n));
const browser = await chromium.launch();
const text = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const modal = (p) => p.locator('.modal').last();
const ordner = (v) => readdirSync(v.ordner).filter((n) => /^\d\d$/.test(n)).sort();
const titel = (v, n) => (existsSync(join(v.ordner, n)) ? readdirSync(join(v.ordner, n)).filter((x) => /^\d{3}\.mp3$/i.test(x)).length : 0);
const los = (p) => modal(p).getByRole('button', { name: /Auf die SD-Karte übertragen/ });
const fertig = (p, ms = 90000) => p.waitForFunction(() => /auf der SD-Karte/.test([...document.querySelectorAll('.modal')].at(-1)?.innerText ?? '') && /Karten? einrichten|Zum Ordner|Fertig|Schließen/.test([...document.querySelectorAll('.modal')].at(-1)?.querySelector('.modal-footer')?.innerText ?? ''), null, { timeout: ms }).then(() => true, () => false);
const neuerOrdner = (v, vorher) => ordner(v).find((n) => !vorher.includes(n));

for (const os of SYSTEME) {
  const start = async () => { const f = await falschesTauri({ os }); return { f, v: f.laufwerke[0], ...(await f.seite(browser)) }; };
  const ende = async ({ f, p, ctx }, wo) => {
    ok(!p.fehler.length, `${os} ${wo}: keine Fehler in der Seite`, p.fehler);
    const uebel = await p.evaluate(() => window.__uebel);
    ok(!uebel.length && !p.fenster.length && !f.unbekannt.size, `${os} ${wo}: nichts, was das Fenster nicht kann`, [...uebel, ...f.unbekannt]);
    await ctx.close(); await f.ende();
  };

  if (teil(1)) { // Dateidialog
    const s = await start(), { f, p, v } = s;
    const vorher = ordner(v);
    f.antwort.dateien = f.lieder();
    await p.keyboard.press(os === 'macos' ? 'Meta+o' : 'Control+o');
    await modal(p).waitFor();
    // In der Mac-Fassung öffnet ⌘O gleich den Dateidialog, sonst kommt erst „Titel hinzufügen“.
    const waehlen = modal(p).getByRole('button', { name: /Dateien auswählen/ }).first();
    if (await waehlen.count()) await waehlen.click();
    ok(await los(p).waitFor({ timeout: 60000 }).then(() => true, () => false), `${os} Dialog: Dateien aus dem Dateidialog sind da`, (await text(p)).slice(-300));
    await los(p).click();
    ok(await fertig(p), `${os} Dialog: übertragen`, (await text(p)).slice(-300));
    const n = neuerOrdner(v, vorher);
    ok(n && titel(v, n) === f.lieder().length, `${os} Dialog: ${f.lieder().length} Titel liegen im neuen Ordner auf der Karte`, { n, t: n && titel(v, n) });
    ok(!readdirSync(join(v.ordner, n ?? '01')).some((x) => /\.part$|^\._/.test(x)), `${os} Dialog: keine Reste daneben`);
    await ende(s, 'Dialog');
  }

  if (teil(2)) { // Ordner ins Fenster gezogen, danach noch eine Datei in den offenen Dialog
    const s = await start(), { f, p, v } = s;
    const vorher = ordner(v);
    await f.reinziehen([f.musik], { nurDrueber: true });
    ok((await text(p)).includes('Loslassen zum Hinzufügen'), `${os} Ziehen: das Fenster zeigt, dass es geht`);
    await f.rausziehen(); await p.waitForTimeout(150);
    ok(!(await text(p)).includes('Loslassen zum Hinzufügen'), `${os} Ziehen: wieder hinaus, Hinweis weg`);
    await f.reinziehen([f.musik]);
    ok(await los(p).waitFor({ timeout: 60000 }).then(() => true, () => false), `${os} Ziehen: ganzer Ordner im Dialog`, (await text(p)).slice(-300));
    ok(/Neues Hörspiel/.test(await modal(p).evaluate((e) => e.innerText + [...e.querySelectorAll('input')].map((x) => x.value).join(' '))), `${os} Ziehen: Name aus dem Ordner`);
    await los(p).click();
    ok(await fertig(p), `${os} Ziehen: übertragen`, (await text(p)).slice(-300));
    const n = neuerOrdner(v, vorher);
    ok(n && titel(v, n) === f.lieder().length, `${os} Ziehen: Titel liegen auf der Karte`, { n });
    await ende(s, 'Ziehen');
  }

  if (teil(3)) { // In einen offenen Ordner
    const s = await start(), { f, p, v } = s;
    const vorher = titel(v, '03');
    await p.evaluate(() => window.__bsFoto.zeige('fach', '3'));
    await p.waitForTimeout(600);
    // Losgelassen über dem offenen Ordner (nicht über dem Regal daneben: das gäbe einen neuen).
    const b = await p.locator('.split-sidebar').first().boundingBox();
    ok(!!b, `${os} Ordner: der offene Ordner hat seinen Platz (.split-sidebar)`);
    await f.reinziehen([f.lieder()[0]], b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : {});
    ok(await los(p).waitFor({ timeout: 60000 }).then(() => true, () => false), `${os} Ordner: Datei im Dialog für diesen Ordner`, (await text(p)).slice(-300));
    await los(p).click();
    ok(await fertig(p), `${os} Ordner: übertragen`, (await text(p)).slice(-300));
    ok(titel(v, '03') === vorher + 1, `${os} Ordner: ein Titel mehr in Ordner 3`, { vorher, jetzt: titel(v, '03') });
    await ende(s, 'Ordner');
  }

  if (teil(4)) { // Karte gezogen, während geschrieben wird
    const s = await start(), { f, p, v } = s;
    await f.reinziehen([f.musik]);
    await los(p).waitFor({ timeout: 60000 });
    f.schreibPause = 400;
    await los(p).click();
    await p.waitForTimeout(900);
    await f.ziehen(v.id);
    f.schreibPause = 0;
    const da = await p.waitForFunction(() => /nicht mehr da|Karte fehlt|abgebrochen|gezogen/i.test(document.body.innerText), null, { timeout: 30000 }).then(() => true, () => false);
    await p.waitForTimeout(800);
    const t = await text(p);
    ok(da, `${os} gezogen: sagt, dass die SD-Karte weg ist`, t.slice(-400));
    ok(!/not-found|gone|undefined|\[object|os error/i.test(t), `${os} gezogen: keine Meldung für Programmierer`, t.slice(-400));
    console.log('     ', t.slice(-260));
    // Das Fenster darf danach ohne Frage zu.
    await f.fensterZu(); await p.waitForTimeout(500);
    ok(f.zu || await p.locator('.modal').count() > 0, `${os} gezogen: das Fenster lässt sich schließen`);
    await ende(s, 'gezogen');
  }

  if (teil(5)) { // Fenster schließen, während geschrieben wird
    const s = await start(), { f, p, v } = s;
    const vorher = ordner(v);
    // Mit offenem Ordner: der hört auch auf das Schließen (Getipptes speichern) und darf das Fenster hier nicht zumachen.
    await p.evaluate(() => window.__bsFoto.zeige('fach', '3'));
    await p.waitForTimeout(700);
    await f.reinziehen([f.musik]);
    await los(p).waitFor({ timeout: 60000 });
    f.schreibPause = 500;
    await los(p).click();
    await p.waitForTimeout(700);
    await f.fensterZu();
    const frage = p.locator('.modal, [role=alertdialog]').last();
    await p.waitForTimeout(500);
    ok(!f.zu, `${os} Schließen: das Fenster bleibt erst mal`);
    const t = await frage.innerText().catch(() => '');
    ok(/schließen/i.test(t) && /übertragen|geschrieben|kopiert/i.test(t), `${os} Schließen: es fragt`, t);
    console.log('     ', t.replace(/\s+/g, ' '));
    await frage.getByRole('button', { name: /Offen lassen|Nicht schließen|Weiter/ }).first().click();
    await p.waitForTimeout(300);
    ok(!f.zu, `${os} Schließen: offen gelassen`);
    f.schreibPause = 0;
    ok(await fertig(p), `${os} Schließen: die Übertragung lief weiter`, (await text(p)).slice(-300));
    const n = neuerOrdner(v, vorher);
    ok(n && titel(v, n) === f.lieder().length, `${os} Schließen: alles auf der Karte`);
    await f.fensterZu(); await p.waitForTimeout(500);
    ok(f.zu, `${os} Schließen: danach geht es ohne Frage`);
    await ende(s, 'Schließen');
  }

  if (teil(6)) { // Entdecken: Datei von der Webseite landet im Ordner „Downloads“ und kommt von selbst
    const s = await start(), { f, p, v } = s;
    const vorher = ordner(v);
    await p.evaluate(() => window.__bsFoto.zeige('entdecken', ''));
    await p.waitForTimeout(1500);
    await p.evaluate(() => window.__bsFoto.zeige('entdecken', 'quelle=ohrka'));
    await p.waitForTimeout(2000);
    const auf = p.getByRole('button', { name: /Auf der Webseite öffnen|Datei öffnen/ }).first();
    ok(await auf.count() === 1, `${os} Entdecken: Folge mit „Auf der Webseite öffnen“`);
    await auf.click();
    await p.waitForTimeout(400);
    ok(f.rufe('open_external').length === 1, `${os} Entdecken: Webseite im Browser des Computers`, f.rufe('open_external'));
    ok((await text(p)).includes('Wartet auf die Datei'), `${os} Entdecken: wartet auf die Datei`);
    cpSync(f.echt(f.lieder()[0]), join(f.echt(f.heim), 'Downloads', 'Alice_im_Wunderland_komplett.mp3'));
    const bereit = await p.getByText('Liegt bereit unter').first().waitFor({ timeout: 20000 }).then(() => true, () => false);
    ok(bereit, `${os} Entdecken: die gespeicherte Datei kommt von selbst`, (await text(p)).slice(-300));
    await p.locator('.toast-stack').getByRole('button', { name: /Jetzt kopieren|Ansehen/ }).click().catch(() => undefined);
    ok(await los(p).waitFor({ timeout: 60000 }).then(() => true, () => false), `${os} Entdecken: im Dialog „Titel hinzufügen“`);
    await los(p).click();
    ok(await fertig(p), `${os} Entdecken: übertragen`, (await text(p)).slice(-300));
    ok(!!neuerOrdner(v, vorher), `${os} Entdecken: liegt auf der Karte`);
    await ende(s, 'Entdecken');
  }
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
