// Klick-Test 23.12.2026, Paket „daten“: Zielkarte beim Kopieren getauscht (daten 1), SD-Karten ohne Namensliste (2), offenes
// Rechtsklick-Menü (3), unterbrochene Änderung (6), Umziehen (7), „Neu einlesen“ fragt (regal 1), „Noch zu tun“ (4, 5), Kopieren ohne
// Wahl (14). Im FERTIGEN Bau. Wie klick-kartenwechsel.mjs: erfundene SD-Karten im Speicher des Browsers; window.__k.stecke('B')
// steckt um, __k.stecke('W', 'ziel') im zweiten Kartenleser.
//   DIST=/tmp/bs-x BILDER=/tmp/bilder node scripts/bs/klick-2312-daten.mjs [Fall …]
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
  const stecker = (platz) => localStorage.getItem(platz) ?? 'A';
  k.stecke = (x, platz = 'stecker') => localStorage.setItem(platz, x);
  const weg = () => new DOMException('A requested file or directory could not be found at the time an operation was processed.', 'NotFoundError');
  k.wurzel = async (x) => orig.gd.call(await navigator.storage.getDirectory(), x);
  const PLATZ = { 'SD-KARTE': 'stecker', ZIEL: 'ziel' };
  const istKarte = (h) => h.name in PLATZ;
  async function echt(h) {
    if (k.perm !== 'granted' && (istKarte(h) || woher.has(h))) throw new DOMException('The request is not allowed by the user agent or the platform in the current context.', 'NotAllowedError');
    if (istKarte(h)) { const x = stecker(PLATZ[h.name]); if (!x) throw weg(); return { h: await k.wurzel(x), s: x, p: PLATZ[h.name] }; }
    const w = woher.get(h);
    if (w && w.s !== stecker(w.p)) throw weg();
    return { h, s: w?.s, p: w?.p };
  }
  const merke = (h, e) => { if (e.s) woher.set(h, { s: e.s, p: e.p }); return h; };
  D.getDirectoryHandle = async function (n, o) { const e = await echt(this); return merke(await orig.gd.call(e.h, n, o), e); };
  D.getFileHandle = async function (n, o) { const e = await echt(this); return merke(await orig.gf.call(e.h, n, o), e); };
  D.removeEntry = async function (n, o) { const e = await echt(this); if (e.s) { if (k.langsam) await new Promise((r) => setTimeout(r, k.langsam)); k.log.push(`rm ${e.s}/${n}`); } return orig.rm.call(e.h, n, o); };
  D.entries = async function* () { const e = await echt(this); for await (const [n, h] of orig.en.call(e.h)) yield [n, merke(h, e)]; };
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
  const res = D.resolve;
  D.resolve = async function (o) { return istKarte(this) && istKarte(o) && this.name !== o.name ? null : res.call(this, o); };
  FileSystemHandle.prototype.queryPermission = async function () { return istKarte(this) ? k.perm : 'granted'; };
  FileSystemHandle.prototype.requestPermission = async function () { if (istKarte(this)) k.perm = 'granted'; return 'granted'; };
  const ORT = { 'tonuino-import': 'IMPORT', 'tonuino-copy': 'ZIEL', 'tonuino-backup': 'SICHERUNG' };
  window.showDirectoryPicker = async (o) => orig.gd.call(await navigator.storage.getDirectory(), ORT[o?.id] ?? 'SD-KARTE', { create: true });
  k.dateien = async (x) => {
    const out = {};
    const geh = async (h, p) => { for await (const [n, c] of orig.en.call(h)) { if (c.kind === 'directory') await geh(c, `${p}${n}/`).catch(() => 0); else { const d = await orig.file.call(c).catch(() => null); if (d) out[p + n] = d.size; } } };
    await geh(await k.wurzel(x), '');
    return out;
  };
  k.lies = async (x, n) => (await orig.file.call(await orig.gf.call(await k.wurzel(x), n))).text();
  /** Eine Datei auf einer Karte schreiben, löschen (null) oder umbenennen, an der App vorbei. */
  k.setze = async (x, pfad, daten, neu) => {
    const teile = pfad.split('/'), n = teile.pop();
    let d = await k.wurzel(x);
    for (const t of teile) d = await orig.gd.call(d, t, { create: true });
    if (neu) return orig.mv.call(await orig.gf.call(d, n), neu);
    if (daten === null) return orig.rm.call(d, n, { recursive: true });
    if (!n) return;
    const f = await orig.cw.call(await orig.gf.call(d, n, { create: true })); await f.write(daten); await f.close();
  };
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
        const b = mp3(40 + 10 * i + t + ({ A: 0, B: 5, IMPORT: 200, X: 300, W: 500 })[x]), file = `${String(t).padStart(3, '0')}${name ? '' : ` Lied ${t}`}.mp3`;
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
const schiebe = async (p, nr) => { await kachel(p, nr).click(); await warte(800); await p.locator('.split-sidebar .titel-zeile').first().click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Nach unten' }).click(); await warte(400); };

const ohneListe = async (p, ...karten) => { for (const x of karten) await p.evaluate((x) => __k.setze(x, 'tonuino-studio.json', null), x); };
const liste = (d) => ({ ...d, 'tonuino-studio.json': 0 });
const zurueck = (p) => p.evaluate(() => window.dispatchEvent(new Event('focus')));
const werkstatt = async (p, name) => { await p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(600); await p.locator('.app-body').getByText('Sichern und umziehen', { exact: true }).click(); await warte(800); await p.getByText(name).click(); await modal(p).waitFor(); await warte(500); };
const knopf = (p, name) => modal(p).getByRole('button', { name });
const leiste = (p) => p.locator('.split-sidebar').first();
const zuTun = async (p) => { await p.getByRole('button', { name: /noch zu tun/ }).click(); await warte(700); };

// ---------- Kopieren: die Zielkarte wird getauscht (daten 1, regal 14) ----------
const ziele = (p) => p.evaluate(async () => {
  await __k.lege('X', 'Karte X', ['Xylophon', 'Yak'], 2);
  await __k.lege('W', 'Karte W', ['Wal', 'Wolf', 'Wiesel'], 2);
  __k.stecke('X', 'ziel');
});
const bisPlan = async (p) => { await werkstatt(p, 'Auf eine andere SD-Karte kopieren'); await knopf(p, 'Weiter').click(); await knopf(p, 'Andere SD-Karte wählen').click(); await p.getByRole('heading', { name: 'Schon belegt' }).waitFor(); };
await fall('kopieren-tausch', async (p) => {
  await ziele(p); await auf(p); await bisPlan(p);
  ok(await knopf(p, 'Auf „Karte X“ kopieren').count() === 1, 'Der Knopf nennt die Box, auf die kopiert wird', await modal(p).getByRole('button').allInnerTexts()); await foto(p, 'kopieren-plan');
  const vorher = await dat(p, 'W'), k = await kat(p, 'W');
  await p.evaluate(() => __k.stecke('W', 'ziel')); await warte(1500);
  await knopf(p, /kopieren$/i).click();
  ok(await bis(async () => /andere SD-Karte|inzwischen geändert/.test(await text(modal(p).locator('.alert-danger')))), 'daten 1: Ziel getauscht, es steht da', (await text(modal(p))).slice(0, 500));
  ok(gleich(await dat(p, 'W'), vorher) && JSON.stringify(await kat(p, 'W')) === JSON.stringify(k), 'und die andere SD-Karte ist unberührt', (await kat(p, 'W')).name);
  ok(await knopf(p, 'Auf „Karte W“ kopieren').count() === 1 && /Wiesel|Wolf/.test(await text(modal(p))), 'Der Plan gilt jetzt für sie', await text(modal(p))); await foto(p, 'kopieren-neuer-plan');
  await knopf(p, 'Auf „Karte W“ kopieren').click();
  ok(await bis(async () => /Fertig/.test(await text(modal(p))), 20000), 'und Kopieren geht', await text(modal(p)));
  const n = await kat(p, 'W');
  ok(n.id === 'karte-w' && n.folders['01'].title === 'Wal' && n.folders['03'].title === 'Wiesel' && n.folders['04'].title === 'Dachs', 'Namen beider SD-Karten stimmen', Object.values(n.folders).map((f) => f.title));
  ok((await kat(p, 'X')).name === 'Karte X' && ordner(await dat(p, 'X')) === '01 02', 'Die erste Zielkarte ist unverändert');
});
await fall('kopieren-ohne-liste', async (p) => {
  await ziele(p); await p.evaluate(() => __k.lege('W', 'Karte W', ['Wal', 'Wolf'], 2)); await ohneListe(p, 'X', 'W');
  await auf(p); await bisPlan(p); const vorher = await dat(p, 'W');
  ok(await knopf(p, 'Kopieren').count() === 1, 'Ohne Namen heißt der Knopf „Kopieren“');
  await modal(p).getByRole('radio', { name: 'Ersetzen' }).first().click(); await p.evaluate(() => __k.stecke('W', 'ziel')); await warte(1500);
  await knopf(p, 'Weiter').click(); await warte(500); await knopf(p, 'Ersetzen und kopieren').click();
  ok(await bis(async () => (await modal(p).locator('.alert-danger').count()) > 0), 'daten 1: auch ohne Namensliste fällt der Tausch auf', await text(modal(p)));
  ok(gleich(await dat(p, 'W'), vorher), 'und nichts ist ersetzt', await dat(p, 'W'));
});
await fall('kopieren-mittendrin', async (p) => {
  await ziele(p); await auf(p); await bisPlan(p);
  const vorher = await dat(p, 'W'), k = await kat(p, 'W');
  await p.evaluate(() => { __k.langsam = 500; }); await knopf(p, /kopieren$/i).click();
  await bis(async () => (await p.evaluate(() => __k.log)).filter((x) => x.startsWith('wr X/')).length >= 3);
  await p.evaluate(() => __k.stecke('W', 'ziel'));
  ok(await bis(async () => (await modal(p).locator('.alert-danger').count()) > 0, 15000), 'daten 1: Tausch mitten im Kopieren hält an', await text(modal(p)));
  await p.evaluate(() => { __k.langsam = 0; }); await warte(1500);
  ok(gleich(await dat(p, 'W'), vorher) && JSON.stringify(await kat(p, 'W')) === JSON.stringify(k), 'und die andere SD-Karte ist unberührt', Object.keys(await dat(p, 'W')));
});
await fall('kopieren-nichts', async (p) => {
  await p.evaluate(() => __k.setze('A', 'mp3', null)); await auf(p); await werkstatt(p, 'Auf eine andere SD-Karte kopieren');
  await knopf(p, 'Keinen').click(); await warte(200);
  ok(await knopf(p, 'Weiter').isDisabled(), 'regal 14: Ohne Ordner und ohne Ansagen geht es nicht weiter');
});

// ---------- SD-Karten ohne Namensliste (daten 2) ----------
const zwilling = async (p, namen = ['Kiwi', 'Limette', 'Mango', 'Nuss', 'Orange', 'Pflaume']) => { await p.evaluate((n) => __k.lege('B', 'Karte B', n, 3), namen); await ohneListe(p, 'A', 'B'); };
await fall('ohne-liste', async (p) => {
  await zwilling(p); await auf(p); const vorher = await dat(p, 'B');
  await p.evaluate(() => __k.stecke('B')); await loesche(p, 2); await warte(3000);
  ok(gleich(liste(await dat(p, 'B')), liste(vorher)), 'daten 2: Löschen rührt die andere SD-Karte mit denselben Nummern nicht an', ordner(await dat(p, 'B')));
  ok(ordner(await dat(p, 'A')) === '01 02 03 04 05 06', 'Karte A ist unverändert'); console.log('     Meldung:', await meld(p)); await foto(p, 'ohne-liste');
  await kachel(p, 2).waitFor(); await loesche(p, 2);
  ok(await bis(async () => ordner(await dat(p, 'B')) === '01 03 04 05 06'), 'Danach geht Löschen auf der, die steckt', ordner(await dat(p, 'B')));
});
await fall('ohne-liste-name', async (p) => {
  await zwilling(p); await auf(p);
  await menue(p, 1, 'Name ändern'); await warte(900); await p.keyboard.press('Control+A'); await p.keyboard.type('VON A');
  // Umstecken dauert; nach einer Sekunde ohne Zugriff sieht die App nach (cardgate.ts).
  await p.evaluate(() => __k.stecke('B')); await warte(1200); await p.keyboard.press('Enter'); await warte(3000);
  ok(!('tonuino-studio.json' in (await dat(p, 'B'))), 'daten 2: Name ändern schreibt keine Liste von A auf B'); console.log('     Meldung:', await meld(p));
});
await fall('ohne-liste-gleiches-album', async (p) => {
  await zwilling(p); await auf(p); const s1 = await dat(p, 'A');
  // Ordner 01 ist auf beiden derselbe.
  await p.evaluate(async (g) => { for (const [n, s] of Object.entries(g)) if (n.startsWith('01/')) await __k.setze('B', n, new Uint8Array(s)); }, s1);
  await p.evaluate(() => __k.stecke('B')); await loesche(p, 2); await warte(3000);
  ok(ordner(await dat(p, 'B')) === '01 02 03 04 05 06', 'daten 2: auch wenn ein Album auf beiden ist, wird nichts gelöscht', ordner(await dat(p, 'B'))); console.log('     Meldung:', await meld(p));
});
await fall('ohne-liste-eigene', async (p) => {
  // Eine einzige SD-Karte mit einem Ordner: alles, was die App selbst ändert, macht sie nicht fremd.
  await p.evaluate(() => __k.lege('A', 'Karte A', ['Aal'], 3)); await ohneListe(p, 'A'); await auf(p); await p.evaluate(() => { window.__weg = 0; new MutationObserver(() => { if (!document.querySelector('.shelf-card')) window.__weg++; }).observe(document.body, { subtree: true, childList: true }); });
  await kachel(p, 1).click(); await warte(800); await leiste(p).locator('.titel-zeile').first().click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Nach unten' }).click(); await warte(300);
  await leiste(p).getByRole('button', { name: 'Speichern' }).click(); ok(await meldBis(p, /gespeichert/), 'Reihenfolge gespeichert', await meld(p)); await warte(3500); await zurueck(p); await warte(3000);
  await leiste(p).locator('.titel-zeile').first().click(); await p.keyboard.press('Delete'); await warte(300); await leiste(p).getByRole('button', { name: /öschen/ }).last().click(); await warte(3500); await zurueck(p); await warte(1500);
  const n = Object.keys(await dat(p, 'A')).filter((x) => x.startsWith('01/')).length;
  ok(n === 2, 'Titel gelöscht', await dat(p, 'A')); await loesche(p, 1); ok(await bis(async () => ordner(await dat(p, 'A')) === ''), 'Ordner gelöscht', ordner(await dat(p, 'A')));
  ok(!/andere SD-Karte|inzwischen/.test(await meld(p)), 'daten 2: ohne Meldung von einer anderen SD-Karte', await meld(p));
});

// ---------- Rechtsklick-Menü bleibt nicht stehen (daten 3) ----------
const tausche = async (p) => { await kachel(p, 2).click(); await warte(800); await p.getByRole('button', { name: 'Mehr für diesen Ordner' }).click(); await p.getByRole('menuitem', { name: 'Nummer ändern oder tauschen …' }).click(); await warte(700); const m = modal(p); await m.locator('select').selectOption({ index: 1 }); await warte(300); await m.getByRole('button', { name: /tauschen|geben/ }).last().click(); await bis(async () => (await kat(p, 'A')).folders['02'].title !== 'Bär' && !(await p.locator('.modal').count()), 20000); await warte(1000); };
await fall('menue-tabs', async (p, ctx) => {
  await auf(p); const q = await ctx.newPage(); await auf(q);
  const punkt = q.getByRole('menuitem', { name: /^Löschen/ });
  await kachel(q, 2).click({ button: 'right' }); await punkt.waitFor();
  await p.bringToFront(); await tausche(p); await q.bringToFront(); await zurueck(q);
  ok(await bis(async () => /Chamäleon/.test(await text(kachel(q, 2)))), 'Tab 2 zeigt den Tausch');
  ok(!(await punkt.count()), 'daten 3: Das Menü von vorher ist zu');
  await kachel(q, 2).click({ button: 'right' }); await punkt.waitFor(); await warte(6000); ok(await punkt.count(), 'Ein neues Menü bleibt offen, solange sich nichts ändert');
  await q.evaluate(() => window.dispatchEvent(new Event('blur'))); await warte(200); ok(!(await punkt.count()), 'daten 3: Verliert das Fenster den Fokus, geht es zu');
});
await fall('menue-frage', async (p, ctx) => {
  // Im offenen Ordner 05 ist etwas ungespeichert: Während gefragt wird, tauscht der andere Tab die Nummern.
  await auf(p); const q = await ctx.newPage(); await auf(q);
  await kachel(q, 5).click(); await warte(800); await leiste(q).locator('.titel-zeile').first().click({ button: 'right' }); await q.getByRole('menuitem', { name: 'Nach unten' }).click(); await warte(300);
  await menue(q, 2, /^Löschen/); await modal(q).getByRole('button', { name: 'Verwerfen' }).waitFor();
  await p.bringToFront(); await tausche(p); await q.bringToFront(); await zurueck(q); await bis(async () => /Chamäleon/.test(await text(kachel(q, 2))));
  await modal(q).getByRole('button', { name: 'Verwerfen' }).click(); await warte(3000);
  ok(ordner(await dat(q, 'A')) === '01 02 03 04 05 06', 'daten 3: „Löschen“ trifft nicht den Ordner, der jetzt die Nummer hat', ordner(await dat(q, 'A')));
  ok(/Ordner 02 hat sich geändert/.test(await meld(q)), 'und sagt, warum', await meld(q));
});

// ---------- Unterbrochene Änderung (daten 6) ----------
await fall('unterbrochen', async (p) => {
  await auf(p); await kachel(p, 3).click(); await warte(800); await leiste(p).locator('.titel-zeile').first().click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Nach unten' }).click(); await warte(300);
  await p.evaluate(() => { const alt = FileSystemFileHandle.prototype.move; let n = 0; FileSystemFileHandle.prototype.move = async function (...a) { if (++n > 4) throw new DOMException('kaputt gemacht', 'UnknownError'); return alt.apply(this, a); }; window.__heil = () => { FileSystemFileHandle.prototype.move = alt; }; });
  await leiste(p).getByRole('button', { name: 'Speichern' }).click(); await warte(4000); await p.evaluate(() => __heil());
  if (await p.locator('.modal').count()) await p.keyboard.press('Escape'); await warte(500);
  await leiste(p).getByRole('button', { name: 'Schließen' }).click().catch(() => 0); await warte(500); await zuTun(p);
  const t = await text(leiste(p)); await foto(p, 'unterbrochen');
  ok(/Eine Änderung wurde unterbrochen/.test(t) && !/Chamäleon|nicht mehr da/.test(t), 'daten 6: Es steht nur da, dass eine Änderung unterbrochen ist', t);
});

// ---------- Umziehen: die Zielkarte wird von selbst neu geprüft (daten 7) ----------
await fall('umziehen', async (p) => {
  await p.evaluate(async () => { const r = await navigator.storage.getDirectory(); await r.getDirectoryHandle('C', { create: true }); });
  await auf(p); await werkstatt(p, 'Auf eine neue SD-Karte umziehen');
  await bis(() => knopf(p, 'Weiter').isEnabled()); await knopf(p, 'Weiter').click(); await knopf(p, 'Ordner auswählen und sichern').click(); await knopf(p, 'SD-Karte auswählen').waitFor({ timeout: 30000 });
  await p.evaluate(() => __k.stecke('C')); await warte(2500); await knopf(p, 'SD-Karte auswählen').click(); await knopf(p, 'Zurückspielen').waitFor();
  const vorher = await dat(p, 'B');
  await p.evaluate(() => { __k.langsam = 400; }); await knopf(p, 'Zurückspielen').click(); await warte(2500);
  await p.evaluate(() => __k.stecke('B')); await modal(p).locator('.alert-danger').waitFor({ timeout: 15000 });
  await p.evaluate(() => { __k.langsam = 0; }); await bis(async () => !(await knopf(p, /urückspielen/).count()), 9000);
  ok(await modal(p).locator('.alert-danger').count() === 1 && !(await knopf(p, /urückspielen/).count()), 'Mit der falschen SD-Karte steht der Fehler da, zurückspielen geht nicht', await text(modal(p))); await foto(p, 'umziehen-falsch');
  await p.evaluate(() => __k.stecke('C'));
  ok(await bis(() => knopf(p, 'Weiter zurückspielen').count(), 12000), 'daten 7: Steckt die richtige wieder, geht es ohne neue Auswahl weiter', await text(modal(p)));
  ok(!(await modal(p).locator('.alert-danger').count()), 'und der alte Fehler ist weg', await text(modal(p).locator('.alert-danger'))); await foto(p, 'umziehen-wieder');
  await knopf(p, 'Weiter zurückspielen').click(); ok(await bis(async () => /Neue SD-Karte bereit/.test(await text(modal(p))), 30000), 'Zurückgespielt', await text(modal(p)));
  ok(gleich(liste(await dat(p, 'C')), liste(await dat(p, 'A'))) && gleich(await dat(p, 'B'), vorher), 'Alles ist auf der richtigen, nichts auf der falschen');
});

// ---------- „Neu einlesen“ und „Andere SD-Karte …“ fragen (regal 1) ----------
await fall('einlesen-fragt', async (p) => {
  await auf(p);
  const box = async (name) => { await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await warte(300); await p.getByRole('menuitem', { name }).click(); await warte(1500); };
  const erster = () => text(leiste(p).locator('.titel-zeile').first());
  const verschiebe = async () => { if (!(await leiste(p).locator('.titel-zeile').count())) { await kachel(p, 3).click(); await warte(800); } await leiste(p).locator('.titel-zeile').first().click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Nach unten' }).click(); await warte(300); };
  for (const name of ['Neu einlesen', 'Andere SD-Karte …']) {
    await verschiebe(); const e = await erster(); await box(name);
    ok(/Nicht gespeichert/.test(await text(modal(p))), `regal 1: „${name}“ fragt bei ungespeicherter Reihenfolge`, await text(modal(p)));
    await p.keyboard.press('Escape'); await warte(600); ok((await erster()) === e && await leiste(p).getByRole('button', { name: 'Speichern' }).count(), 'Abbrechen lässt alles, wie es war', await erster());
    await box(name); await modal(p).getByRole('button', { name: 'Speichern' }).click(); await bis(async () => /gespeichert/.test(await meld(p))); await warte(2500);
    ok((await kat(p, 'A')).folders['03'].tracks[0].title === e.replace(/ \d\d\d.*$/, ''), 'Speichern speichert erst und liest dann', [(await kat(p, 'A')).folders['03'].tracks[0].title, e]);
  }
});

// ---------- „Noch zu tun“ (regal 4, 5) ----------
await fall('zu-tun', async (p) => {
  await p.evaluate(async () => { await __k.setze('A', '07/001.mp3', new Uint8Array(417 * 60)); await __k.setze('A', '08/', ''); await __k.setze('A', '02/001.mp3', '', 'lied.mp3'); });
  await auf(p); const vorher = await dat(p, 'A'); await zuTun(p); const t = await text(leiste(p)); await foto(p, 'zu-tun');
  ok(/Ordner 08 Ist leer/.test(t) && /Ordner 07 Mit einem anderen Programm kopiert/.test(t), 'regal 4: Der leere Ordner heißt leer', t);
  await leiste(p).getByText('Ordner 08').click(); await modal(p).waitFor(); await warte(500);
  ok(/leere Ordner 08 wird gelöscht/.test(await text(modal(p))), 'und führt zur Reparatur', await text(modal(p))); await modal(p).locator('.modal-footer .btn-primary').click(); await warte(2500); if (await p.locator('.modal').count()) await p.keyboard.press('Escape');
  ok(ordner(await dat(p, 'A')) === '01 02 03 04 05 06 07' && !(await p.evaluate(async () => { const r = []; for await (const n of (await __k.wurzel('A')).keys()) r.push(n); return r; })).includes('08'), 'Ordner 08 ist weg'); await warte(500);
  await leiste(p).getByText('Ordner 07').click(); await warte(900); await foto(p, 'ohne-namen');
  ok(/Mit einem anderen Programm kopiert Noch ohne Namen/.test(await text(leiste(p))), 'regal 4: Im Ordner steht, was fehlt', (await text(leiste(p))).slice(0, 300));
  await leiste(p).getByRole('button', { name: 'Name eintragen' }).click(); await warte(500); await p.keyboard.type('Ziege'); await p.keyboard.press('Enter'); await warte(1500);
  ok((await kat(p, 'A')).folders['07']?.title === 'Ziege' && !/Noch ohne Namen/.test(await text(leiste(p))), '„Name eintragen“ springt ins Feld, danach ist der Kasten weg', await text(leiste(p)));
  // Der Titel ohne Nummer: im Ordner zu sehen, aus der Liste gleich zur Reparatur, zurück an seine alte Stelle.
  await kachel(p, 2).click(); await warte(900); await foto(p, 'ohne-nummer');
  ok(/lied\.mp3 ohne Nummer/.test(await text(leiste(p))) && !(await leiste(p).getByRole('button', { name: 'Lücken schließen' }).count()), 'regal 5: Die Datei ohne Nummer steht im Ordner, erst Nummern, dann Lücken', await text(leiste(p)));
  await leiste(p).getByRole('button', { name: 'Schließen' }).click(); await warte(500); await zuTun(p);
  await leiste(p).getByText(/Audiodateien ohne Nummer/).click(); await modal(p).waitFor(); await warte(400);
  ok(/lied\.mp3 → 001\.mp3/.test(await text(modal(p))), 'regal 5: Die Zeile öffnet die Reparatur, mit der alten Stelle', await text(modal(p))); await foto(p, 'ohne-nummer-reparatur');
  await modal(p).locator('.modal-footer .btn-primary').click(); await warte(3000);
  const n = await dat(p, 'A'), k = (await kat(p, 'A')).folders['02'];
  ok(n['02/001.mp3'] === vorher['02/lied.mp3'] && k.tracks.length === 3 && k.tracks[0].title === 'Bär Teil 1', 'Datei und Name sind wieder an ihrer Stelle', [n, k.tracks]);
});

console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
s.closeAllConnections(); s.close();
process.exitCode = fehler ? 1 : 0;
