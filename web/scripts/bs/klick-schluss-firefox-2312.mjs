// Schlussprüfung vom 23.12.2026 im echten Firefox: Startseite (Befund 7), Beispiel-Box, Paket-Weg mit eingelesener SD-Karte,
// Titel hinzufügen, dunkel, Sticker bis PDF. Die Dateiauswahl des Systems ersetzt window.__waehlt (Dateien mit Pfad), das
// Speichern fängt window.__geladen ab; alles dazwischen ist Firefox selbst.
//   PUPPETEER=/tmp/pp FIREFOX=/tmp/ff/firefox/firefox DIST=/tmp/bs-x BILDER=/tmp/bilder node scripts/bs/klick-schluss-firefox-2312.mjs
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const pfad = createRequire(join(process.env.PUPPETEER ?? '/tmp/pp', 'x.js')).resolve('puppeteer-core');
const puppeteer = (await import(pathToFileURL(pfad).href)).default;
const DIST = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, BILDER = process.env.BILDER;
if (BILDER) mkdirSync(BILDER, { recursive: true });
const ART = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const s = createServer((q, r) => { const f = join(DIST, decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1) || 'bootstrap.html'); if (!existsSync(f) || !statSync(f).isFile()) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': ART[extname(f)] ?? 'application/octet-stream' }); createReadStream(f).pipe(r); });
await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${s.address().port}/bootstrap.html`;
let fehler = 0;
const ok = (wahr, was, dazu) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}${wahr || dazu === undefined ? '' : `: ${typeof dazu === 'string' ? dazu : JSON.stringify(dazu)}`}`); if (!wahr) fehler++; return !!wahr; };
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const bis = async (f, ms = 12000) => { const e = Date.now() + ms; for (;;) { const x = await f(); if (x || Date.now() > e) return x; await warte(150); } };

const b = await puppeteer.launch({ browser: 'firefox', executablePath: process.env.FIREFOX ?? '/tmp/ff/firefox/firefox', headless: true, protocol: 'webDriverBiDi', extraPrefsFirefox: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true } });
console.log(await b.version());

/** Im Browser: die Dateiauswahl und das Speichern des Systems. */
function imBrowser() {
  const mp3 = (n) => { const d = new Uint8Array(417 * n); for (let i = 0; i < n; i++) d.set([0xff, 0xfb, 0x90, 0xc4], i * 417); return d; };
  const datei = (pfad, inhalt) => { const f = new File([inhalt], pfad.split('/').pop(), { lastModified: 1762077600000 }); Object.defineProperty(f, 'webkitRelativePath', { value: pfad }); return f; };
  const karte = () => {
    const out = [], folders = {};
    for (const [i, o] of ['Aal', 'Bär', 'Chamäleon'].entries()) {
      const nr = `0${i + 1}`, tracks = [];
      for (let t = 1; t <= 3; t++) { const d = mp3(200 + 40 * i + t); out.push(datei(`SD-KARTE/${nr}/00${t}.mp3`, d)); tracks.push({ file: `00${t}.mp3`, title: `${o} Teil ${t}`, durationSec: 5 + i, size: d.length }); }
      folders[nr] = { title: o, artist: 'Interpret A', kind: 'hoerspiel', card: { mode: 2 }, tracks, addedAt: 1762077600000, updatedAt: 1762077600000 };
    }
    out.push(datei('SD-KARTE/mp3/0001.mp3', mp3(5)), datei('SD-KARTE/advert/0001.mp3', mp3(5)));
    out.push(datei('SD-KARTE/tonuino-studio.json', JSON.stringify({ app: 'tonuino-studio', format: 1, id: 'karte-a', name: 'Karte A', profile: 'tng', folders, extraCards: [], createdAt: 1762077600000, updatedAt: 1762077600000 })));
    return out;
  };
  const album = () => [1, 2, 3, 4].map((t) => datei(`Neues Album/00${t} Lied ${t}.mp3`, mp3(300 + 37 * t)));
  window.__waehlt = 'karte';
  window.__geladen = [];
  const klick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this.type !== 'file') return klick.call(this);
    const f = window.__waehlt === 'karte' ? karte() : album();
    Object.defineProperty(this, 'files', { value: f, configurable: true });
    setTimeout(() => this.dispatchEvent(new Event('change')), 50);
  };
  const aKlick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download) return aKlick.call(this);
    const name = this.download;
    fetch(this.href).then((r) => r.arrayBuffer()).then((d) => { let t = ''; const u = new Uint8Array(d); for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); window.__geladen.push({ name, size: u.length, b64: btoa(t) }); });
  };
}

async function fall(name, f, o = {}) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) return;
  console.log(`\n### ${name}`);
  const c = await b.createBrowserContext(), p = await c.newPage(), klagen = [], konsole = [];
  await p.setViewport({ width: 1440, height: 900 });
  p.on('pageerror', (e) => klagen.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') konsole.push(m.text().slice(0, 200)); });
  await p.evaluateOnNewDocument(imBrowser);
  if (o.netz) { await p.setRequestInterception(true); p.on('request', (r) => { if (r.url().startsWith('http://127.0.0.1') || !/^https?:/.test(r.url())) return void r.continue(); o.netz(r); }); }
  if (o.dunkel) await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]).catch(async () => { await p.evaluateOnNewDocument(() => { const m = window.matchMedia.bind(window); window.matchMedia = (q) => (/prefers-color-scheme: dark/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : m(q)); }); });
  const t = {
    p, klagen, konsole,
    foto: (n) => BILDER && p.screenshot({ path: join(BILDER, `ff-${n}.png`) }),
    text: (sel = 'body') => p.evaluate((sel) => ([...document.querySelectorAll(sel)].filter((e) => e.checkVisibility()).pop()?.innerText ?? '').replace(/\s+/g, ' '), sel),
    /** Klickt mit der Maus auf den obersten passenden Knopf. */
    klick: async (re, sel = 'button, a, [role=menuitem], .row-item') => {
      const h = await bis(async () => { const x = (await p.evaluateHandle(([q, sel]) => { const m = [...document.querySelectorAll('.modal')].pop(); const passt = (w) => [...w.querySelectorAll(sel)].filter((e) => e.checkVisibility() && !e.disabled && new RegExp(q).test((e.getAttribute('aria-label') ?? e.innerText).trim().replace(/\s+/g, ' ')))[0]; return (m && passt(m)) || passt(document) || null; }, [re.source, sel])).asElement(); return x; }, 8000);
      if (!h) { ok(false, `Knopf ${re} gefunden`, (await t.text()).slice(0, 300)); return false; }
      await h.click(); await warte(900); return true;
    },
  };
  try { await p.goto(url); await warte(2500); await f(t); } catch (e) { ok(false, name, e.message.split('\n')[0]); await t.foto(`${name}-fehler`); }
  // Ohne Netz meldet Firefox jede Anfrage der Cover-Suche als CORS-Fehler; auf der Startseite darf keine stehen (Befund 7).
  const echt = klagen.filter((x) => name.startsWith('start') || !/CORS/.test(x)); ok(!echt.length, 'kein Seitenfehler', echt); if (konsole.length) console.log('     Konsole:', [...new Set(konsole)].slice(0, 4));
  await c.close();
}

// ---------- 7: das Bild der Startseite ----------
await fall('start-ohne-netz', async (t) => { await warte(3500); await t.foto('start-ohne-netz'); ok(await t.p.$('.startkarte-bild'), '7: ohne Netz steht das Dudelino-Zeichen da'); ok(!(await t.p.$('.startkarte-bild image')), '7: kein kaputtes Bild'); });
if (process.env.COVER) await fall('start-mit-cover', async (t) => {
  ok(await bis(() => t.p.$('.startkarte-bild image'), 6000), '7: mit Netz steht ein echtes Cover auf der Startkarte'); await warte(800); await t.foto('start-mit-cover');
}, { netz: (r) => r.respond({ status: 200, contentType: 'image/jpeg', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(process.env.COVER) }) });

// ---------- Beispiel-Box ----------
await fall('beispiel', async (t) => {
  await t.klick(/^Beispiel ansehen/); await warte(1500); await t.klick(/^Titel hinzufügen/); await t.foto('beispiel-hinzu'); const x = await t.text('.modal');
  console.log('     Dialog:', x.slice(0, 400)); ok(/Dateien auswählen/.test(x), 'Beispiel: der Dialog ist da');
});

// ---------- „Selbst aufnehmen“: in Firefox nur mit dem Haken in den Einstellungen (AddPage.tsx, 0.7.4) ----------
await fall('aufnehmen', async (t) => {
  await t.p.goto(`${url}#/einstellungen`); await t.p.reload(); await warte(2000);
  const an = await t.p.evaluate(() => { const z = [...document.querySelectorAll('.row-item')].find((e) => /^Selbst aufnehmen/.test(e.innerText.trim())), k = z?.querySelector('input[type=checkbox]'); k?.click(); return k?.checked; }); ok(an, 'Aufnehmen: der Schalter in den Einstellungen geht an', an);
  await warte(800); await t.p.goto('about:blank'); await t.p.goto(url); await warte(2000); await t.klick(/^SD-Karte einlesen/); await bis(async () => /Karte A/.test(await t.text()), 15000); await warte(600);
  // Ohne Tonausgabe am Rechner läuft in Firefox kein AudioContext an, auch ein leerer nicht: dann ist die Aufnahme hier nicht prüfbar.
  const ton = await t.p.evaluate(() => { const c = new AudioContext(); return Promise.race([c.resume().then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), 4000))]); });
  await t.klick(/^Titel hinzufügen/); await t.klick(/^Selbst aufnehmen/); await t.klick(/^Aufnehmen$/); await warte(3000); await t.foto('aufnehmen');
  if (!ton) { console.log('NICHT GEPRÜFT  Aufnehmen selbst: der Ton-Teil von Firefox läuft auf diesem Rechner nicht an'); return; }
  await t.klick(/^Stopp$/); await warte(1000);
  console.log('     Dialog:', (await t.text('.modal')).slice(0, 300)); await t.klick(/In den Ordner|Weiter|Übernehmen|hinzufügen|legen/, '.modal-footer button'); await warte(2500); await t.foto('aufnehmen-danach');
  ok(/Aufnahme/.test(await t.text('.modal')) && /Ins Paket/.test(await t.text('.modal')), 'Aufnehmen: die Aufnahme steht bereit fürs Paket', (await t.text('.modal')).slice(0, 300));
});

// ---------- Paket-Weg ----------
await fall('paket', async (t) => {
  await t.klick(/^SD-Karte einlesen/); ok(await bis(async () => /Karte A/.test(await t.text()), 15000), 'Paket: die eingelesene SD-Karte steht da', (await t.text()).slice(0, 400)); await warte(800); await t.foto('paket-regal');
  await t.p.evaluate(() => { window.__waehlt = 'album'; });
  await t.klick(/^Titel hinzufügen/); await t.klick(/^Ganzen Ordner auswählen/); await bis(async () => /Ins Paket/.test(await t.text('.modal')), 15000); await warte(700); await t.foto('paket-ansehen');
  ok(/Nr\. 04/.test(await t.text('.modal')), 'Paket: der neue Ordner ist Nr. 04', (await t.text('.modal')).slice(0, 300));
  await t.klick(/^Ins Paket für die SD-Karte/); ok(await bis(async () => /bereit fürs Paket/.test(await t.text('.modal')), 25000), 'Paket: „bereit fürs Paket“', (await t.text('.modal')).slice(0, 300)); await t.foto('paket-fertig');
  await t.p.keyboard.press('Escape'); await warte(900); await t.foto('paket-wartet'); console.log('     Regal:', (await t.text('.app-body')).slice(0, 400));
  await t.klick(/Paket (herunterladen|für)|^Paket/); await warte(1000); await t.foto('paket-dialog'); console.log('     Dialog:', (await t.text('.modal')).slice(0, 500));
  if (!(await t.p.evaluate(() => window.__geladen.length))) await t.klick(/herunterladen/i);
  const z = await bis(() => t.p.evaluate(() => window.__geladen[0]), 25000); ok(z && /\.zip$/.test(z.name) && z.size > 1000, 'Paket: die ZIP-Datei kommt', z && [z.name, z.size]);
  if (z) { const d = Buffer.from(z.b64, 'base64'), namen = [...d.toString('latin1').matchAll(/(?:^|[^\w/])((?:[\w .-]+\/)*04\/00\d[^/\0]*?\.mp3)/g)].map((m) => m[1]); ok(new Set(namen).size === 4, 'Paket: Ordner 04 mit vier Titeln darin', [...new Set(namen)]); if (BILDER) writeFileSync(join(BILDER, 'ff-paket.zip'), d); }
  await warte(1000); await t.foto('paket-geladen'); console.log('     danach:', (await t.text('.modal')).slice(0, 500));
});

// ---------- Sticker bis PDF, hell und dunkel ----------
for (const dunkel of [false, true]) await fall(dunkel ? 'sticker-dunkel' : 'sticker', async (t) => {
  await t.klick(/^SD-Karte einlesen/); await bis(async () => /Karte A/.test(await t.text()), 15000); await warte(600);
  if (dunkel) { ok(await t.p.evaluate(() => document.documentElement.dataset.bsTheme === 'dark'), 'dunkel ist an'); await t.foto('dunkel-regal'); await t.klick(/^01 |^Aal/, '.shelf-card, .shelf-card button'); await t.foto('dunkel-ordner'); await t.klick(/^Titel hinzufügen|^Hinzufügen/, '.split-sidebar button'); await t.foto('dunkel-hinzu'); await t.p.keyboard.press('Escape'); await warte(700); }
  await t.klick(/^Sticker drucken/, 'nav button, header button, [role=tab]'); await warte(1500); await t.foto(dunkel ? 'dunkel-sticker' : 'sticker');
  if (!/3 Sticker drucken/.test(await t.text())) await t.klick(/^Alle( \d+ Ordner)?$/);
  ok(/3 Sticker/.test(await t.text()), 'Sticker: drei gewählt', (await t.text()).slice(0, 300));
  await t.klick(/^Als PDF speichern/); if (/kein Cover|Vorschlag/.test(await t.text('.modal'))) { await t.foto(dunkel ? 'dunkel-frage' : 'sticker-frage'); await t.klick(/^So speichern/); }
  const d = await bis(() => t.p.evaluate(() => window.__geladen[0]), 20000); ok(d && /\.pdf$/.test(d.name) && atob(d.b64.slice(0, 8)).startsWith('%PDF'), 'Sticker: das PDF kommt', d && [d.name, d.size]); if (d && BILDER) writeFileSync(join(BILDER, `ff-sticker${dunkel ? '-dunkel' : ''}.pdf`), Buffer.from(d.b64, 'base64'));
  ok(await bis(async () => /PDF gespeichert/.test(await t.text('.toast-adw')), 5000), 'Sticker: Meldung „PDF gespeichert“', await t.text('.toast-adw')); await t.foto(dunkel ? 'dunkel-pdf' : 'sticker-pdf');
}, { dunkel });

await b.close(); s.closeAllConnections(); s.close();
console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
process.exitCode = fehler ? 1 : 0;
