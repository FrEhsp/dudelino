// Klick-Test zur Abschlussbewertung vom 22.12.2026 (Funde A bis E, im Web dieselben): Strg+Z am Blatt für Anzahl,
// „Blatt füllen“, abgezogene Felder, neues Blatt und Reihenfolge; Meldung nach dem PDF, die Liste bleibt stehen; Cover neben
// Name und Interpret; Löschen im Ordner mit einem Knopf; „Cover-Vorschläge“; „(Remastered 2011)“ beim Hinzufügen weg.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-bewertung-ende.mjs   (BILD=ordner schreibt Bilder; ffmpeg macht die Dateien)
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const imp = mkdtempSync(join(tmpdir(), 'klick-ende-'));
['Jingle Bells (Remastered 2011)', 'Winterkinder', 'Stille Nacht', 'Schneeflöckchen (Live)', 'O Tannenbaum', 'Kling Glöckchen', 'Alle Jahre wieder', 'Leise rieselt der Schnee'].forEach((title, i) =>
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=f=${300 + i * 70}:d=${31 + i}:r=22050`, '-ac', '1', '-b:a', '32k', '-metadata', `title=${title}`, '-metadata', 'album=Weihnachten', '-y', join(imp, `${String(i + 1).padStart(2, '0')}.mp3`)]));
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp });
const browser = await chromium.launch();
const BILD = process.env.BILD;
if (BILD) mkdirSync(BILD, { recursive: true });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
await ctx.addInitScript(PROBE);
// „Speichern unter“ des Browsers lässt sich hier nicht bedienen: als Download.
await ctx.addInitScript(() => { delete window.showSaveFilePicker; delete Window.prototype.showSaveFilePicker; });
await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
const p = await ctx.newPage();
// Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto?.bereit?.(), null, { timeout: 60000 });
const warte = (ms = 500) => p.waitForTimeout(ms);
const foto = (n) => (BILD ? p.screenshot({ path: join(BILD, `${n}.png`) }) : null);
const modal = () => p.locator('.modal.d-block').last();
const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
const meldungen = async () => ((await p.locator('.toast-stack').count()) ? text(p.locator('.toast-stack')) : '');
const reiter = (n) => p.locator('nav.view-switcher').getByText(n).click();
await warte(900);

// ---- A: Strg+Z am Blatt
await reiter('Sticker drucken'); await warte(1200);
await p.locator('.sticker-zaehler').getByRole('button', { name: 'Keine' }).click(); await warte();
for (const i of [0, 1, 2]) await p.locator('.auswahl-zeile').nth(i).locator('input').click();
await warte(900);
const feld = (i) => p.locator(`.sheet-hit[data-slot="${i}"]`);
/** Je Feld: S Sticker, X abgezogen, - frei; dahinter, was auf den Stickern steht. */
const blatt = () => p.locator('.sheet-hit').evaluateAll((l) => l.map((e) => (e.classList.contains('used') ? 'X' : e.classList.contains('empty') ? '-' : `S${(e.getAttribute('aria-label') ?? '').slice(0, 12)}`)).join('|'));
const kurz = async () => (await blatt()).split('|').map((x) => x[0]).join('');
const zurueck = async () => { await p.keyboard.press('Control+z'); await warte(700); };
const menue = async (i, name) => { await feld(i).click({ button: 'right' }); await warte(300); await p.getByRole('menuitem', { name }).click(); await warte(700); };
const start = await blatt();
ok((await kurz()).startsWith('SSS-'), `Drei Sticker (${await kurz()})`);
await feld(0).click({ button: 'right' }); await warte(300);
const zahl = p.locator('.kontext-menue .menue-zahl');
await zahl.getByRole('menuitem', { name: 'Mehr' }).click(); await zahl.getByRole('menuitem', { name: 'Mehr' }).click(); await warte();
ok((await kurz()).startsWith('SSSSS-') && /3/.test(await text(zahl)), `Anzahl 3 (${await kurz()})`);
await foto('anzahl-menue');
await zurueck();
ok(await blatt() === start && /1/.test(await text(zahl)), 'Strg+Z im offenen Menü nimmt beide Klicks zurück, die Zahl folgt');
await zahl.getByRole('menuitem', { name: 'Mehr' }).click(); await warte(); await p.keyboard.press('Escape'); await warte(300);
ok((await kurz()).startsWith('SSSS-'), 'Danach noch einmal +');
await zurueck();
ok(await blatt() === start, 'Strg+Z nach dem Schließen des Menüs');
await menue(0, 'Blatt füllen');
ok(!(await kurz()).includes('-'), `Blatt füllen (${await kurz()})`);
await zurueck();
ok(await blatt() === start, 'Strg+Z: „Blatt füllen“');
await menue(1, 'Bis hier abgezogen');
ok((await kurz()).startsWith('XXSSS'), `Bis hier abgezogen (${await kurz()})`);
await menue(3, 'Nur dieses abgezogen');
ok((await kurz()).startsWith('XXSXSS'), `Nur dieses (${await kurz()})`);
await zurueck();
ok((await kurz()).startsWith('XXSSS'), `Strg+Z: das eine Feld (${await kurz()})`);
await zurueck();
ok(await blatt() === start, 'Strg+Z: „Bis hier abgezogen“');
await p.locator('.angefangen > button').click(); await warte(300);
const plus = p.locator('.angefangen').getByRole('button', { name: 'Mehr' });
await plus.click(); await plus.click(); await plus.click(); await warte();
ok((await kurz()).startsWith('XXXSSS'), `Erstes freies Etikett 4 (${await kurz()})`);
await p.locator('.angefangen input').focus(); await zurueck();
ok(await blatt() === start && (await p.locator('.angefangen input').inputValue()) === '1', 'Strg+Z im offenen Fenster, auch mit dem Fokus im Zahlenfeld');
await plus.click(); await p.keyboard.press('Escape'); await warte(300);
await p.locator('.angefangen > button').click(); await p.getByRole('button', { name: 'Neues Blatt' }).click(); await warte();
ok(await blatt() === start, 'Neues Blatt');
await zurueck();
ok((await kurz()).startsWith('XSSS'), 'Strg+Z: „Neues Blatt“');
await zurueck();
ok(await blatt() === start, 'und davor das erste freie Feld');
// Verschoben, dann die Reihenfolge zurückgesetzt.
await feld(0).dragTo(feld(4)); await warte(900);
const verschoben = await blatt();
ok(verschoben !== start, `Verschoben (${await kurz()})`);
await p.getByRole('button', { name: 'Reihenfolge zurücksetzen' }).click(); await warte();
await zurueck();
ok(await blatt() === verschoben, 'Strg+Z: „Reihenfolge zurücksetzen“');
await zurueck();
ok(await blatt() === start, 'Strg+Z: das Verschieben');
// Anzahl im Dialog „Sticker anpassen“.
await p.locator('.auswahl-zeile').first().getByRole('button', { name: /anpassen/ }).click(); await warte(900);
const anzahl = modal().getByLabel('Anzahl', { exact: true });
await anzahl.scrollIntoViewIfNeeded(); await anzahl.fill('4'); await anzahl.press('Enter'); await warte(1200);
ok((await kurz()).startsWith('SSSSSS-'), 'Anzahl 4 im Dialog');
await zurueck();
ok(await blatt() === start, 'Strg+Z: Anzahl aus dem Dialog');

// ---- B: nach dem PDF eine Meldung, die Liste springt nicht
await p.locator('.sticker-zaehler').getByRole('button', { name: 'Keine' }).click(); await warte(300);
const zeile = p.locator('.auswahl-zeile').nth(9);
await zeile.locator('input').click(); await warte(900);
const reihe = () => p.locator('.auswahl-zeile .row-title').allInnerTexts();
const vor = await reihe(), y = (await zeile.boundingBox()).y;
const datei = p.waitForEvent('download', { timeout: 60000 });
await p.getByRole('button', { name: 'Als PDF speichern' }).click(); await warte();
const so = p.getByRole('button', { name: 'So speichern' });
if (await so.count()) await so.click();
await datei; await warte(900);
await foto('nach-pdf');
ok(/PDF gespeichert/.test(await meldungen()), `Meldung (${await meldungen()})`);
ok((await reihe()).join() === vor.join() && Math.abs((await zeile.boundingBox()).y - y) < 2 && !(await p.locator('.sticker-liste').innerText()).includes('Neu\n'), 'Die Liste bleibt, wie sie war');
await reiter('Meine Box'); await warte(700); await reiter('Sticker drucken'); await warte(1200);
const koepfe = await p.locator('.sticker-liste .pref-group-head').allInnerTexts();
ok(/Neu\s+Noch nicht gedruckt/.test(koepfe[0]) && /Ordner/.test(koepfe[1]) && (await p.locator('.sticker-liste .pref-group').nth(1).locator('.auswahl-zeile').count()) === 1, `Beim nächsten Besuch steht der gedruckte unter „Ordner“ (${koepfe.map((k) => k.replace(/\s+/g, ' ')).join(' | ')})`);
await foto('neu-gruppe');

// ---- C und 11: Titel hinzufügen
await reiter('Meine Box'); await warte(700);
await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await warte();
await modal().getByRole('button', { name: 'Ganzen Ordner auswählen …' }).click();
await modal().locator('.hinzu-ziel').waitFor({ timeout: 60000 }); await warte(1500);
const namen = await modal().locator('.titel-zeile .row-title').allInnerTexts();
ok(namen[0] === 'Jingle Bells' && namen[3] === 'Schneeflöckchen (Live)', `„(Remastered 2011)“ fällt weg, „(Live)“ bleibt (${namen.slice(0, 4).join(', ')})`);
const [n1, n2] = [await modal().getByLabel('Name', { exact: true }).boundingBox(), await modal().getByLabel('Interpret oder Autor').boundingBox()];
const cov = await modal().locator('.album-cover').boundingBox();
ok(cov.x + cov.width < n1.x && n2.y > n1.y && n2.y < cov.y + cov.height, 'Cover neben Name und Interpret');
const zuSehen = await modal().locator('.titel-zeile').evaluateAll((l) => { const f = document.querySelector('.modal-footer').getBoundingClientRect().top; return l.filter((x) => x.getBoundingClientRect().bottom <= f).length; });
ok(zuSehen >= 7, `${zuSehen} Titel ohne Rollen zu sehen`);
await foto('hinzufuegen');
await p.keyboard.press('Escape'); await warte();
if (await p.locator('.modal').count()) await modal().getByRole('button', { name: 'Verwerfen' }).click();
await warte();

// ---- D: Löschen im Ordner: Entf, dann ein Knopf
await p.locator('.app-body').getByText('Spuckepack', { exact: true }).first().click(); await warte(1200);
const fach = p.locator('.split-sidebar'), titel = () => fach.locator('.titel-zeile .row-title').allInnerTexts();
const alle = await titel();
await fach.locator('.titel-zeile').nth(1).locator('.row-title').click(); await p.keyboard.press('Delete'); await warte();
const leiste = await text(fach.locator('.fach-leiste'));
ok(/1 Titel löschen\?.*Verwerfen Löschen/.test(leiste) && !/endgültig|rückgängig/i.test(leiste), `Leiste (${leiste})`);
await foto('fach-loeschen');
await p.keyboard.press('Escape'); await warte();
if (!(await p.locator('.modal').count())) { await p.keyboard.press('Escape'); await warte(); }
ok((await p.locator('.modal').count()) === 1 && /zum Löschen vorgemerkt/.test(await text(modal())) && (await modal().getByRole('button', { name: 'Löschen', exact: true }).count()) === 1, `Beim Schließen eine Frage (${(await p.locator('.modal').count()) ? await text(modal()) : 'keine'})`);
await foto('fach-verlassen');
await modal().getByRole('button', { name: 'Zurück' }).click(); await warte();
await fach.locator('.fach-leiste').getByRole('button', { name: 'Löschen' }).click(); await warte(1800);
ok(!(await p.locator('.modal').count()) && (await titel()).join() === alle.filter((_, i) => i !== 1).join(), `Ohne weitere Frage gelöscht (${alle.length} → ${(await titel()).length})`);
ok((await p.locator('.toast-stack').getByRole('button', { name: 'Rückgängig' }).count()) === 1, 'Die Meldung hat „Rückgängig“');
await fach.locator('.titel-zeile').nth(0).locator('.row-title').click(); await p.keyboard.press('Delete'); await warte(300);
await fach.locator('.titel-zeile').nth(0).click({ button: 'right' }); await p.locator('.kontext-menue .dropdown-item', { hasText: 'Nach unten' }).click(); await warte(300);
ok((await fach.locator('.fach-leiste').getByRole('button', { name: 'Löschen und speichern' }).count()) === 1, 'Auch umgeordnet: „Löschen und speichern“');
await fach.getByRole('button', { name: 'Verwerfen' }).click(); await warte();

// ---- E: die Meldung sagt, dass es ein Vorschlag ist
await p.evaluate(() => window.__bsFoto.zeige('regal', '')).catch(() => undefined); await warte();
await p.evaluate(() => window.__bsFoto.zeige('covertreffer', '')); await warte(600);
ok(/Cover-Vorschläge für 3 Ordner gefunden/.test(await meldungen()), `Meldung (${await meldungen()})`);
await p.evaluate(() => window.__bsFoto.zeige('covertreffer', '')); await p.locator('.toast-stack').getByRole('button', { name: 'Ansehen' }).click(); await warte(900);
await foto('vorschlag-liste');
ok(/Für alle 3 Ordner gibt es einen Vorschlag/.test(await text(modal())), '„Ansehen“: die drei stehen gleich da, ohne neue Suche');
await p.keyboard.press('Escape'); await warte();
// Die Frage kommt einmal je Besuch: neu laden.
await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit?.(), null, { timeout: 60000 }); await warte(900);
await reiter('Sticker drucken'); await warte(1200);
await p.locator('.sticker-zaehler').getByRole('button', { name: 'Keine' }).click(); await warte(300);
await p.locator('.auswahl-zeile', { hasText: 'Der Hobbit' }).locator('input').click(); await warte(700);
await p.evaluate(() => window.__bsFoto.zeige('covertreffer', '')); await warte(300);
await p.getByRole('button', { name: 'Als PDF speichern' }).click(); await warte();
await foto('vorschlag-frage');
ok(/Cover-Vorschlag für „Der Hobbit“.*Anderes suchen.*Ohne Cover.*Abbrechen.*Übernehmen/.test(await text(modal())) && (await modal().locator('.cover-vorschau img').count()) === 1, `Vor dem PDF steht der Vorschlag in der Frage (${await text(modal())})`);
await modal().getByRole('button', { name: 'Anderes suchen' }).click(); await warte(900);
ok(/Fehlende Cover/.test(await text(modal())), '„Anderes suchen“ öffnet die Suche');
await p.keyboard.press('Escape'); await warte();
// Am Handy: das Cover bleibt neben dem Namen, Art und Ordner stehen untereinander.
await p.setViewportSize({ width: 390, height: 844 }); await p.evaluate(() => window.__bsFoto.zeige('titelhinzu', 'ansehen')); await warte(3000);
await foto('hinzufuegen-390');
ok(await modal().locator('.album-paar').evaluate((e) => { const [a, b] = [...e.children].map((x) => x.getBoundingClientRect()); return b.top >= a.bottom - 1 && e.scrollWidth <= e.clientWidth; }), 'Handy: Art und Ordner untereinander');

await browser.close(); await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
