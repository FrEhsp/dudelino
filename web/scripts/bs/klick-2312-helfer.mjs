// Startprogramm (webpaket/starten.sh, karte.py) und erster Kontakt mit der SD-Karte im FERTIGEN Bau (Prüfung 23.12.2026:
// firefox 1 bis 3, 5, 6, 8 bis 10; einstieg 1, 3, 10, Verbesserungen 4 und 5). karte.py dient als Webserver; Karten sind
// Ordner im Dateisystem (TONUINO_KARTEN), für Chrome Ordner im Speicher des Browsers.
//   DIST=/tmp/bs-x BENCH_CARD=mia BILDER=/tmp/bilder node scripts/bs/klick-2312-helfer.mjs [Fall …]
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const BILDER = process.env.BILDER;
if (BILDER) mkdirSync(BILDER, { recursive: true });
const wahl = process.argv.slice(2);
const tmp = mkdtempSync(join(tmpdir(), 'klick-helfer-'));
const app = join(tmp, 'app');
cpSync(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, app, { recursive: true });
cpSync(join(app, 'bootstrap.html'), join(app, 'index.html'));
cpSync(new URL('webpaket/karte.py', import.meta.url).pathname, join(app, 'karte.py'));
const KARTE = join(tmp, 'TONUINO');
cpSync(c.card, KARTE, { recursive: true });
const PORT = 8840 + Math.floor(Math.random() * 60), SCHLUESSEL = 'klickschluessel-1234567890';
const url = `http://127.0.0.1:${PORT}/index.html`;

let server = null;
async function starten(karten = KARTE, schluessel = SCHLUESSEL) {
  server = spawn('python3', [join(app, 'karte.py')], { env: { ...process.env, PORT: String(PORT), TONUINO_KARTEN: karten, TONUINO_KEIN_BROWSER: '1', TONUINO_SCHLUESSEL: schluessel } });
  await new Promise((ok, nein) => { server.stdout.on('data', (d) => String(d).includes('karte=') && ok()); setTimeout(() => nein(new Error('karte.py antwortet nicht')), 10000); });
}
const beenden = () => new Promise((ok) => { if (!server) return ok(); server.on('exit', ok); server.kill('SIGHUP'); server = null; });

let fehler = 0;
const ok = (wahr, was, dazu) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}${wahr || dazu === undefined ? '' : `: ${typeof dazu === 'string' ? dazu.slice(0, 500) : JSON.stringify(dazu)}`}`); if (!wahr) fehler++; return !!wahr; };
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const bis = async (f, ms = 15000) => { const ende = Date.now() + ms; for (;;) { const x = await f(); if (x || Date.now() > ende) return x; await warte(100); } };
const text = async (p, sel = 'body') => ((await p.locator(sel).last().innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
const steht = (p, r, ms) => bis(async () => r.test(await text(p)), ms);
const knopf = (p, name) => p.getByRole('button', { name });
const foto = async (p, name) => { if (BILDER) { await warte(300); await p.screenshot({ path: join(BILDER, `${name}.png`) }); } };

/** Firefox: kein Ordnerzugriff. */
const OHNE_ZUGRIFF = () => {
  delete window.showDirectoryPicker; delete window.showOpenFilePicker; delete window.showSaveFilePicker;
  if (window.DataTransferItem) delete DataTransferItem.prototype.getAsFileSystemHandle;
};
/** Chrome: der Ordnerdialog liefert den Ordner aus localStorage.pfad im Speicher des Browsers. */
const MIT_ZUGRIFF = () => {
  window.showDirectoryPicker = async () => { let d = await navigator.storage.getDirectory(); for (const t of (localStorage.getItem('pfad') ?? 'TONUINO').split('/')) d = await d.getDirectoryHandle(t, { create: true }); return d; };
  window.__lege = async (pfade) => { for (const pfad of pfade) { const t = pfad.split('/'), n = t.pop(); let d = await navigator.storage.getDirectory(); for (const x of t) d = await d.getDirectoryHandle(x, { create: true }); if (n) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write('x'); await w.close(); } } };
};
const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
async function fall(name, f, { chrome = false, karten = KARTE, w = 1440, h = 900, init, dunkel = false } = {}) {
  if (wahl.length && !wahl.includes(name)) return;
  console.log(`\n— ${name}`);
  if (karten !== null) await starten(karten);
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'de-DE', serviceWorkers: 'block', acceptDownloads: true, colorScheme: dunkel ? 'dark' : 'light' });
  await ctx.addInitScript(chrome ? MIT_ZUGRIFF : OHNE_ZUGRIFF);
  if (init) await ctx.addInitScript(init);
  await ctx.route((u) => !u.href.startsWith(`http://127.0.0.1:${PORT}`) && /^https?:/.test(u.href), (r) => r.abort());
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => { if (/sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  try { await f(p, ctx); } catch (e) { fehler++; console.log(`FEHL ${name}: ${e.message.split('\n')[0]}`); await foto(p, `fehler-${name}`); }
  await ctx.close();
  await beenden();
}
const mitKarte = async (p) => { await p.goto(`${url}?karte=${SCHLUESSEL}`); await p.getByText('Mias Box').first().waitFor({ timeout: 60000 }); };
const einlesen = async (p, dir) => { const [w] = await Promise.all([p.waitForEvent('filechooser'), knopf(p, 'SD-Karte einlesen …').first().click()]); await w.setFiles(dir); };

await fall('schluessel', async (p, ctx) => {
  await p.goto(`${url}?karte=ein-alter-schluessel-1234`);
  ok(await steht(p, /Kein Zugriff auf die SD-Karte/), 'Falscher Schlüssel: „Kein Zugriff“, nicht „Keine SD-Karte“', await text(p));
  ok(/über starten\.sh öffnen/.test(await text(p)), 'und wie es weitergeht');
  ok(!p.url().includes('karte='), 'Der Schlüssel ist aus der Adresse');
  await foto(p, 'kein-zugriff');
  // Ein anderer Tab hat den richtigen: dieser hier kommt von selbst nach.
  const zwei = await ctx.newPage(); await mitKarte(zwei);
  ok(await steht(p, /Mias Box/), 'Der alte Tab öffnet die SD-Karte, sobald der Schlüssel da ist');
  // Lesezeichen und neuer Tab ohne Schlüssel.
  await zwei.goto(url);
  ok(await steht(zwei, /Mias Box/), 'Neuer Tab ohne Schlüssel in der Adresse: die SD-Karte ist direkt da');
  await zwei.goto(`${url}?karte=ein-alter-schluessel-1234`);
  ok(await steht(zwei, /Mias Box/), 'Alte Adresse aus dem Verlauf: der gemerkte Schlüssel gilt');
});

await fall('server-aus', async (p) => {
  await mitKarte(p);
  await beenden();
  ok(await steht(p, /starten\.sh läuft nicht mehr/), 'Startprogramm beendet: das steht da', await text(p));
  ok(!/SD-Karte nicht mehr da/.test(await text(p)), 'und nicht, dass die SD-Karte fehlt');
  await foto(p, 'server-aus');
  await starten();
  ok(await steht(p, /Mias Box/), 'Neu gestartet: der offene Tab geht weiter');
  ok(await bis(async () => !/starten\.sh läuft nicht mehr/.test(await text(p))), 'die Meldung ist weg');
});

await fall('ohne-schluessel', async (p) => {
  await p.goto(url);
  ok(await steht(p, /Direkt auf die SD-Karte geht es über starten\.sh/), 'Anderer Browser am laufenden Startprogramm: ein Satz statt still das Paket', await text(p));
  ok(await knopf(p, 'SD-Karte einlesen …').count() === 1, 'Das Paket bleibt möglich');
  await foto(p, 'ohne-schluessel');
});

const zwei = join(tmp, 'ZWEITE');
cpSync(c.card, zwei, { recursive: true });
{ const f = join(zwei, 'tonuino-studio.json'); const k = JSON.parse(readFileSync(f, 'utf8')); writeFileSync(f, JSON.stringify({ ...k, id: 'zweite-karte', name: 'Zweite Box' })); }
await fall('zwei-laufwerke', async (p) => {
  await mitKarte(p);
  await knopf(p, 'Mehr zur Box').click(); await p.getByRole('menuitem', { name: 'Andere SD-Karte …' }).click();
  ok(await steht(p, /Welches Laufwerk ist die SD-Karte\?/), '„Andere SD-Karte …“ zeigt die Laufwerke', await text(p));
  ok(!/SD-Karte nicht mehr da/.test(await text(p)), 'ohne Meldung, dass die SD-Karte fehlt');
  await foto(p, 'laufwerke');
  await p.getByText('ZWEITE').click();
  ok(await steht(p, /Zweite Box/), 'Das zweite öffnet sich');
}, { karten: `${KARTE}:${zwei}` });

await fall('keine-karte', async (p) => {
  await p.goto(`${url}?karte=${SCHLUESSEL}`);
  ok(await steht(p, /SD-Karte der Box einstecken/), 'Keine SD-Karte: einstecken');
  await foto(p, 'keine-karte');
  await einlesen(p, KARTE);
  ok(await steht(p, /Mias Box/, 60000), 'Findet das Startprogramm keine, geht „SD-Karte einlesen …“ (Mac, Windows)');
  ok(await steht(p, /eingelesen um/), 'über das Paket');
}, { karten: join(tmp, 'gibtesnicht') });

await fall('papierkorb', async (p) => {
  const karte = join(tmp, 'PAKET'); cpSync(c.card, karte, { recursive: true });
  await p.goto(url); await einlesen(p, karte); await p.getByText('Mias Box').first().waitFor({ timeout: 60000 }); await warte(1000);
  await p.locator('.shelf-card button, button.shelf-card').filter({ hasText: /^07/ }).first().click(); await warte(800);
  await knopf(p, /^Lücken schließen/).first().click(); await warte(600);
  await p.locator('.modal.d-block').last().getByRole('button', { name: /^Lücken schließen/ }).click(); await warte(1500);
  await knopf(p, 'Paket herunterladen').first().click(); await warte(800);
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.locator('.modal.d-block').last().getByRole('button', { name: 'Paket herunterladen' }).click()]);
  ok(/\.zip$/.test(dl.suggestedFilename()), 'Das Paket lädt ohne „Paket speichern“ herunter');
  const zip = join(tmp, 'paket.zip'); await dl.saveAs(zip);
  mkdirSync(join(karte, '.Trash-1000', 'files'), { recursive: true });
  renameSync(join(karte, '07'), join(karte, '.Trash-1000', 'files', '07'));
  execFileSync('python3', ['-I', '-m', 'zipfile', '-e', zip, karte]);
  const m = () => p.locator('.modal.d-block').last();
  await bis(async () => (await m().getByRole('button', { name: /SD-Karte prüfen|Ohne Prüfung weiter/ }).count()) > 0);
  const ohne = m().getByRole('button', { name: /^Ohne Prüfung weiter/ }); if (await ohne.count()) await ohne.click();
  await m().getByRole('button', { name: 'SD-Karte prüfen' }).click();
  const [w] = await Promise.all([p.waitForEvent('filechooser'), m().getByRole('button', { name: 'SD-Karte auswählen' }).click()]);
  await w.setFiles(karte);
  ok(await steht(p, /Alles ist richtig auf der SD-Karte/, 60000), 'Die SD-Karte stimmt', await text(p, '.modal.d-block'));
  ok(/Im Papierkorb der SD-Karte liegen noch gelöschte Dateien/.test(await text(p, '.modal.d-block')), 'und der Papierkorb von Linux wird genannt');
  await foto(p, 'papierkorb');
}, { karten: join(tmp, 'gibtesnicht') });

const oeffne = async (p, pfade, pfad) => { await p.goto(url); await warte(600); await p.evaluate(([x, y]) => { localStorage.setItem('pfad', y); return window.__lege(x); }, [pfade, pfad]); await knopf(p, 'SD-Karte öffnen …').first().click(); await warte(1500); };
const ZAHLEN = ['TONUINO/01/001.mp3', 'TONUINO/01/002.mp3', 'TONUINO/mp3/0001.mp3'];
await fall('ordner-gewaehlt', async (p) => {
  await oeffne(p, ZAHLEN, 'TONUINO/01');
  ok(await steht(p, /Gewählt ist der Ordner „01“, nicht die ganze SD-Karte/), 'Ordner 01 statt des Laufwerks: das steht vor dem Einrichten da', await text(p));
  ok(await knopf(p, /einrichten$/).count() === 0, 'und einrichten geht nicht aus Versehen');
  await foto(p, 'ordner-gewaehlt');
  await p.evaluate(() => localStorage.setItem('pfad', 'TONUINO'));
  await knopf(p, 'SD-Karte öffnen …').click();
  ok(await steht(p, /2 Titel/), 'Ein Klick weiter ist die SD-Karte offen', await text(p));
  await p.reload(); await warte(2500);
  ok(/2 Titel/.test(await text(p)), 'Nach dem Neuladen kommt die SD-Karte, nicht der Ordner', await text(p));
}, { chrome: true });
await fall('ordner-trotzdem', async (p) => {
  await oeffne(p, ZAHLEN, 'TONUINO/01');
  await knopf(p, 'Trotzdem so nehmen').click();
  ok(await steht(p, /SD-Karte mit anderen Dateien/), 'Auf Wunsch geht es trotzdem');
}, { chrome: true });
await fall('ordner-zum-testen', async (p) => {
  await oeffne(p, ZAHLEN.map((x) => x.replace('TONUINO', 'daten/Testkarte')), 'daten/Testkarte');
  ok(await steht(p, /2 Titel/), 'Ein Ordner am Computer mit 01 und mp3 geht wie bisher auf', await text(p));
}, { chrome: true });
mkdirSync(join(tmp, '05')); writeFileSync(join(tmp, '05', '001.mp3'), 'x');
await fall('laufwerk-05', async (p) => {
  await p.goto(`${url}?karte=${SCHLUESSEL}`);
  ok(await steht(p, /SD-Karte mit anderen Dateien/), 'Startprogramm: Ein Laufwerk namens „05“ ist kein Ordner', await text(p));
}, { karten: join(tmp, '05') });

await fall('fremde-dateien', async (p) => {
  await oeffne(p, ['STICK/Urlaub 2024/bild.jpg', 'STICK/brief.txt'], 'STICK');
  const t = await text(p);
  ok(/SD-Karte mit anderen Dateien/.test(t) && /ignoriert die Box, sie belegen nur Platz/.test(t) && !/stören/.test(t), 'Fremde Dateien: dieselbe Aussage wie „SD-Karte prüfen“', t);
  ok(/Gewählt: „STICK“/.test(t), 'Der Name des gewählten Laufwerks steht da');
  await foto(p, 'fremd');
  await knopf(p, 'Ohne Ansagen').click();
  ok(await steht(p, /Noch keine Titel/), 'Danach „Noch keine Titel“, nicht „SD-Karte leer“', await text(p));
  await foto(p, 'fremd-eingerichtet');
  await knopf(p, 'Andere Dateien auf der SD-Karte ansehen').click(); await warte(800);
  await p.locator('.modal.d-block').last().getByText('Andere Dateien auf der SD-Karte').click();
  ok(await steht(p, /Urlaub 2024/), 'und sie lassen sich ansehen', await text(p));
}, { chrome: true });

await fall('offline', async (p, ctx) => {
  await oeffne(p, ['LEER/'], 'LEER');
  ok(/etwa 20 MB/.test(await text(p)), 'Mit Internet wie bisher', await text(p));
  await ctx.setOffline(true);
  ok(await steht(p, /Ohne Internet lassen sich die Systemansagen erst später aufspielen/), 'Ohne Internet steht das vor dem Einrichten da', await text(p));
  await foto(p, 'offline');
  await knopf(p, 'SD-Karte einrichten').click();
  ok(await steht(p, /SD-Karte leer/), 'Einrichten geht', await text(p));
  ok(!/nicht aufgespielt/.test(await text(p)), 'ohne Fehlermeldung danach');
}, { chrome: true });

await fall('zugriff', async (p) => {
  await p.goto(`${url}?karte=${SCHLUESSEL}`); await warte(800);
  ok(!p.url().includes('karte='), 'Chrome: der Schlüssel geht aus der Adresse');
  await p.evaluate(() => window.__bsFoto?.zeige('zugriff', '')); await warte(400);
  ok(/Zugriff auf die SD-Karte erlauben/.test(await text(p, 'h1')), 'Zweiter Besuch: die Überschrift nennt die Erlaubnis', await text(p, 'h1'));
  ok(await knopf(p, 'Zugriff erlauben').count() === 1, 'mit dem Knopf dazu');
  await foto(p, 'zugriff');
}, { chrome: true });

await fall('cover-ziehen', async (p) => {
  await mitKarte(p); await warte(800);
  await p.locator('.shelf-card button, button.shelf-card').filter({ hasText: /^09/ }).first().click(); await warte(800);
  await knopf(p, /^Cover hinzufügen/).first().click(); await warte(1200);
  await p.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 640; cv.getContext('2d').fillRect(0, 0, 640, 640);
    const b = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([b], 'bild.png', { type: 'image/png' }));
    const z = document.querySelector('.cover-vorschau');
    for (const n of ['dragover', 'drop']) z.dispatchEvent(new DragEvent(n, { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  ok(await steht(p, /Quelle: Datei/), 'Ein Bild auf die Vorschau gezogen, im Reiter „Internet“: übernommen', await text(p, '.modal.d-block'));
  await foto(p, 'cover-gezogen');
});

await fall('kein-ton', async (p) => {
  await mitKarte(p); await warte(800);
  await knopf(p, 'Titel hinzufügen').first().click(); await warte(600);
  await p.getByText('Selbst aufnehmen').first().click(); await warte(600);
  await p.locator('.modal.d-block').last().getByRole('button', { name: /^(Aufnehmen|Aufnahme starten)$/ }).last().click();
  ok(await steht(p, /Kein Tongerät am Computer/, 9000), 'Ohne Tonausgabe endet „Mikrofon wird geöffnet …“ mit dem Grund', await text(p, '.modal.d-block'));
  await foto(p, 'kein-ton');
}, { init: () => {
  navigator.mediaDevices.getUserMedia = async () => new MediaStream();
  AudioContext.prototype.resume = () => new Promise(() => undefined);
  Object.defineProperty(AudioContext.prototype, 'state', { get: () => 'suspended' });
} });

await browser.close();
console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
process.exitCode = fehler ? 1 : 0;
