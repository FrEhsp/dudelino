// Windows: Leiste (☰, ein Tab-Halt, Pfeile), Alt+Links und die Zurück-Taste der Maus, Start ohne SD-Karte im kleinen Fenster.
//   DIST=/tmp/desk-win node scripts/desk/klick-leiste.mjs
import { chromium } from 'playwright';
import { falschesTauri, pruefer } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
const zurueckTaste = (p) => p.evaluate(() => { for (const t of ['mousedown', 'mouseup']) document.body.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: 3 })); });
const fokus = (p) => p.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
{ // Start ohne SD-Karte
  const f = await falschesTauri({ os: 'windows', karte: false });
  const { p, ctx } = await f.seite(browser, { groesse: [760, 560] });
  const lage = () => p.evaluate(() => {
    const s = document.querySelector('.scroller:has(.startseite)');
    return { rollt: s.scrollHeight - s.clientHeight, lila: [...document.querySelectorAll('.startseite .btn-primary')].map((b) => b.textContent), bild: !!document.querySelector('.startkarte')?.offsetParent, text: s.innerText };
  });
  await p.waitForTimeout(500);
  let l = await lage();
  ok(l.rollt <= 0 && !l.bild, 'Start 760x560: alles ohne Rollen, ohne Bild', l);
  ok(l.lila.join() === 'SD-Karte wählen …', 'Start: ein Hauptknopf', l.lila);
  ok(!/bringt Hörspiele/.test(l.text), 'Start: kein Werbesatz');
  await f.einstecken({ inhalt: null, name: 'Daten', removable: false, canEject: false, fsType: 'NTFS', totalBytes: 1e12 });
  await f.einstecken({ inhalt: null, name: 'Sicherung', fsType: 'NTFS', totalBytes: 2e12 });
  await p.waitForTimeout(1500);
  l = await lage();
  ok(/Welches Laufwerk/.test(l.text) && /Daten/.test(l.text) && /Sicherung/.test(l.text), 'Start: Laufwerke stehen zuerst', l.text.slice(0, 200));
  ok(l.rollt <= 0 && l.lila.length === 1, 'Start mit Laufwerken 760x560: ohne Rollen, ein Hauptknopf', { rollt: l.rollt, lila: l.lila });
  if (process.env.BILD) for (const [w, h] of [[760, 560], [1100, 700], [2000, 1250]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.BILD}-start-${w}.png` }); }
  await ctx.close(); await f.ende();
}
{
  const f = await falschesTauri({ os: 'windows' });
  const { p, ctx } = await f.seite(browser, { groesse: [1280, 820] });
  const breite = () => p.evaluate(() => Math.round(document.querySelector('.leiste').getBoundingClientRect().width));
  const seite = () => p.evaluate(() => [...document.querySelectorAll('.nav-page:not([hidden]) .window-title')].at(-1)?.textContent);
  const punkt = (n) => p.locator('.leiste').getByRole('button', { name: n, exact: true });
  ok((await p.locator('.leiste button').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')))).join() === 'Navigation schließen,Meine Box,Sticker drucken,Werkstatt,Entdecken,Hilfe,Einstellungen', 'Leiste: nur Seiten');

  // ein Tab-Halt, Pfeile innerhalb
  await p.locator('.regal-kopf button').first().focus();
  await p.keyboard.press('Shift+Tab');
  ok(await fokus(p) === 'Meine Box', 'Tab landet auf dem gewählten Punkt', await fokus(p));
  const reihe = [];
  for (let i = 0; i < 5; i++) { await p.keyboard.press('ArrowDown'); reihe.push(await fokus(p)); }
  ok(reihe.join() === 'Sticker drucken,Werkstatt,Entdecken,Hilfe,Einstellungen', 'Pfeile gehen durch die ganze Leiste', reihe);
  await p.keyboard.press('Tab');
  ok(await p.evaluate(() => !document.activeElement.closest('.leiste')), 'Tab verlässt die Leiste', await fokus(p));

  // Ordner daneben oder darüber
  const darueber = () => p.evaluate(() => document.querySelector('.regal-split').classList.contains('collapsed'));
  const spalten = () => p.evaluate(() => new Set([...document.querySelectorAll('.shelf > div')].map((e) => Math.round(e.getBoundingClientRect().x))).size);
  await p.evaluate(() => window.__bsFoto.zeige('fach', '3')); await p.waitForTimeout(700);
  ok(!(await darueber()) && await spalten() >= 2, '1280: Ordner daneben, zwei Kacheln je Reihe', await spalten());
  await p.setViewportSize({ width: 1230, height: 760 }); await p.waitForTimeout(300);
  ok(!(await darueber()) && await spalten() >= 2, '1230: Ordner daneben, zwei Kacheln je Reihe', await spalten());
  await p.setViewportSize({ width: 1200, height: 760 }); await p.waitForTimeout(300);
  ok(await breite() === 248 && !(await darueber()) && await spalten() >= 2, '1200: Leiste mit Namen, Ordner daneben', [await breite(), await spalten()]);
  await p.setViewportSize({ width: 1060, height: 700 }); await p.waitForTimeout(300);
  ok(await breite() === 56 && !(await darueber()) && await spalten() >= 2, '1060: nur Symbole, Ordner daneben', [await breite(), await spalten()]);
  await p.setViewportSize({ width: 960, height: 640 }); await p.waitForTimeout(300);
  ok(await darueber() && await p.locator('.split-dim').count() === 0, '960: Ordner darüber, nichts abgedunkelt');
  const offen = () => p.evaluate(() => document.querySelector('.split-sidebar .caption')?.textContent);
  await p.locator('.shelf-card').first().click({ position: { x: 60, y: 60 } }); await p.waitForTimeout(500);
  ok(await offen() === 'Ordner 01' && await darueber(), '960: ein Klick wechselt zum anderen Ordner', await offen());
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  const reihen = [];
  for (const w of [1000, 1060, 1199, 1200, 1260]) { await p.setViewportSize({ width: w, height: 700 }); await p.waitForTimeout(250); reihen.push(await spalten()); }
  ok(reihen.every((n, i) => !i || n >= reihen[i - 1]), 'Breiteres Fenster, nie weniger Kacheln je Reihe', reihen);
  await p.evaluate(() => window.__bsFoto.zeige('fach', '3')); await p.waitForTimeout(500);
  await p.setViewportSize({ width: 1200, height: 760 }); await p.waitForTimeout(300);
  await punkt('Navigation schließen').click(); await p.waitForTimeout(400);
  ok(await breite() === 56 && !(await darueber()) && await spalten() >= 2, '1200, Leiste zugeklappt: Ordner wieder daneben', [await breite(), await spalten()]);
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  ok(await breite() === 56, 'Zugeklappt bleibt nach dem Neustart');
  await punkt('Navigation öffnen').click(); await p.waitForTimeout(300);
  ok(await breite() === 248, '☰ klappt wieder auf');

  // schmal: aufgeklappt über dem Inhalt
  await p.setViewportSize({ width: 800, height: 600 }); await p.waitForTimeout(300);
  const inhaltX = () => p.evaluate(() => document.querySelector('.desk-inhalt').getBoundingClientRect().x);
  ok(await breite() === 56, '800: nur Symbole');
  await punkt('Navigation öffnen').click(); await p.waitForTimeout(300);
  ok(await breite() === 248 && await inhaltX() === 56, '800: ☰ legt die Leiste über den Inhalt', [await breite(), await inhaltX()]);
  if (process.env.BILD) await p.screenshot({ path: `${process.env.BILD}-leiste-800.png` });
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(await breite() === 56, 'Escape klappt sie zu');
  await punkt('Navigation öffnen').click(); await p.waitForTimeout(200); await p.mouse.click(600, 400); await p.waitForTimeout(200);
  ok(await breite() === 56 && await p.locator('.regal-split .split-sidebar').count() === 1, 'Klick daneben klappt nur die Leiste zu, der Ordner bleibt offen');
  await punkt('Navigation öffnen').click(); await p.waitForTimeout(200); await punkt('Einstellungen').click(); await p.waitForTimeout(400);
  ok(await breite() === 56 && await seite() === 'Einstellungen', 'Punkt gewählt: Seite offen, Leiste zu');
  await p.setViewportSize({ width: 1280, height: 820 }); await p.waitForTimeout(300);

  // zurück
  await p.keyboard.press('Alt+ArrowLeft'); await p.waitForTimeout(400);
  ok(await seite() === undefined, 'Alt+Links schließt die Seite', await seite());
  await p.evaluate(() => window.__bsFoto.zeige('hilfe', '')); await p.waitForTimeout(400);
  await p.locator('.nav-page .list-group-item').first().click(); await p.waitForTimeout(500);
  await zurueckTaste(p); await p.waitForTimeout(400);
  ok(await seite() === 'Hilfe', 'Zurück-Taste der Maus: eine Seite zurück', await seite());
  await p.evaluate(() => window.__bsFoto.zeige('kuerzel', '')); await p.waitForTimeout(400);
  await p.keyboard.press('Alt+ArrowLeft'); await zurueckTaste(p); await p.waitForTimeout(400);
  ok(await p.locator('.modal-content').count() === 1 && await seite() === 'Hilfe', 'In einem Dialog tut Zurück nichts');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); await zurueckTaste(p); await p.waitForTimeout(400);
  ok(await seite() === undefined, 'danach geht es wieder');

  // Ungespeicherte Reihenfolge: dieselbe Rückfrage wie bei Escape
  await p.evaluate(() => window.__bsFoto.zeige('fach', '3')); await p.waitForTimeout(700);
  await p.locator('.titel-zeile').first().click({ button: 'right' }); await p.waitForTimeout(300);
  ok(/Löschen\s*Entf/.test(await p.locator('.kontext-menue').innerText()), 'Kontextmenü zeigt die Taste', await p.locator('.kontext-menue').innerText());
  await p.locator('.kontext-menue').getByText('Nach unten').click(); await p.waitForTimeout(400);
  await p.keyboard.press('Alt+ArrowLeft'); await p.waitForTimeout(400);
  ok(await p.locator('.modal-content').count() === 1, 'Alt+Links fragt bei ungespeicherter Reihenfolge');
  ok(!p.fehler.length, 'keine Fehler in der Seite', p.fehler);
  await ctx.close(); await f.ende();
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
