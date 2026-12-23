// Schlussprüfung der Web-Version vom 23.12.2026, Befunde 1 bis 10, im FERTIGEN Bau.
// Zwei erfundene SD-Karten A (6 Ordner) und B (2 Ordner) wie in klick-kartenwechsel.mjs; window.__k.stecke('B') steckt um.
//   DIST=/tmp/bs-x BILDER=/tmp/bilder node scripts/bs/klick-schluss-2312.mjs [Fall …]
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
const waehleOrdner = async (p) => { await p.getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await warte(700); const m = modal(p); await m.getByRole('button', { name: /Ordner auswählen/ }).click(); await m.getByRole('button', { name: 'Auf die SD-Karte übertragen' }).waitFor(); await warte(900); return m; };
const uebertrage = async (p, n) => { const m = await waehleOrdner(p); await p.evaluate(() => { __k.langsam = 700; }); await m.getByRole('button', { name: 'Auf die SD-Karte übertragen' }).click(); await bis(async () => Object.entries(await dat(p, 'A')).filter(([k, v]) => k.startsWith('07/') && v > 0).length >= n, 25000); };
const titelInfos = async (p, nr) => { await kachel(p, nr).click(); await warte(900); await p.locator('.split-sidebar .titel-zeile').first().click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Titel-Infos bearbeiten …' }).click(); await warte(1500); };
const nummer = async (p) => (/Nr\. (\d\d)/.exec(await text(modal(p).locator('.modal-body'))) ?? [])[1];
const los = (p) => modal(p).getByRole('button', { name: 'Auf die SD-Karte übertragen' });
const name = (p) => modal(p).locator('.album-felder input').first();

// ---------- 1: der Ordner ist in einem anderen Tab gelöscht ----------
await fall('infos-weg', async (p, ctx) => {
  await auf(p); const q = await ctx.newPage(); await auf(q);
  await titelInfos(q, 2); await modal(q).locator('input').first().fill('TAB2 ARBEIT');
  await p.bringToFront(); await menue(p, 2, /^Löschen/); await meldBis(p, /gelöscht/); await warte(800); const vor = await dat(p, 'A');
  await q.bringToFront(); await q.evaluate(() => window.dispatchEvent(new Event('focus'))); await warte(4000);
  await modal(q).getByRole('button', { name: 'Speichern' }).click();
  ok(await meldBis(q, /Nicht gespeichert: Ordner 02 gibt es auf der SD-Karte nicht mehr/, 6000), '1: „Speichern“ sagt, dass es den Ordner nicht mehr gibt', await meld(q));
  ok(await bis(async () => !(await q.locator('.modal').count()), 3000), '1: und der Dialog geht zu');
  await foto(q, '1-infos-weg'); ok(gleich(vor, await dat(p, 'A')), '1: auf der SD-Karte ist nichts geändert');
});

// ---------- 2: andere SD-Karte bei „Titel hinzufügen“ ----------
await fall('hinzu-wechsel', async (p) => {
  await auf(p); const vorA = await dat(p, 'A'); await waehleOrdner(p); await name(p).fill('MEIN NAME');
  ok(await nummer(p) === '07', '2: auf A ist es Nr. 07', await nummer(p));
  await p.evaluate(() => __k.stecke('')); await bis(async () => /nicht mehr da/.test(await text(modal(p))), 8000); await foto(p, '2-ohne');
  ok(/SD-Karte nicht mehr da.*Auswahl wartet/.test(await text(modal(p))), '2: ohne SD-Karte bleibt der Dialog und sagt es', await text(modal(p)));
  await p.evaluate(() => __k.stecke('B')); await bis(async () => /Karte B/.test(await text(modal(p))), 12000); await warte(500); await foto(p, '2-karte-b');
  ok(/Jetzt steckt eine andere SD-Karte\. Die Auswahl kommt auf „Karte B“/.test(await text(modal(p))), '2: der Grund steht da', (await text(modal(p))).slice(0, 400));
  ok(await nummer(p) === '03', '2: auf B die nächste freie Nummer 03', await nummer(p));
  ok(await name(p).inputValue() === 'MEIN NAME', '2: der getippte Name bleibt');
  await los(p).click(); await bis(async () => (await kat(p, 'B')).folders['03'], 15000); await warte(2500); await foto(p, '2-fertig');
  ok(ordner(await dat(p, 'B')) === '01 02 03' && (await kat(p, 'B')).folders['03']?.title === 'MEIN NAME', '2: B hat 01, 02, 03', ordner(await dat(p, 'B')));
  ok(gleich(vorA, await dat(p, 'A')), '2: A ist unverändert');
});
await fall('hinzu-wechsel-direkt', async (p) => { // ohne Lücke umgesteckt, wie im Befund
  await auf(p); await waehleOrdner(p); await p.evaluate(() => __k.stecke('B')); await bis(async () => /Karte B/.test(await text(modal(p))), 12000); await warte(500);
  ok(/andere SD-Karte/.test(await text(modal(p))) && await nummer(p) === '03', '2: direkt umgesteckt: Grund und Nr. 03', (await text(modal(p))).slice(0, 300));
  await p.keyboard.press('Escape'); await warte(900); if (/Auswahl behalten/.test(await text(modal(p)))) { await modal(p).getByRole('button', { name: 'Behalten' }).click(); await warte(600); }
  await p.evaluate(() => __k.stecke('A')); await bis(() => kachel(p, 6).count(), 9000); await warte(1500);
  await p.getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await warte(1200);
  ok(await nummer(p) === '07', '2: zurück auf A ist es beim Wiederöffnen Nr. 07', (await text(modal(p))).slice(0, 300));
});
await fall('hinzu-gesperrt', async (p) => { // Titel für einen Ordner von A dürfen nicht auf B
  await auf(p); const vorB = await dat(p, 'B');
  await kachel(p, 1).click(); await warte(700); await p.locator('.split-sidebar').getByRole('button', { name: /^Titel hinzufügen|^Hinzufügen/ }).first().click(); await warte(700);
  await modal(p).getByRole('button', { name: /Ordner auswählen/ }).click(); await los(p).waitFor(); await warte(700);
  await p.evaluate(() => __k.stecke('B')); await bis(async () => /Karte A/.test(await text(modal(p))), 12000); await foto(p, '2-gesperrt');
  ok(/Jetzt steckt eine andere SD-Karte\. Die Auswahl gehört zu „Karte A“/.test(await text(modal(p))), '2: Titel für Ordner 01 von A: gesperrt mit Grund', (await text(modal(p))).slice(0, 400));
  ok(await los(p).isDisabled(), '2: „übertragen“ ist zu'); await p.evaluate(() => __k.stecke('A'));
  ok(await bis(() => los(p).isEnabled({ timeout: 300 }).catch(() => false), 12000), '2: zurück auf A geht es wieder');
  ok(gleich(vorB, await dat(p, 'B')), '2: B ist unverändert');
});

// ---------- 3: der Grund stimmt ----------
await fall('grund', async (p) => {
  await auf(p); await menue(p, 2, /^Löschen/); await meldBis(p, /gelöscht/); await p.evaluate(() => __k.stecke('B')); await warte(600);
  await p.locator('.toast-adw').getByRole('button', { name: 'Rückgängig' }).click().catch(() => 0); await meldBis(p, /nicht geklappt/, 6000);
  ok(/andere SD-Karte/.test(await meld(p)) && !/herausgezogen/.test(await meld(p)), '3: „Rückgängig“ nennt die andere SD-Karte', await meld(p)); await foto(p, '3-rueckgaengig');
});
await fall('grund-name', async (p) => {
  await auf(p); await warte(1200); await menue(p, 2, /^(Name ändern|Umbenennen)/); await warte(900); await p.keyboard.press('Control+A'); await p.keyboard.type('Bärchen'); await p.evaluate(() => __k.stecke('B')); await p.keyboard.press('Enter');
  await meldBis(p, /nicht geklappt|andere|herausgezogen/, 8000);
  ok(/andere SD-Karte/.test(await meld(p)) && !/herausgezogen/.test(await meld(p)), '3: „Name ändern“ nennt die andere SD-Karte', await meld(p));
  ok(!JSON.stringify(await kat(p, 'B')).includes('Bärchen'), '3: auf B ist nichts geschrieben');
});

// ---------- 4: zwei Tabs übertragen ----------
await fall('zwei-tabs', async (p, ctx) => {
  await auf(p); const q = await ctx.newPage(); await auf(q); await waehleOrdner(q); await name(q).fill('Zweites'); ok(await nummer(q) === '07', '4: Tab 2 will auch Nr. 07');
  await p.bringToFront(); await uebertrage(p, 1); await q.bringToFront(); const n0 = await nummer(q); await los(q).click(); await bis(async () => /anderer Tab/.test(await text(modal(q))), 9000); await foto(q, '4-tab2');
  const t = await text(modal(q)); ok(/Ein anderer Tab schreibt gerade auf die SD-Karte\. Noch nichts übertragen/.test(t) && !/zum Teil/.test(t), `4: Tab 2 sagt, worauf es wartet (stand auf ${n0})`, t.slice(0, 400));
  await p.evaluate(() => { __k.langsam = 0; }); await bis(async () => /ist auf der SD-Karte/.test(await text(modal(p))), 25000); await warte(1500);
  await los(q).click(); await bis(async () => /ist auf der SD-Karte/.test(await text(modal(q))), 25000); await warte(800); await foto(q, '4-tab2-fertig');
  const k = (await kat(p, 'A')).folders;
  ok(k['07']?.title === 'Neues Album' && k['07'].tracks.length === 4 && k['08']?.title === 'Zweites' && k['08'].tracks.length === 4, '4: danach liegt es in Ordner 08, 07 gehört Tab 1', Object.entries(k).map(([n, f]) => `${n}:${f.title}:${f.tracks.length}`));
});

// ---------- 5: gleich nach „Rückgängig“ noch einmal löschen ----------
await fall('nochmal-loeschen', async (p) => {
  await auf(p); const zeiten = [], ohne02 = () => bis(async () => ordner(await dat(p, 'A')) === '01 03 04 05 06', 30000), zu = () => bis(async () => !(await p.locator('.modal').count()), 30000);
  const zurueck = async () => { await meldBis(p, /gelöscht/); await p.locator('.toast-adw').getByRole('button', { name: 'Rückgängig' }).last().click(); await meldBis(p, /zurückgeholt/); };
  for (let i = 0; i < Number(process.env.RUNDEN ?? 5); i++) {
    await menue(p, 2, /^Löschen/); await ohne02(); await zu(); await zurueck(); await warte(800);
    const t0 = Date.now(); await menue(p, 2, /^Löschen/); await ohne02(); const weg = Date.now() - t0, offen = await p.locator('.modal').count(); await zu(); zeiten.push([weg, Date.now() - t0, offen]);
    await zurueck(); await warte(1500);
  }
  console.log('     Dateien weg nach ms / Dialog zu nach ms / Dialog da noch offen:', zeiten.map((z) => z.join('/')).join('  '));
  ok(zeiten.every((z) => z[1] < 8000), '5: der Dialog geht jedes Mal zu', zeiten);
});

// ---------- 6: Hinweis ohne Netz ----------
await fall('ohne-netz', async (p) => {
  const gesehen = async (ms) => bis(async () => /keine Verbindung zum Internet/.test(await meld(p)), ms);
  await auf(p); const eins = await gesehen(12000); console.log('     von selbst beim ersten Laden:', eins);
  if (!eins) { await p.evaluate(() => window.__bsFoto?.zeige('ohnenetz')); await gesehen(3000); }
  await foto(p, '6-hinweis'); ok(/keine Verbindung/.test(await meld(p)), '6: einmal steht der Hinweis da', await meld(p));
  await p.evaluate(() => window.__bsFoto?.zeige('karte')); await warte(1200); await foto(p, '6-dialog');
  ok(await p.locator('.modal').count() && !/keine Verbindung/.test(await meld(p)), '6: über einem Dialog steht er nicht', await meld(p));
  await auf(p); ok(!(await gesehen(9000)), '6: nach dem Neuladen kommt er nicht noch einmal', await meld(p));
});

// ---------- 9: Cover-Frage ----------
const zuSticker = async (p) => { await p.evaluate(() => window.__bsFoto?.zeige('sticker')); await warte(1800); };
await fall('cover-frage', async (p) => {
  await auf(p); await zuSticker(p); await p.evaluate(() => { window.__druck = 0; window.print = () => { window.__druck++; }; });
  const pdf = p.getByRole('button', { name: 'Als PDF speichern' }), druck = p.getByRole('button', { name: /^\d+ Sticker drucken$/ });
  for (const [n, k] of [['PDF', pdf], ['Drucken', druck], ['PDF', pdf], ['Drucken', druck]]) {
    await k.click(); ok(await bis(async () => /kein Cover|Cover-Vorschlag/.test(await text(modal(p))), 4000), `9: ${n} fragt nach dem Cover, auch nach Escape`, await text(modal(p)));
    await p.keyboard.press('Escape'); await warte(900);
  }
  await foto(p, '9-sticker');
});

// ---------- 7, 8 und 10: Startseite, Tablet, Schritte ----------
await fall('start', async (p, ctx) => {
  const c = await ctx.browser().newContext({ viewport: { width: 820, height: 1180 }, locale: 'de-DE', serviceWorkers: 'block' }), r = await c.newPage(), klagen = [];
  r.on('pageerror', (e) => { if (!/serviceWorker/.test(e.message)) klagen.push(e.message); }); await c.route((u) => !u.href.startsWith(url) && /^https?:/.test(u.href), (x) => x.abort());
  await r.goto(`${url}bootstrap.html`); await warte(5000); await foto(r, '8-start-820');
  ok(!klagen.length, '7: ohne Netz kein Seitenfehler', klagen); ok(await r.locator('.startkarte-bild').count(), '7: die Startkarte steht da');
  const h = await r.evaluate(() => { const a = document.querySelector('.start-links').getBoundingClientRect(), b = document.querySelector('.start-rechts').getBoundingClientRect(); return Math.round((b.bottom - a.top) / document.querySelector('.scroller').clientHeight * 100); });
  ok(h >= 75 && h <= 100, `8: die Startseite nutzt die Höhe (${h} %, vorher 64 %)`, h);
  await r.setViewportSize({ width: 768, height: 1024 }); await warte(500); await foto(r, '8-start-768'); ok(await r.evaluate(() => { const s = document.querySelector('.scroller'); return s.scrollHeight <= s.clientHeight + 1; }), '8: 768x1024 ohne Rollen');
  await r.setViewportSize({ width: 1440, height: 900 });
  const ziffern = async (adr, n) => { await r.goto('about:blank'); await r.goto(`${url}bootstrap.html#/werkstatt/${adr}`); await warte(2500); await foto(r, n); return (await r.locator('.zeilen-nr').allInnerTexts()).join(); };
  const a = await ziffern('teile', '10-teile'), b = await ziffern('kartenleser', '10-leser'); ok(a === '1,2' && b === '1,2,3', '10: beide Seiten haben die Ziffern in eigener Spalte', [a, b]);
  await c.close();
});
await fall('sticker-tablet', async (p) => {
  await auf(p); await zuSticker(p); await foto(p, '8-sticker-820');
  const w = await p.evaluate(() => document.querySelector('.sheet-preview')?.getBoundingClientRect().width ?? 0); ok(w > 600, `8: das Blatt ist groß (${Math.round(w)} px, vorher 427)`, w);
}, { opts: { viewport: { width: 820, height: 1180 } } });

console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
s.closeAllConnections(); s.close();
process.exitCode = fehler ? 1 : 0;
