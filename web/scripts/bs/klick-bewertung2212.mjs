// Klick-Test zur Bewertung vom 22.12.2026 (GTK-Funde, im Web dieselben): Doppelte gegen die SD-Karte, alle Titel
// weggelassen zurücknehmen, „Ordner“ statt „Alben“, Namen aufräumen mit Interpret, Titelliste weiter oben, Vorgemerktes
// bleibt nach missglücktem Speichern, Sortierung am Knopf.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-bewertung2212.mjs   (BILD=ordner schreibt Bilder; ffmpeg macht die Dateien)
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const imp = mkdtempSync(join(tmpdir(), 'klick-bew-'));
const ton = (datei, i, tags) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=f=${300 + i * 70}:d=${31 + i}:r=22050`, '-ac', '1', '-b:a', '32k', ...Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]), '-y', datei]);
const ROLF = ['Rolf Zuckowski - In der Weihnachtsbäckerei 128kbps', 'Rolf Zuckowski - Winterkinder (Remastered 2011)', 'Rolf Zuckowski - Mein Platz im Himmel', 'Rolf Zuckowski - Stups der kleine Osterhase'];
ROLF.forEach((n, i) => ton(join(imp, `${String(i + 1).padStart(2, '0')}.mp3`), i, { title: n, album: 'Weihnachten' }));
// Ein Titel, der schon auf der SD-Karte liegt.
const da = readdirSync(join(c.card, '01')).filter((x) => /^\d+.*\.mp3$/i.test(x)).sort()[0];
copyFileSync(join(c.card, '01', da), join(imp, '05 Schon da.mp3'));

const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp });
const browser = await chromium.launch();
const BILD = process.env.BILD;
if (BILD) mkdirSync(BILD, { recursive: true });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
await ctx.addInitScript(PROBE);
await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
const p = await ctx.newPage();
// Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto?.bereit?.(), null, { timeout: 60000 });
const warte = (ms = 400) => p.waitForTimeout(ms);
const foto = (n) => (BILD ? p.screenshot({ path: join(BILD, `${n}.png`) }) : null);
const modal = () => p.locator('.modal.d-block').last();
const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
const meldungen = async () => ((await p.locator('.toast-stack').count()) ? text(p.locator('.toast-stack')) : '');
await warte(900);

// ---- Titel hinzufügen
await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await warte();
await modal().getByRole('button', { name: 'Ganzen Ordner auswählen …' }).click();
await modal().locator('.hinzu-ziel').waitFor({ timeout: 60000 }); await warte(1500);
await foto('hinzu-1440x900-hell');
const t = await text(modal());
ok(/auf der SD-Karte/.test(t) && /schon in|schon auf/.test(t), `Doppelter gegen die SD-Karte gemeldet (${t.match(/[^.]{0,60}schon (?:in|auf)[^.]{0,50}/)?.[0]})`);
const zeilen = () => modal().locator('.titel-zeile').count();
if (!(await zeilen())) await modal().locator('.album-kopf').click().catch(() => undefined);
await warte();
const n = await zeilen();
await modal().locator('.titel-zeile').first().locator('.row-title').click(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await warte(700);
await foto('hinzu-alle-weg-1440x900-hell');
ok(/weggelassen.*Rückgängig/.test(await meldungen()) && (await modal().locator('.ablage').count()) === 1, `Alle weggelassen: Startseite mit Meldung (${await meldungen()})`);
await p.keyboard.press('Control+z'); await warte(700);
ok((await zeilen()) === n, `Strg+Z auf der Startseite holt alle ${n} zurück (${await zeilen()})`);
await modal().locator('.titel-zeile').first().locator('.row-title').click(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await warte(500);
await p.locator('.toast-stack').getByRole('button', { name: 'Rückgängig' }).last().click(); await warte(700);
ok((await zeilen()) === n, '„Rückgängig“ in der Meldung ebenso');
// X und Escape: Geändertes wird nicht still weggeklickt, Unverändertes schon.
const auf = async () => { await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await warte(700); };
await modal().getByLabel('Name', { exact: true }).fill('Weihnachten 2'); await p.keyboard.press('Escape'); await warte();
await foto('hinzu-behalten-1440x900-hell');
ok(/Auswahl behalten\?/.test(await text(modal())), `Escape fragt: „Auswahl behalten?“ (${(await text(modal())).slice(0, 60)})`);
await modal().getByRole('button', { name: 'Behalten' }).click(); await warte();
ok(!(await p.locator('.modal').count()), 'Behalten: der Dialog ist zu');
await auf();
ok((await modal().getByLabel('Name', { exact: true }).inputValue()) === 'Weihnachten 2', 'Beim nächsten Öffnen steht sie wieder da');
await p.keyboard.press('Escape'); await warte(700);
ok(!(await p.locator('.modal').count()), 'Seit dem Öffnen nichts geändert: schließt ohne Frage');
await auf();
await modal().getByLabel('Name', { exact: true }).fill('Weihnachten'); await p.keyboard.press('Tab'); await warte();
await modal().getByRole('button', { name: 'Auf die SD-Karte übertragen' }).click();
await modal().getByRole('button', { name: /Noch etwas/ }).waitFor({ timeout: 90000 }); await warte();
await foto('hinzu-fertig-1440x900-hell');
ok(!/\bAlben\b/.test(await text(modal())), 'Erfolgsseite ohne „Alben“');
await p.keyboard.press('Escape'); await warte(900);

// ---- Ordner: Namen aufräumen, Titel weiter oben
const neu = await p.evaluate(() => { const k = [...document.querySelectorAll('.app-body .card, .app-body [data-nr]')].find((x) => /Weihnachten/.test(x.textContent)); return k?.textContent; });
if (neu) await p.locator('.app-body').getByText('Weihnachten', { exact: true }).first().click();
await warte(1200);
const fach = p.locator('.split-sidebar');
await foto('fach-1440x900-hell');
ok(await fach.evaluate((e) => { const h = [...e.querySelectorAll('h2, h3, .heading')], y = (s) => h.find((x) => x.textContent.trim() === s)?.getBoundingClientRect().top; return y('Titel') < y('So spielt die Karte'); }), 'Titel stehen vor „So spielt die Karte“');
const sichtbar = await fach.locator('.titel-zeile').evaluateAll((l) => l.filter((x) => x.getBoundingClientRect().bottom <= innerHeight).length);
ok(sichtbar >= 4, `${sichtbar} Titel ohne Rollen zu sehen`);
await fach.locator('.headerbar .dropdown > button, .headerbar button[aria-haspopup]').last().click(); await warte();
await p.getByRole('menuitem', { name: 'Namen aufräumen …' }).click(); await warte(600);
await foto('namen-1440x900-hell');
const na = await text(modal());
ok(/Rolf Zuckowski Interpret für den Ordner/.test(na) && /In der Weihnachtsbäckerei Jetzt/.test(na) && /Winterkinder Jetzt/.test(na), 'Interpret aus dem Anfang der Titel, Bitrate und „Remastered“ weg');
await modal().getByRole('button', { name: /Übernehmen/ }).click(); await warte(900);
ok((await fach.locator('input').nth(1).inputValue()) === 'Rolf Zuckowski' && (await fach.locator('.titel-zeile .row-title').first().innerText()) === 'In der Weihnachtsbäckerei', 'Interpret und Namen übernommen');

// ---- Titel-Infos bearbeiten: fragt nur, wenn etwas geändert ist
await fach.getByRole('button', { name: 'Mehr zu den Titeln' }).click(); await p.getByRole('menuitem', { name: 'Titel-Infos bearbeiten …' }).click(); await warte(1200);
const album = modal().getByLabel(/^Album/).first();
await album.fill('Anders'); await modal().getByRole('button', { name: 'Abbrechen' }).click(); await warte();
ok(/Änderungen verwerfen\?/.test(await text(modal())), 'Titel-Infos: „Änderungen verwerfen?“');
await modal().getByRole('button', { name: 'Weiter bearbeiten' }).click(); await warte();
ok((await album.inputValue()) === 'Anders', '„Weiter bearbeiten“ behält das Getippte');
await p.keyboard.press('Escape'); await warte(); await modal().getByRole('button', { name: 'Verwerfen' }).click(); await warte(600);
ok(!(await p.locator('.modal').count()), '„Verwerfen“ schließt');

// ---- Speichern misslingt: das Vorgemerkte bleibt
const titel = () => fach.locator('.titel-zeile .row-title').allInnerTexts();
const vor = await titel();
await fach.locator('.titel-zeile').first().locator('.row-title').click(); await p.keyboard.press('Delete'); await warte();
await p.evaluate(async () => { const P = Object.getPrototypeOf(await window.showDirectoryPicker({})); window.__alt = P.getDirectoryHandle; window.__altWeg = P.removeEntry; const zu = () => { throw new DOMException('Schreibgeschützt', 'NoModificationAllowedError'); }; P.getDirectoryHandle = async function (n, o) { if (o?.create) zu(); return window.__alt.call(this, n, o); }; P.removeEntry = async () => zu(); });
const speichere = async () => { await fach.locator('.fach-leiste').getByRole('button', { name: 'Löschen' }).click(); await warte(1800); };
await speichere();
await foto('speichern-misslungen-1440x900-hell');
ok(/Speichern hat nicht geklappt/.test(await meldungen()) && !/Nicht alles/.test(await meldungen()), `Meldung (${await meldungen()})`);
ok((await titel()).length === vor.length - 1 && (await fach.getByRole('button', { name: 'Verwerfen' }).count()) === 1, 'Das Vorgemerkte bleibt stehen');
await p.evaluate(async () => { const P = Object.getPrototypeOf(await window.showDirectoryPicker({})); P.getDirectoryHandle = window.__alt; P.removeEntry = window.__altWeg; });
await speichere();
ok((await titel()).join() === vor.slice(1).join() && !(await fach.getByRole('button', { name: 'Verwerfen' }).count()), 'Danach klappt es');
await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await warte();

// ---- Sortierung am Knopf
await p.getByRole('button', { name: 'Sortieren und anzeigen' }).click(); await p.getByRole('menuitem', { name: 'Zuletzt hinzugefügt' }).or(p.getByRole('menuitemradio', { name: 'Zuletzt hinzugefügt' })).first().click(); await warte();
await foto('regal-sortiert-1440x900-hell');
ok((await text(p.getByRole('button', { name: 'Sortieren und anzeigen' }))) === 'Zuletzt hinzugefügt', 'Am Knopf steht, wonach sortiert ist');

await browser.close(); await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
