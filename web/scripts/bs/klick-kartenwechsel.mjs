// SD-Karte unbemerkt gewechselt, zwei Tabs, Gelöschtes zurückholen, Aufnehmen (Prüfung 22.12.2026: X1 bis X5, X7, X8, R3,
// R5, B3, B5, M2, N14, N4) im FERTIGEN Bau: die Sicherheitsregel der Seite kommt erst dort dazu.
// Zwei erfundene SD-Karten A und B liegen mit echten Dateigriffen im Speicher des Browsers; window.__k.stecke('B') steckt um.
//   DIST=/tmp/bs-x BILDER=/tmp/bilder node scripts/bs/klick-kartenwechsel.mjs [Fall …]
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const DIST = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const BILDER = process.env.BILDER;
if (BILDER) mkdirSync(BILDER, { recursive: true });
const wahl = process.argv.slice(2);
const ART = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const s = createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/leer.html') { r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>leer</title>'); return; }
  const f = join(DIST, p === '/' ? 'bootstrap.html' : p.slice(1));
  if (!existsSync(f) || !statSync(f).isFile()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': ART[extname(f)] ?? 'application/octet-stream' });
  createReadStream(f).pipe(r);
});
await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${s.address().port}/`;

let fehler = 0;
const ok = (wahr, was, dazu) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}${wahr || dazu === undefined ? '' : `: ${typeof dazu === 'string' ? dazu : JSON.stringify(dazu)}`}`); if (!wahr) fehler++; return !!wahr; };
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const bis = async (f, ms = 12000) => { const ende = Date.now() + ms; for (;;) { const x = await f(); if (x || Date.now() > ende) return x; await warte(100); } };

/** Im Browser: der Griff „SD-KARTE“ zeigt auf die Karte A oder B, je nach `stecker` ('' = keine). */
function imBrowser() {
  if (window.__k || typeof FileSystemDirectoryHandle === 'undefined') return;
  const D = FileSystemDirectoryHandle.prototype, F = FileSystemFileHandle.prototype;
  const orig = { gd: D.getDirectoryHandle, gf: D.getFileHandle, rm: D.removeEntry, en: D.entries, file: F.getFile, cw: F.createWritable, mv: FileSystemHandle.prototype.move ?? F.move };
  const k = (window.__k = { log: [], perm: 'granted', langsam: 0 });
  const woher = new WeakMap();
  const stecker = () => localStorage.getItem('stecker') ?? 'A';
  k.stecke = (x) => localStorage.setItem('stecker', x);
  const weg = () => new DOMException('A requested file or directory could not be found at the time an operation was processed.', 'NotFoundError');
  k.wurzel = async (x) => orig.gd.call(await navigator.storage.getDirectory(), x);
  const istKarte = (h) => h.name === 'SD-KARTE';
  async function echt(h) {
    if (k.perm !== 'granted' && (istKarte(h) || woher.has(h))) throw new DOMException('The request is not allowed by the user agent or the platform in the current context.', 'NotAllowedError');
    if (istKarte(h)) { const x = stecker(); if (!x) throw weg(); return { h: await k.wurzel(x), s: x }; }
    const x = woher.get(h);
    if (x && x !== stecker()) throw weg();
    return { h, s: x };
  }
  const merke = (h, x) => { if (x) woher.set(h, x); return h; };
  D.getDirectoryHandle = async function (n, o) { const e = await echt(this); return merke(await orig.gd.call(e.h, n, o), e.s); };
  D.getFileHandle = async function (n, o) { const e = await echt(this); return merke(await orig.gf.call(e.h, n, o), e.s); };
  D.removeEntry = async function (n, o) { const e = await echt(this); if (e.s) { if (k.langsam) await new Promise((r) => setTimeout(r, k.langsam)); k.log.push(`rm ${e.s}/${n}`); } return orig.rm.call(e.h, n, o); };
  D.entries = async function* () { const e = await echt(this); for await (const [n, h] of orig.en.call(e.h)) yield [n, merke(h, e.s)]; };
  D.values = async function* () { for await (const [, h] of this.entries()) yield h; };
  D.keys = async function* () { for await (const [n] of this.entries()) yield n; };
  D[Symbol.asyncIterator] = D.entries;
  F.getFile = async function () { const e = await echt(this); if (e.s && k.lesen) await new Promise((r) => setTimeout(r, k.lesen)); return orig.file.call(this); };
  F.createWritable = async function (o) {
    const e = await echt(this), w = await orig.cw.call(this, o), ich = this;
    if (!e.s) return w;
    k.log.push(`wr ${e.s}/${this.name}`);
    if (k.langsam) await new Promise((r) => setTimeout(r, k.langsam));
    return { write: async (d) => { await echt(ich); return w.write(d); }, close: async () => { await echt(ich); return w.close(); }, abort: async () => w.abort() };
  };
  for (const P of [F, D]) P.move = async function (a, b) { const e = await echt(this); if (P === D) throw new DOMException('no', 'NotSupportedError'); if (a instanceof FileSystemDirectoryHandle && istKarte(a)) a = (await echt(a)).h; if (e.s) k.log.push(`mv ${e.s}/${this.name}`); return b === undefined ? orig.mv.call(this, a) : orig.mv.call(this, a, b); };
  const same = FileSystemHandle.prototype.isSameEntry;
  FileSystemHandle.prototype.isSameEntry = async function (o) { return istKarte(this) === istKarte(o) && same.call(this, o); };
  FileSystemHandle.prototype.queryPermission = async function () { return istKarte(this) ? k.perm : 'granted'; };
  FileSystemHandle.prototype.requestPermission = async function () { if (istKarte(this)) k.perm = 'granted'; return 'granted'; };
  window.showDirectoryPicker = async (o) => (o?.id === 'tonuino-import' ? k.wurzel('IMPORT') : orig.gd.call(await navigator.storage.getDirectory(), 'SD-KARTE', { create: true }));
  k.dateien = async (x) => {
    const out = {};
    const geh = async (h, p) => { for await (const [n, c] of orig.en.call(h)) { if (c.kind === 'directory') await geh(c, `${p}${n}/`).catch(() => 0); else { const d = await orig.file.call(c).catch(() => null); if (d) out[p + n] = d.size; } } };
    await geh(await k.wurzel(x), '');
    return out;
  };
  k.lies = async (x, n) => (await orig.file.call(await orig.gf.call(await k.wurzel(x), n))).text();
  /** Stille als MP3: Frames von 417 Bytes, je 26 ms. */
  const mp3 = (frames) => { const b = new Uint8Array(417 * frames); for (let i = 0; i < frames; i++) b.set([0xff, 0xfb, 0x90, 0xc4], i * 417); return b; };
  k.lege = async (x, name, ordner, titelJe) => {
    const root = await navigator.storage.getDirectory();
    await orig.rm.call(root, x, { recursive: true }).catch(() => 0);
    const w = await orig.gd.call(root, x, { create: true });
    const schreib = async (d, n, t) => { const f = await orig.cw.call(await orig.gf.call(d, n, { create: true })); await f.write(t); await f.close(); };
    const folders = {};
    for (const [i, o] of ordner.entries()) {
      const nr = name ? String(i + 1).padStart(2, '0') : o, d = await orig.gd.call(w, nr, { create: true }), tracks = [];
      let summe = 0;
      for (let t = 1; t <= titelJe; t++) {
        const b = mp3(40 + 10 * i + t + ({ A: 0, B: 5, IMPORT: 200 })[x]), file = `${String(t).padStart(3, '0')}${name ? '' : ` Lied ${t}`}.mp3`;
        await schreib(d, file, b); summe += b.length;
        tracks.push({ file, title: `${o} Teil ${t}`, durationSec: Math.round(b.length / 417 * 0.026122 * 10) / 10, size: b.length });
      }
      folders[nr] = { title: o, artist: o === 'Fuchs' ? '' : `Interpret ${x}`, kind: 'hoerspiel', card: { mode: 2 }, tracks, fingerprint: `${titelJe}:${summe}`, addedAt: 1762077600000, updatedAt: 1762077600000 };
    }
    if (!name) return;
    const m = await orig.gd.call(w, 'mp3', { create: true });
    await schreib(m, '0001.mp3', mp3(5));
    await schreib(w, 'tonuino-studio.json', JSON.stringify({ app: 'tonuino-studio', format: 1, id: `karte-${x.toLowerCase()}`, name, profile: 'tng', folders, extraCards: [], createdAt: 1762077600000, updatedAt: 1762077600000 }));
  };
}

async function fall(name, f, o = {}) {
  if (wahl.length && !wahl.includes(name)) return;
  console.log(`\n### ${name}`);
  const b = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8' } });
  const ctx = await b.newContext({ viewport: process.env.HANDY ? { width: 390, height: 844 } : { width: 1440, height: 900 }, locale: 'de-DE', ...o.opts });
  await ctx.route((u) => !u.href.startsWith(url) && /^https?:/.test(u.href), o.netz ?? ((r) => r.abort()));
  await ctx.addInitScript(imBrowser);
  if (o.vorab) await ctx.addInitScript(o.vorab);
  const p = await ctx.newPage();
  const seite = (q) => { q.setDefaultTimeout(12000); q.on('pageerror', (e) => ok(false, `Seitenfehler ${e.message}`)); };
  seite(p); ctx.on('page', seite);
  try {
    await p.goto(`${url}leer.html`);
    await p.evaluate(async () => {
      await __k.lege('A', 'Karte A', ['Aal', 'Bär', 'Chamäleon', 'Dachs', 'Elch', 'Fuchs'], 3);
      await __k.lege('B', 'Karte B', ['Kiwi', 'Limette'], 2);
      await __k.lege('IMPORT', '', ['Neues Album'], 4);
      localStorage.setItem('stecker', 'A');
      const h = await showDirectoryPicker();
      await new Promise((gut, nein) => { const r = indexedDB.open('tonuino-studio', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ id: 'web-1', handle: h, label: 'SD-KARTE', lastUsed: Date.now() }, 'volume:web-1'); tx.oncomplete = () => { r.result.close(); gut(); }; tx.onerror = () => nein(tx.error); }; });
    });
    await f(p, ctx);
  } catch (e) { ok(false, name, e.message.split('\n').slice(0, 4).join(' | ')); await foto(p, `${name}-fehler`); }
  await b.close();
}
const foto = async (p, n) => { if (BILDER) await p.screenshot({ path: join(BILDER, `${n}.png`) }).catch(() => 0); };
const kat = (p, x) => p.evaluate(async (x) => JSON.parse(await __k.lies(x, 'tonuino-studio.json')), x);
const dat = (p, x) => p.evaluate((x) => __k.dateien(x), x);
const gleich = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const ordner = (d) => [...new Set(Object.keys(d).filter((n) => /^\d\d\//.test(n)).map((n) => n.slice(0, 2)))].sort().join(' ');
const meld = async (p) => (await p.locator('.toast-adw').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')).join(' | ');
const meldBis = (p, re, ms) => bis(async () => re.test(await meld(p)), ms);
const modal = (p) => p.locator('.modal').last();
const text = async (l) => (await l.count()) ? (await l.first().innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ') : '';
const kachel = (p, nr) => p.locator(`.shelf-card[data-ordner="${nr}"]`);
const auf = async (p) => { await p.goto(`${url}bootstrap.html`); await p.locator('.shelf-card').first().waitFor({ timeout: 30000 }); await warte(1500); };
const menue = async (p, nr, name) => { await kachel(p, nr).click({ button: 'right' }); await p.getByRole('menuitem', { name }).click(); };
/** Löschen, mit und ohne die alte Rückfrage. */
const loesche = async (p, nr) => { await menue(p, nr, /^Löschen/); const e = p.getByRole('button', { name: 'Endgültig löschen' }); await warte(700); if (await e.count()) await e.click(); };
const nenne = async (p, nr, t) => { await menue(p, nr, /^(Name ändern|Umbenennen)/); await warte(900); await p.keyboard.press('Control+A'); await p.keyboard.type(t); await p.keyboard.press('Enter'); await warte(1500); };
const waehleOrdner = async (p) => { await p.getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await warte(700); const m = modal(p); await m.getByRole('button', { name: /Ordner auswählen/ }).click(); await m.getByRole('button', { name: 'Auf die SD-Karte übertragen' }).waitFor(); await warte(900); return m; };
const uebertrage = async (p, n) => { const m = await waehleOrdner(p); await p.evaluate(() => { __k.langsam = 700; }); await m.getByRole('button', { name: 'Auf die SD-Karte übertragen' }).click(); await bis(async () => Object.entries(await dat(p, 'A')).filter(([k, v]) => k.startsWith('07/') && v > 0).length >= n, 25000); };
const schiebe = async (p, nr) => { await kachel(p, nr).click(); await warte(800); await p.locator('.split-sidebar .titel-zeile').first().click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Nach unten' }).click(); await warte(400); };
const mikro = () => { if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} }); navigator.mediaDevices.getUserMedia = async () => { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(), d = a.createMediaStreamDestination(); g.gain.value = 0.2; o.connect(g).connect(d); o.start(); return d.stream; }; };

// ---------- Aufnehmen (X1, M2) ----------
const aufnahme = async (p) => { await kachel(p, 5).click(); await warte(700); await p.locator('.split-sidebar').getByRole('button', { name: /^Titel hinzufügen|^Hinzufügen/ }).first().click(); await warte(700); await modal(p).getByText('Selbst aufnehmen').click(); await warte(600); return modal(p); };
await fall('aufnehmen', async (p) => {
  await auf(p);
  const m = await aufnahme(p);
  await m.getByRole('button', { name: 'Aufnehmen', exact: true }).click(); await warte(2200);
  ok(/Aufnahme läuft|Sehr leise|zu laut/.test(await text(m)), 'X1: Aufnehmen geht im fertigen Bau', await text(m));
  await m.getByRole('button', { name: 'Stopp' }).click(); await warte(500);
  ok(/Aufnahme fertig/.test(await text(m)), 'X1: die Aufnahme ist da', await text(m));
  await p.keyboard.press('Escape'); await warte(700);
  ok(/Aufnahme verwerfen\?/.test(await text(modal(p))), 'M2: Escape verwirft eine fertige Aufnahme nicht ohne Rückfrage', await text(modal(p)));
  await foto(p, 'aufnahme-verwerfen');
  await modal(p).getByRole('button', { name: 'Behalten' }).click(); await warte(400);
  await modal(p).getByRole('button', { name: 'In den Ordner legen' }).click(); await warte(1500);
  ok(/Aufnahme/.test(await text(modal(p))) && /übertragen/.test(await text(modal(p))), 'Die Aufnahme steht in „Titel hinzufügen“', await text(modal(p)));
}, { vorab: mikro });
await fall('blockiert', async (p) => {
  await p.evaluate(() => localStorage.setItem('tonuino-studio:settings', JSON.stringify({ recordAudio: true })));
  await auf(p); await waehleOrdner(p);
  // Der Dialog zu, die Auswahl bleibt: danach in einem anderen Ordner aufnehmen.
  await p.keyboard.press('Escape'); await warte(800);
  await kachel(p, 5).click(); await warte(800); await p.locator('.split-sidebar').getByRole('button', { name: 'Aufnehmen' }).first().click(); await warte(600); const m = modal(p);
  ok(await m.getByRole('button', { name: 'Aufnehmen', exact: true }).isDisabled(), 'M2: „blockiert“ steht vor der Aufnahme da', await text(m));
  await foto(p, 'aufnahme-blockiert');
}, { vorab: mikro });

// ---------- Unbemerkter Wechsel (X2) ----------
await fall('wechsel-loeschen', async (p) => {
  await auf(p); const vorher = await dat(p, 'B'), k = await kat(p, 'B');
  await p.evaluate(() => __k.stecke('B')); await loesche(p, 1); await warte(3500);
  // Die App darf B danach öffnen und in seiner eigenen Liste nachtragen, aber kein Titel fehlt.
  const jetzt = { ...(await dat(p, 'B')), 'tonuino-studio.json': 0 }, kb = await kat(p, 'B');
  ok(gleich(jetzt, { ...vorher, 'tonuino-studio.json': 0 }) && kb.id === k.id && kb.name === k.name && kb.folders['01']?.title === 'Kiwi', 'X2: Löschen rührt die andere SD-Karte nicht an', { jetzt, vorher, kb });
  ok(ordner(await dat(p, 'A')) === '01 02 03 04 05 06', 'Karte A ist unverändert');
  ok(await bis(async () => /Kiwi/.test(await text(p.locator('.app-body')))), 'Danach zeigt die App die andere SD-Karte', (await text(p.locator('.app-body'))).slice(0, 150));
  console.log('     Meldung:', await meld(p)); await foto(p, 'wechsel-loeschen');
});
await fall('wechsel-menue', async (p) => {
  await auf(p); const vorher = await dat(p, 'B'), ohneListe = (d) => ({ ...d, 'tonuino-studio.json': 0 });
  // Das Menü ist offen, die SD-Karte wird getauscht und schon gezeigt: „Löschen“ meint den Ordner der alten.
  await kachel(p, 1).click({ button: 'right' }); const weg = p.getByRole('menuitem', { name: /^Löschen/ }); await weg.waitFor();
  await p.evaluate(() => { __k.stecke('B'); window.dispatchEvent(new Event('focus')); });
  ok(await bis(async () => /Kiwi/.test(await text(p.locator('.app-body')))), 'Die App zeigt die andere SD-Karte');
  const offen = await weg.count(); console.log('     Menü noch offen:', !!offen); if (offen) await weg.click();
  await warte(2500);
  ok(gleich(ohneListe(await dat(p, 'B')), ohneListe(vorher)), '„Löschen“ aus dem alten Menü rührt die neue SD-Karte nicht an', ordner(await dat(p, 'B')));
  if (offen) ok(/andere SD-Karte/.test(await meld(p)), 'und sagt, warum', await meld(p));
  await foto(p, 'wechsel-menue');
});
await fall('wechsel-einlesen', async (p) => {
  await auf(p); await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await warte(300);
  await p.evaluate(() => __k.stecke('B')); await p.getByRole('menuitem', { name: 'Neu einlesen' }).click();
  ok(await bis(async () => /Kiwi/.test(await text(p.locator('.app-body'))), 8000), '„Neu einlesen“ gleich nach dem Wechsel zeigt die andere SD-Karte', (await text(p.locator('.app-body'))).slice(0, 150));
});
await fall('wechsel-name', async (p) => {
  await auf(p);
  await menue(p, 1, /^(Name ändern|Umbenennen)/); await warte(900); await p.keyboard.press('Control+A'); await p.keyboard.type('FALSCH');
  await p.evaluate(() => __k.stecke('B')); await p.keyboard.press('Enter'); await warte(3500);
  const b = await kat(p, 'B');
  console.log('     geschrieben:', await p.evaluate(() => __k.log));
  ok(b.id === 'karte-b' && b.name === 'Karte B' && b.folders['01'].title === 'Kiwi' && !b.folders['05'], 'X2: Name ändern schreibt nicht auf die andere SD-Karte', b);
  ok(/Kiwi/.test(await text(p.locator('.app-body'))), 'Danach zeigt die App die andere SD-Karte');
  console.log('     Meldung:', await meld(p)); await foto(p, 'wechsel-name');
});
await fall('wechsel-hintergrund', async (p) => {
  await auf(p);
  await p.evaluate(() => __k.stecke('B')); await warte(200); await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  ok(await bis(async () => /Kiwi/.test(await text(p.locator('.app-body'))), 6000), 'X2: Beim Zurückkommen zeigt die App die SD-Karte, die steckt');
});
await fall('wechsel-dialoge', async (p) => {
  await auf(p); const vorher = await dat(p, 'B');
  await kachel(p, 1).click(); await warte(800); await p.getByRole('button', { name: 'Mehr für diesen Ordner' }).click(); await p.getByRole('menuitem', { name: 'Nummer ändern oder tauschen …' }).click(); await warte(700);
  await p.evaluate(() => __k.stecke('B'));
  ok(await bis(async () => !(await p.locator('.modal').count()), 8000), 'Kartenwechsel: „Nummer ändern“ geht zu', await text(modal(p)));
  await bis(async () => /Kiwi/.test(await text(p.locator('.app-body')))); await warte(1500);
  await p.evaluate(() => __k.stecke('A')); await bis(async () => /Aal/.test(await text(p.locator('.app-body'))));
  await warte(2500); await kachel(p, 1).click(); await warte(900);
  await p.locator('.split-sidebar .titel-zeile').first().click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Titel-Infos bearbeiten …' }).click(); await warte(1500);
  await modal(p).locator('input').first().fill('Neuer Interpret'); await warte(300);
  const knopf = modal(p).getByRole('button', { name: 'Speichern' });
  ok(await knopf.isEnabled(), 'Titel-Infos: „Speichern“ geht');
  await p.evaluate(() => __k.stecke('B')); await warte(5000);
  ok((await p.locator('.modal').count()) === 1 && (await knopf.isDisabled()) && /andere SD-Karte/.test(await text(modal(p))), 'Kartenwechsel: Titel-Infos bleiben offen, „Speichern“ ist zu', await text(modal(p)));
  await foto(p, 'wechsel-infos');
  await p.evaluate(() => __k.stecke('A'));
  ok(await bis(() => knopf.isEnabled(), 9000), 'Steckt die richtige wieder, geht „Speichern“', await text(modal(p)));
  await knopf.click(); ok(await meldBis(p, /Titel-Infos gespeichert/), 'und speichert', await meld(p));
  const ohneListe = (d) => ({ ...d, 'tonuino-studio.json': 0 });
  ok(gleich(ohneListe(await dat(p, 'B')), ohneListe(vorher)), 'Karte B ist unverändert');
});

// ---------- Zwei Tabs (X3) ----------
await fall('zwei-tabs', async (p, ctx) => {
  await auf(p); const q = await ctx.newPage(); await auf(q);
  await p.bringToFront(); await nenne(p, 1, 'TAB EINS'); await q.bringToFront(); await nenne(q, 2, 'TAB ZWEI'); await warte(800);
  let k = await kat(p, 'A');
  ok(k.folders['01'].title === 'TAB EINS' && k.folders['02'].title === 'TAB ZWEI', 'X3: Änderungen aus zwei Tabs bleiben beide', [k.folders['01'].title, k.folders['02'].title]);
  await p.bringToFront(); await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  ok(await bis(async () => /TAB ZWEI/.test(await text(kachel(p, 2))), 6000), 'Tab 1 zeigt danach, was Tab 2 geändert hat', await text(kachel(p, 2)));
  // Tab 1 schreibt lange, Tab 2 will auch: er sagt es.
  await uebertrage(p, 1); await p.evaluate(() => { __k.langsam = 4000; });
  await q.bringToFront(); await nenne(q, 3, 'DAZWISCHEN');
  ok(await meldBis(q, /anderer Tab schreibt gerade/, 9000), 'X3: Der zweite Tab sagt, dass ein anderer schreibt', await meld(q)); await foto(q, 'zwei-tabs');
  await p.evaluate(() => { __k.langsam = 0; }); await p.bringToFront();
  ok(await bis(async () => (await kat(p, 'A')).folders['07']?.title === 'Neues Album', 30000), 'Die Übertragung aus Tab 1 kommt ganz an', Object.keys((await kat(p, 'A')).folders));
  k = await kat(p, 'A'); ok(k.folders['01'].title === 'TAB EINS' && k.folders['02'].title === 'TAB ZWEI', 'und die Namen bleiben', [k.folders['01'].title, k.folders['02'].title]);
});
await fall('zwei-tabs-ordner', async (p, ctx) => {
  await auf(p); const q = await ctx.newPage(); await auf(q);
  await schiebe(q, 2); await p.bringToFront(); await loesche(p, 2); ok(await meldBis(p, /gelöscht/), 'Tab 1 löscht Ordner 02', await meld(p));
  await q.bringToFront();
  ok(await bis(async () => !(await kachel(q, 2).count()), 8000), 'X3: Tab 2 zeigt ihn von selbst nicht mehr');
  await nenne(q, 3, 'DANACH'); await warte(800);
  ok(ordner(await dat(p, 'A')) === '01 03 04 05 06' && !(await kat(p, 'A')).folders['02'] && (await kat(p, 'A')).folders['03'].title === 'DANACH', 'und schreibt ihn nicht wieder in die Liste', (await kat(p, 'A')).folders); await foto(q, 'zwei-tabs-ordner');
});

// ---------- Rest der Übertragung (R5, X4) ----------
await fall('rest', async (p) => {
  await auf(p); await uebertrage(p, 2); await p.evaluate(() => __k.stecke('')); await warte(5000);
  await p.evaluate(() => { __k.langsam = 0; __k.stecke('B'); }); await warte(5000);
  const m = modal(p), vorher = await dat(p, 'B');
  ok(!(await m.getByRole('button', { name: 'Rest übertragen' }).count()) && /andere SD-Karte|gehört zu/.test(await text(m)), 'R5: Auf einer anderen SD-Karte gibt es kein „Rest übertragen“', (await text(m)).slice(0, 400));
  await foto(p, 'rest-falsche-karte');
  await p.evaluate(() => __k.stecke('A')); await m.getByRole('button', { name: 'Rest übertragen' }).waitFor({ timeout: 12000 }); await m.getByRole('button', { name: 'Rest übertragen' }).click(); await warte(1200);
  const u = modal(p).getByRole('button', { name: 'Auf die SD-Karte übertragen' }); if (await u.count()) await u.click();
  await bis(async () => Object.entries(await dat(p, 'A')).filter(([k, v]) => k.startsWith('07/') && v).length === 4); await warte(2500);
  const f = (await kat(p, 'A')).folders['07'];
  ok(f?.title === 'Neues Album' && f.tracks.length === 4 && f.tracks.every((t) => t.title), 'X4: Nach „Rest übertragen“ hat der Ordner Name und alle Titel', f);
  ok(gleich({ ...vorher, 'tonuino-studio.json': 0 }, { ...(await dat(p, 'B')), 'tonuino-studio.json': 0 }), 'Karte B ist unverändert');
});
await fall('erlaubnis', async (p) => { // X7
  await auf(p); await uebertrage(p, 2); await p.evaluate(() => { __k.perm = 'prompt'; }); await warte(5000);
  const m = modal(p), t = await text(m);
  ok(/Zugriff auf die SD-Karte/.test(t) && !/tonuino-studio\.json|nicht mehr da/.test(t), 'X7: Der Text nennt den fehlenden Zugriff', t.slice(0, 400));
  ok(!/nicht mehr da/.test(await meld(p)), 'X7: auch die Meldung sagt nicht, die SD-Karte sei weg', await meld(p));
  await foto(p, 'erlaubnis');
  const z = p.getByRole('button', { name: /Zugriff erlauben/ }); ok(await z.count(), 'X7: „Zugriff erlauben“ steht im Dialog');
  if (await z.count()) { await p.evaluate(() => { __k.langsam = 0; }); await z.last().click(); ok(await bis(() => m.getByRole('button', { name: 'Rest übertragen' }).count()), 'Danach geht „Rest übertragen“', await text(m)); }
});
await fall('tab-zu', async (p, ctx) => { // X5
  await auf(p); await uebertrage(p, 1); const q = await ctx.newPage(); await q.goto(`${url}leer.html`); await p.close({ runBeforeUnload: false }); await warte(1500);
  await auf(q); await warte(1500);
  const t = await text(q.locator('.app-body'));
  ok(/Übertragung abgebrochen|abgebrochen/.test(t), 'X5: Nach dem Öffnen steht da, dass eine Übertragung abgebrochen ist', t.slice(0, 500)); await foto(q, 'tab-zu');
  const a = q.getByRole('button', { name: 'Aufräumen' }); ok(await a.count(), 'X5: mit Knopf „Aufräumen“');
  if (await a.count()) { await a.first().click(); await warte(1500); await foto(q, 'tab-zu-aufraeumen'); console.log('     ', (await text(modal(q))).slice(0, 300)); }
});

// ---------- Menü bei ungespeicherter Reihenfolge (R3) ----------
await fall('menue', async (p) => {
  await auf(p); await schiebe(p, 5);
  await menue(p, 6, /^Löschen/); await warte(1000);
  ok((await p.locator('.modal').count()) === 1 && /Nicht gespeichert/.test(await text(modal(p))), 'R3: Erst nur die Frage nach der Reihenfolge', (await p.locator('.modal').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').slice(0, 120)));
  ok(ordner(await dat(p, 'A')) === '01 02 03 04 05 06', 'bis dahin ist nichts gelöscht'); await foto(p, 'menue');
  await modal(p).getByRole('button', { name: 'Speichern' }).click().catch(() => 0); await warte(900); const e = p.getByRole('button', { name: 'Endgültig löschen' }); if (await e.count()) await e.click();
  ok(await bis(async () => ordner(await dat(p, 'A')) === '01 02 03 04 05'), 'R3: danach geschieht, was im Menü gewählt war', ordner(await dat(p, 'A')));
  const f = (await kat(p, 'A')).folders['05']; ok(f.tracks.find((t) => t.file.startsWith('001'))?.title === 'Elch Teil 2', 'und die Reihenfolge ist gespeichert', f.tracks.map((t) => t.title));
  await warte(1500); await schiebe(p, 1); await menue(p, 2, /^(Name ändern|Umbenennen)/); await warte(900); await modal(p).getByRole('button', { name: 'Verwerfen' }).click(); await warte(1200);
  ok(await p.evaluate(() => document.activeElement?.value === 'Bär'), 'R3: „Name ändern“ springt nach der Antwort ins Feld', await p.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.value}`));
});

// ---------- Löschen und zurückholen (B3, B5) ----------
await fall('zurueckholen', async (p) => {
  await auf(p); const vorher = await dat(p, 'A'), vk = await kat(p, 'A');
  await kachel(p, 2).click(); await warte(700); await menue(p, 2, /^Löschen/); await warte(300);
  ok(!(await p.getByRole('button', { name: 'Endgültig löschen' }).count()), 'B5: Löschen fragt nicht mehr „endgültig“', await text(modal(p)));
  ok(await meldBis(p, /„Bär“ gelöscht.*Rückgängig/), 'Die Meldung hat „Rückgängig“', await meld(p)); await foto(p, 'geloescht');
  ok(ordner(await dat(p, 'A')) === '01 03 04 05 06' && !(await kat(p, 'A')).folders['02'] && !(await kachel(p, 2).count()), 'Ordner 02 ist weg');
  await p.locator('.toast-adw').getByRole('button', { name: 'Rückgängig' }).click();
  ok(await meldBis(p, /„Bär“ zurückgeholt/), 'Rückgängig holt ihn zurück', await meld(p));
  const n = await dat(p, 'A'), nk = await kat(p, 'A');
  ok(gleich(n, { ...vorher, 'tonuino-studio.json': n['tonuino-studio.json'] }) && nk.folders['02'].tracks.map((t) => t.title + t.size).join() === vk.folders['02'].tracks.map((t) => t.title + t.size).join() && nk.folders['02'].title === 'Bär', 'mit allen Dateien, Namen und derselben Nummer', nk.folders['02']);
  await warte(800); await menue(p, 2, /^Löschen/); ok(await bis(async () => ordner(await dat(p, 'A')) === '01 03 04 05 06', 8000) && await bis(async () => !(await p.locator('.modal').count()), 8000), 'und lässt sich gleich noch einmal löschen', await text(modal(p)));
  await p.locator('.toast-adw').getByRole('button', { name: 'Rückgängig' }).click(); await bis(async () => ordner(await dat(p, 'A')) === '01 02 03 04 05 06', 8000);
  // Ein Titel.
  await warte(800); await kachel(p, 3).click(); await warte(900); await p.locator('.split-sidebar .titel-zeile').nth(1).click(); await p.keyboard.press('Delete'); await warte(500);
  ok(!/nicht rückgängig|Endgültig/.test(await text(p.locator('.fach-leiste'))), 'Titel löschen: die Leiste sagt nicht mehr „endgültig“', await text(p.locator('.fach-leiste'))); await foto(p, 'titel-vorgemerkt');
  await p.locator('.fach-leiste').getByRole('button', { name: 'Löschen' }).click();
  ok(await meldBis(p, /Teil 2“ gelöscht.*Rückgängig/), 'Titel gelöscht, mit „Rückgängig“', await meld(p));
  ok((await kat(p, 'A')).folders['03'].tracks.length === 2, 'der Ordner hat zwei Titel');
  await p.reload(); await p.locator('.shelf-card').first().waitFor(); await warte(2500);
  await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await warte(300); await foto(p, 'boxmenue');
  await p.getByRole('menuitem', { name: 'Gelöschtes zurückholen …' }).click(); await warte(600); await foto(p, 'zurueckholen');
  ok(/Chamäleon Teil 2/.test(await text(modal(p))), 'Nach dem Neuladen steht er unter „Gelöschtes zurückholen …“', await text(modal(p)));
  await modal(p).getByRole('button', { name: 'Zurückholen' }).click(); await meldBis(p, /zurückgeholt/); await warte(1500);
  const f = (await kat(p, 'A')).folders['03'];
  ok(gleich({ ...(await dat(p, 'A')), 'tonuino-studio.json': 0 }, { ...vorher, 'tonuino-studio.json': 0 }) && f.tracks.map((t) => t.title).join() === 'Chamäleon Teil 1,Chamäleon Teil 2,Chamäleon Teil 3', 'Der Titel ist an seiner alten Stelle', f.tracks);
  ok(await bis(async () => !(await p.locator('.modal').count()), 4000), 'Ist nichts mehr da, geht der Dialog zu');
});
await fall('zurueckholen-handy', async (p) => {
  await auf(p); await kachel(p, 2).click(); await warte(900);
  await p.getByRole('button', { name: 'Mehr für diesen Ordner' }).click(); await warte(300); await p.getByRole('menuitem', { name: 'Ordner löschen' }).click();
  ok(await meldBis(p, /„Bär“ gelöscht.*Rückgängig/), 'Handy: gelöscht, mit „Rückgängig“', await meld(p)); await warte(400); await foto(p, 'geloescht-390x844');
  await p.locator('.toast-adw').getByRole('button', { name: 'Schließen' }).click().catch(() => 0);
  await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await warte(400); await p.getByRole('menuitem', { name: 'Gelöschtes zurückholen …' }).click(); await warte(700); await foto(p, 'zurueckholen-390x844');
  await modal(p).getByRole('button', { name: 'Zurückholen' }).click(); ok(await meldBis(p, /zurückgeholt/), 'Handy: zurückgeholt', await meld(p));
  ok(await bis(async () => ordner(await dat(p, 'A')) === '01 02 03 04 05 06', 6000), 'Handy: Ordner 02 ist wieder da');
}, { opts: { viewport: { width: 390, height: 844 } } });
await fall('loeschen-langsam', async (p) => {
  await auf(p); await p.evaluate(() => { __k.lesen = 500; });
  await menue(p, 2, /^Löschen/); await warte(1300); await foto(p, 'loeschen-kopie'); const m = modal(p);
  ok(/Kopie zum Zurückholen/.test(await text(m)), 'Dauert die Kopie, steht da, wie weit sie ist', await text(m));
  await m.getByRole('button', { name: 'Anhalten' }).click().catch(() => 0);
  ok(await meldBis(p, /Nichts gelöscht/), 'Anhalten löscht nichts', await meld(p)); ok(ordner(await dat(p, 'A')) === '01 02 03 04 05 06', 'alle Ordner sind noch da');
  await warte(600); await p.evaluate(() => { __k.lesen = 0; __k.langsam = 1500; });
  await menue(p, 1, /^Löschen/); await bis(async () => !Object.keys(await dat(p, 'A')).some((n) => n.startsWith('01/')), 9000);
  const t0 = Date.now(); await bis(async () => !(await kachel(p, 1).count()) || /Ordner 01/.test(await text(kachel(p, 1))), 15000);
  ok(!(await kachel(p, 1).count()), 'B3: der gelöschte Ordner verschwindet gleich, ohne „Ordner 01“', `${Date.now() - t0} ms, ${await text(kachel(p, 1))}`);
});
await fall('kein-platz', async (p) => {
  await auf(p); await menue(p, 2, /^Löschen/); await warte(800);
  ok(/endgültig löschen\?/.test(await text(modal(p))) && /nicht genug Platz/.test(await text(modal(p))), 'Ohne Platz im Browser: Rückfrage mit dem Grund', await text(modal(p))); await foto(p, 'kein-platz');
  await modal(p).getByRole('button', { name: 'Endgültig löschen' }).click(); ok(await meldBis(p, /„Bär“ gelöscht/), 'und löscht dann', await meld(p)); ok(!/Rückgängig/.test(await meld(p)), 'ohne „Rückgängig“');
}, { vorab: () => { StorageManager.prototype.estimate = async () => ({ quota: 1e8, usage: 9e7 }); } });

// ---------- Speicher gesperrt (X8) ----------
await fall('speicher-gesperrt', async (p) => {
  await p.goto(`${url}bootstrap.html`); await warte(3500); await p.getByRole('button', { name: /SD-Karte auswählen|SD-Karte öffnen|SD-Karte wählen/ }).first().click();
  ok(await bis(() => p.locator('.shelf-card').count()), 'X8: Die SD-Karte geht auch ohne Browser-Speicher auf', (await text(p.locator('body'))).slice(0, 200)); await warte(1500);
  ok(!/mutation|database|InvalidState|quota/i.test(await text(p.locator('body'))), 'X8: kein englischer Fehlertext', await meld(p));
}, { vorab: () => { const o = IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a) { if (location.pathname.endsWith('leer.html')) return o.apply(this, a); throw new DOMException('A mutation operation was attempted on a database that did not allow mutations.', 'InvalidStateError'); }; } });

// ---------- Cover (N14, N4) ----------
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const CORS = { 'access-control-allow-origin': '*' };
const itunes = (r) => {
  const u = r.request().url();
  if (/itunes\.apple\.com\/search/.test(u)) return r.fulfill({ headers: CORS, json: { resultCount: 2, results: [{ collectionId: 1, collectionType: 'Album', collectionName: 'Fuchs', artistName: 'Fuchsbande', artworkUrl100: 'https://bild.test/a/100x100bb.jpg', trackCount: 3 }, { collectionId: 2, collectionType: 'Album', collectionName: 'Fuchs und Hase', artistName: 'Andere', artworkUrl100: 'https://bild.test/b/100x100bb.jpg', trackCount: 3 }] } });
  if (/bild\.test/.test(u)) return r.fulfill({ headers: CORS, contentType: 'image/png', body: png });
  return r.abort();
};
await fall('cover-schalter', async (p) => {
  await auf(p); await menue(p, 6, 'Cover ändern …'); const m = modal(p);
  const treffer = m.locator('button:has(img)'); if (!(await bis(() => treffer.count()))) { ok(false, 'Treffer', await text(m)); return; }
  const schalter = m.getByRole('switch', { name: /Name und Interpret/ }), nimm = async (name) => { await m.locator('button:has(img)').filter({ hasText: name }).first().click(); await warte(900); return schalter.isChecked(); };
  ok(await nimm(/Fuchsbande/), 'N14: Gleicher Name, der Interpret fehlt im Ordner: der Schalter ist an');
  ok(!(await nimm(/Hase/)), 'N14: Der nächste Treffer heißt anders: der Schalter ist wieder aus');
  await foto(p, 'cover-schalter');
  await schalter.click(); await nimm(/Fuchsbande/); ok(await nimm(/Hase/), 'N14: Von Hand eingeschaltet bleibt er an');
}, { netz: itunes });
await fall('kein-dienst', async (p) => {
  await auf(p); await menue(p, 2, 'Cover ändern …'); const m = modal(p); await bis(async () => /geantwortet|geklappt/i.test(await text(m)), 15000);
  ok(/Kein Cover-Dienst hat geantwortet\./.test(await text(m)), 'N4: Es steht da, dass niemand geantwortet hat', await text(m)); await foto(p, 'kein-dienst');
});

console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
s.closeAllConnections(); s.close();
process.exitCode = fehler ? 1 : 0;
