// Musik hinzufügen und Ton (Prüfung 23.12.2026: Bereich Musik, dazu daten 4 und 5, regal 3, einstieg C und V2)
// im FERTIGEN Bau. Karte und Dateien macht das Skript selbst mit ffmpeg, geschriebene Dateien misst ffprobe.
//   DIST=/tmp/bs-x BILDER=/tmp/bilder [BREITE=390] [DUNKEL=1] node scripts/bs/klick-2312-musik.mjs [Fall …]
// Fälle: cd luecke lang mono aufnahme mehrzahl ende stumm kleiner halt schnitt-voll schnitt-falsch schnitt kaputt keine ansagen paket
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { PROBE, serve } from '../bench/server.mjs';

const DIST = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const BILDER = process.env.BILDER;
if (BILDER) mkdirSync(BILDER, { recursive: true });
const wahl = process.argv.slice(2);
const TMP = mkdtempSync(join(tmpdir(), 'klick-musik-')), KARTE = join(TMP, 'karte'), IMP = join(TMP, 'imp');
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

let fehler = 0;
const ok = (wahr, was, dazu) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}${wahr || dazu === undefined ? '' : `: ${typeof dazu === 'string' ? dazu : JSON.stringify(dazu)}`}`); if (!wahr) fehler++; return !!wahr; };
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const bis = async (f, ms = 15000) => { const ende = Date.now() + ms; for (;;) { const x = await f(); if (x || Date.now() > ende) return x; await warte(100); } };

// ---------- Dateien ----------
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
const ton = (pfad, sek, { hz = 440, art = ['-b:a', '128k'], kanal = 2, tags = {}, mehr = [] } = {}) => {
  mkdirSync(join(pfad, '..'), { recursive: true });
  ff('-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${sek}`, ...mehr, '-ac', String(kanal), '-ar', '44100', ...art, ...Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]), pfad);
};
const lied = (cd, i, hz) => ton(join(IMP, 'album', `CD${cd}`, `0${i} Lied.mp3`), 2 + i + 3 * cd, { hz, tags: { title: `CD${cd} Lied ${i}`, album: 'Doppel', artist: 'Band', track: i, disc: cd } });
for (const cd of [1, 2]) for (const i of [1, 2, 3]) lied(cd, i, 1000 * cd + 20 * i);
ton(join(IMP, 'luecke', '01 Eins.mp3'), 3); ton(join(IMP, 'luecke', '03 Drei.mp3'), 4, { hz: 500 }); writeFileSync(join(IMP, 'luecke', '02 Zwei.mp3'), Buffer.alloc(3000, 'x'));
const LANG = 'Sehr langer Name '.repeat(24).trim();
ton(join(IMP, 'lang', `${'Sehr langer Name '.repeat(12).trim()}.mp3`), 3, { tags: { title: LANG } });
ton(join(IMP, 'buch', 'Buch.flac'), 24, { kanal: 1, art: ['-c:a', 'flac'] }); writeFileSync(join(IMP, 'buch', 'Buch.cue'), `PERFORMER "Tester"\nTITLE "Buch"\nFILE "Buch.flac" WAVE\n${[0, 1, 2].map((i) => `  TRACK 0${i + 1} AUDIO\n    TITLE "Kapitel ${i + 1}"\n    INDEX 01 00:${String(i * 8).padStart(2, '0')}:00\n`).join('')}`);
ton(join(IMP, 'ende', '01 Abbruch.mp3'), 30, { tags: { title: 'Abbruch' } }); truncateSync(join(IMP, 'ende', '01 Abbruch.mp3'), 250_123);
ton(join(IMP, 'stumm', '02 Lied.mp3'), 5);
ff('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '5', '-c:a', 'flac', '-metadata', 'title=Nichts', join(IMP, 'stumm', '01 Nichts.flac'));
mkdirSync(join(IMP, 'keine')); writeFileSync(join(IMP, 'keine', 'a.mp3'), 'nur Text'); writeFileSync(join(IMP, 'keine', 'b.mp3'), Buffer.alloc(5000, 'y'));
// Die SD-Karte: 01 Fuchs (001 und 002 groß, 003 klein), 02 Igel (001 ist keine MP3, 004 bricht die Reihe), 03 Langer Titel. Die Systemansagen fehlen.
const folders = {};
const ordner = (nr, titel, dateien) => { folders[nr] = { title: titel, artist: 'Interpret', kind: 'hoerspiel', card: { mode: 2 }, tracks: dateien.map(([file, title, durationSec]) => ({ file, title, durationSec, size: statSync(join(KARTE, nr, file)).size })), addedAt: 1762077600000, updatedAt: 1762077600000 }; folders[nr].fingerprint = `${dateien.length}:${folders[nr].tracks.reduce((a, t) => a + t.size, 0)}`; };
for (const i of [1, 2, 3]) ton(join(KARTE, '01', `00${i}.mp3`), i === 2 ? 240 : 40, { hz: 300 + 20 * i, kanal: i === 3 ? 1 : 2, art: ['-b:a', i === 3 ? '64k' : '320k'] });
ordner('01', 'Fuchs', [['001.mp3', 'Fuchs eins', 40], ['002.mp3', 'Fuchs zwei', 240], ['003.mp3', 'Fuchs drei', 40]]);
for (const i of [2, 4]) ton(join(KARTE, '02', `00${i}.mp3`), 6, { hz: 700 + i * 20 });
for (const i of [1, 3]) writeFileSync(join(KARTE, '02', `00${i}.mp3`), Buffer.alloc(60_000, i));
ordner('02', 'Igel', [1, 2, 3, 4].map((i) => [`00${i}.mp3`, `Igel ${i}`, 6]));
ton(join(KARTE, '03', '001.mp3'), 5); ordner('03', 'Lang', [['001.mp3', LANG, 5]]);
writeFileSync(join(KARTE, 'tonuino-studio.json'), JSON.stringify({ app: 'tonuino-studio', format: 1, id: 'klick-musik', name: 'Kinderbox', profile: 'tng', folders, extraCards: [], createdAt: 1762077600000, updatedAt: 1762077600000 }));

// ---------- Browser ----------
const s = await serve(DIST, { card: KARTE, imp: IMP });
/** Im Browser: der Dateidialog gibt den Ordner __sub, das Ablegen der Originale kann voll sein oder Falsches behalten (localStorage `voll`, `falsch`). */
function imBrowser() {
  if (typeof IDBObjectStore === 'undefined') return;
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (v, k) { if (String(k).startsWith('vor-dem-schnitt:') && localStorage.getItem('voll')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); if (v instanceof Blob && localStorage.getItem('falsch')) v = v.slice(0, 5000); return put.call(this, v, k); };
}
const picker = () => {
  const dp = window.showDirectoryPicker;
  window.showDirectoryPicker = async (o) => { const d = await dp(o); if (o?.id !== 'tonuino-import') return d; let x = d; for (const n of window.__sub.split('/')) x = await x.getDirectoryHandle(n); return x; };
};
async function fall(name, f, o = {}) {
  if (wahl.length && !wahl.includes(name)) return;
  console.log(`\n### ${name}`);
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'], env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
  const ctx = await b.newContext({ viewport: { width: Number(process.env.BREITE ?? 1440), height: 900 }, locale: 'de-DE', serviceWorkers: 'block', permissions: o.paket ? [] : ['microphone'], colorScheme: process.env.DUNKEL ? 'dark' : 'light', acceptDownloads: true, ...o.opts });
  await ctx.route((u) => !u.href.startsWith(s.url) && /^https?:/.test(u.href), (r) => r.abort());
  if (o.paket) await ctx.addInitScript(() => { delete window.showDirectoryPicker; delete window.showOpenFilePicker; delete window.showSaveFilePicker; if (window.DataTransferItem) delete DataTransferItem.prototype.getAsFileSystemHandle; });
  else { await ctx.addInitScript(PROBE); await ctx.addInitScript(imBrowser); }
  const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => { if (!/context is sandboxed/.test(e.message)) ok(false, `Seitenfehler ${e.message}`); });
  try {
    if (!o.paket) {
      await p.goto(`${s.url}__bench/blank.html`);
      await p.evaluate(() => window.__bench.setupInto());
      await p.waitForFunction(() => window.__benchResult, null, { timeout: 60000 });
    }
    await p.goto(`${s.url}bootstrap.html`);
    if (!o.paket) { await kachel(p, 1).waitFor({ timeout: 30000 }); await p.evaluate(picker); }
    await f(p);
  } catch (e) { ok(false, name, e.message.split('\n').slice(0, 4).join(' | ')); await foto(p, `${name}-fehler`); }
  await b.close();
}
const foto = async (p, n) => { if (BILDER) await p.screenshot({ path: join(BILDER, `${n}.png`) }).catch(() => 0); };
const kachel = (p, nr) => p.locator('.app-body').getByRole('button', { name: new RegExp(`^(Ordner )?0?${nr}\\b`) }).first();
const modal = (p) => p.locator('.modal.d-block').last();
const text = async (l) => (await l.innerText({ timeout: 2000 }).catch(() => '')).replace(/\s+/g, ' ');
const textBis = async (p, re, ms) => { await bis(async () => re.test(await text(modal(p))), ms); return text(modal(p)); };
const meld = async (p) => (await p.locator('.toast-adw').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')).join(' | ');
const meldBis = async (p, re, ms) => { await bis(async () => re.test(await meld(p)), ms); return meld(p); };
const fach = async (p, nr) => { await kachel(p, nr).click(); await p.locator('.split-sidebar .titel-zeile').first().waitFor(); await warte(500); };
const lies = async (p, sub, zeigt = /Auf die SD-Karte übertragen|Nichts zum Übertragen/) => {
  await p.evaluate((x) => { window.__sub = x; }, sub);
  await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click();
  await modal(p).getByRole('button', { name: 'Ganzen Ordner auswählen …' }).click();
  const t = await textBis(p, zeigt, 60000); await warte(800); return t;
};
const uebertrage = async (p) => { await modal(p).getByRole('button', { name: /Auf die SD-Karte übertragen/ }).click(); const t = await textBis(p, /ist auf der|sind auf der|geklappt/, 90000); await warte(500); return t; };
/** Die Dateien eines Ordners der SD-Karte: Name → Bytes. */
const dateien = async (p, nr) => Object.fromEntries((await p.evaluate(async (nr) => {
  const d = await (await window.showDirectoryPicker()).getDirectoryHandle(nr).catch(() => null), aus = [];
  if (d) for await (const [n, h] of d.entries()) { const b = new Uint8Array(await (await h.getFile()).arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); aus.push([n, btoa(t)]); }
  return aus.sort((a, b) => a[0].localeCompare(b[0]));
}, nr)).map(([n, b]) => [n, Buffer.from(b, 'base64')]));
const ffprobe = (bytes) => { const f = join(TMP, 'probe.mp3'); writeFileSync(f, bytes); const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', '-show_packets', f])); const a = j.streams.find((x) => x.codec_type === 'audio'); return `${a.codec_name} ${a.sample_rate} Hz ${a.channels}ch ${Math.round(a.bit_rate / 1000)}k, ${new Set(j.packets.filter((x) => x.stream_index === a.index).map((x) => Math.round(x.size / 2))).size <= 2 ? 'konstant' : 'schwankend'}`; };
const kat = (p) => p.evaluate(async () => JSON.parse(await (await (await (await window.showDirectoryPicker()).getFileHandle('tonuino-studio.json')).getFile()).text()));

// ---------- Musik ----------
await fall('cd', async (p) => {
  await lies(p, 'album/CD1');
  await p.evaluate(() => { window.__sub = 'album/CD2'; }); await modal(p).getByRole('button', { name: 'Mehr zur Auswahl' }).click(); await p.locator('.dropdown-item', { hasText: 'Weiterer Ordner …' }).first().click();
  const t = await textBis(p, /· 6 Titel/, 30000); await warte(800);
  ok(!/zweimal ausgewählt/.test(t), 'CD 1 und CD 2: nicht „zweimal ausgewählt“', t.match(/.{60}zweimal ausgewählt.{20}/)?.[0]);
  const knopf = modal(p).getByRole('button', { name: /^Zu Nr\. \d+ dazu$/ });
  if (!ok(await knopf.count() > 0, 'Knopf „Zu Nr. … dazu“')) return;
  await knopf.first().scrollIntoViewIfNeeded(); await foto(p, 'cd-hinweis'); await knopf.first().click(); await warte(600); await foto(p, 'cd-zusammen');
  ok(/1 neuer Ordner · 6 Titel/.test(await text(modal(p))), 'Zusammen: 1 neuer Ordner, 6 Titel', (await text(modal(p))).slice(0, 200));
  await p.locator('.toast-adw').getByRole('button', { name: 'Rückgängig' }).click(); await warte(500);
  ok(/2 neue Ordner · 6 Titel/.test(await text(modal(p))), 'Rückgängig: wieder 2 Ordner');
  // Das zweite Album: seine Auswahl kennt den neuen Ordner des ersten.
  const wahlfeld = modal(p).locator('select').filter({ has: p.locator('option', { hasText: /^Neuer Ordner/ }) }).nth(1), w = (await wahlfeld.locator('option').allTextContents()).find((x) => /^Zu Nr\. 04 „Doppel“ dazu$/.test(x));
  ok(w, 'Auch in der Auswahl „Ordner auf der SD-Karte“'); await wahlfeld.selectOption({ label: w }); await warte(500); await foto(p, 'cd-auswahl');
  await uebertrage(p);
  const d = Object.keys(await dateien(p, '04')); ok(d.filter((x) => x.endsWith('.mp3')).length === 6, 'Alle 6 Titel in einem Ordner', d);
  const k = (await kat(p)).folders['04']; ok(k.tracks.map((x) => x.title).join() === 'CD1 Lied 1,CD1 Lied 2,CD1 Lied 3,CD2 Lied 1,CD2 Lied 2,CD2 Lied 3', 'CD 1 vor CD 2', k.tracks.map((x) => x.title));
});
await fall('luecke', async (p) => {
  const t = await lies(p, 'luecke'); await foto(p, 'luecke');
  ok(!/fehl(t|en) (die )?Titel/.test(t), 'Eine unlesbare Datei zählt nicht als Lücke', t);
  ok(/02 Zwei\.mp3/.test(t), '„Nicht dabei“ steht bei wenigen Dateien gleich offen', t.slice(-300));
});
await fall('lang', async (p) => {
  await lies(p, 'lang'); await foto(p, 'lang-dialog');
  const z = modal(p).locator('.titel-zeile .row-title').first(), h = (await z.boundingBox()).height;
  ok(h < 80, 'Hinzufügen: ein sehr langer Name bleibt bei drei Zeilen', `${h} px`);
  ok((await modal(p).locator('.titel-zeile').first().getAttribute('title'))?.includes(LANG), 'Der ganze Name steht im Tooltip');
  await p.keyboard.press('Escape'); await warte(600); const nein = p.getByRole('button', { name: 'Verwerfen' }); if (await nein.count()) await nein.last().click(); await warte(600);
  await fach(p, 3); await foto(p, 'lang-ordner');
  const g = (await p.locator('.split-sidebar .titel-zeile .row-title').first().boundingBox()).height; ok(g < 80, 'Im Ordner auch', `${g} px`);
}, { opts: { viewport: { width: 390, height: 844 } } });
await fall('mono', async (p) => {
  await lies(p, 'buch'); await foto(p, 'mono'); await uebertrage(p);
  const d = await dateien(p, '04'), m = Object.entries(d).filter(([n]) => n.endsWith('.mp3')).map(([n, b]) => `${n} ${ffprobe(b)}`); console.log(`     ${m.join('; ')}`);
  ok(m.length === 1 && m.every((x) => /mp3 44100 Hz 1ch 64k, konstant/.test(x)), 'Mono-Hörbuch: 64 kbit/s, mono, konstante Bitrate', m);
});
await fall('aufnahme', async (p) => {
  const NAME = 'Oma: Teil 1/2? 🎄';
  await fach(p, 3); await p.locator('.split-sidebar').getByRole('button', { name: 'Titel hinzufügen' }).first().click(); await modal(p).getByText('Selbst aufnehmen').click(); await warte(500);
  const m = modal(p); await m.getByPlaceholder(/Frau Holle/).fill(NAME);
  await m.getByRole('button', { name: 'Aufnehmen', exact: true }).click(); await warte(2500); await m.getByRole('button', { name: 'Stopp' }).click(); await warte(800);
  await m.getByRole('button', { name: 'In den Ordner legen' }).click(); await textBis(p, /übertragen/); await warte(1000); await foto(p, 'aufnahme');
  ok((await modal(p).locator('input').evaluateAll((l) => l.map((x) => x.value))).includes(NAME) || (await text(modal(p))).includes(NAME), 'Der Name der Aufnahme bleibt mit : / ? und Bild', await text(modal(p)));
  await uebertrage(p); const k = (await kat(p)).folders['03'].tracks.at(-1); ok(k.title === NAME, 'Auch auf der SD-Karte', k.title);
});
await fall('mehrzahl', async (p) => {
  await fach(p, 1); await p.evaluate(() => { window.__sub = 'buch'; });
  await p.locator('.split-sidebar').getByRole('button', { name: 'Titel hinzufügen' }).first().click();
  await modal(p).getByRole('button', { name: 'Ganzen Ordner auswählen …' }).click(); await textBis(p, /Auf die SD-Karte übertragen/, 60000); await warte(800);
  await modal(p).getByRole('button', { name: 'Teilen …' }).click(); await warte(800); await foto(p, 'mehrzahl-teilen'); await modal(p).locator('.modal-footer .btn-primary').click(); await warte(800);
  const t = await uebertrage(p); await foto(p, 'mehrzahl'); ok(/Die neuen Titel sind/.test(t), 'Eine Datei, drei Titel: Mehrzahl', t);
});
await fall('ende', async (p) => {
  await lies(p, 'ende'); await foto(p, 'ende'); const k = modal(p).getByRole('button', { name: 'Ende anhören' });
  if (!ok(await k.count() === 1, 'Abgebrochene Datei: „Ende anhören“', await text(modal(p)))) return;
  await k.click(); await warte(800); ok(/Anhalten/.test(await text(modal(p))), 'Das Ende spielt'); await foto(p, 'ende-spielt');
});
await fall('stumm', async (p) => {
  await lies(p, 'stumm'); const t = await uebertrage(p); await foto(p, 'stumm'); ok(/Nichts.* von Anfang bis Ende still/.test(t), 'Eine Datei ohne Ton: am Ende gesagt', t);
});

// ---------- Kleiner machen ----------
const kleiner = async (p) => { await fach(p, 1); await p.locator('.split-sidebar').getByText('Kleiner machen', { exact: true }).click(); await modal(p).getByRole('button', { name: /^Kleiner machen|MP3|kbit/ }).last().waitFor(); await modal(p).getByRole('switch', { name: /Lautstärke angleichen/ }).uncheck(); await warte(600); await foto(p, 'kleiner-dialog'); };
await fall('kleiner', async (p) => {
  await kleiner(p); const vor = Object.values(await dateien(p, '01')).reduce((a, b) => a + b.length, 0);
  await modal(p).locator('.modal-footer .btn-primary').click(); const m = await meldBis(p, /kleiner/, 60000), nach = Object.values(await dateien(p, '01')).reduce((a, b) => a + b.length, 0); await foto(p, 'kleiner');
  const zahl = (x) => (x < 1048576 ? `${Math.round(x / 1024)} KB` : `${(x / 1048576).toFixed(x < 10485760 ? 1 : 0).replace('.', ',')} MB`);
  ok(m.includes(`vorher ${zahl(vor)}, jetzt ${zahl(nach)}.`), 'Die Meldung nennt die Größe des ganzen Ordners', `${m} (${zahl(vor)}, ${zahl(nach)})`);
  await p.locator('.split-sidebar').getByText('Kleiner machen', { exact: true }).scrollIntoViewIfNeeded(); await warte(500); await foto(p, 'kleiner-zeile'); ok(/vorher \d/.test(await text(p.locator('.split-sidebar .list-group-item', { hasText: 'Kleiner machen' }))), 'Die Zeile nennt die Größe vorher', await text(p.locator('.split-sidebar .list-group-item', { hasText: 'Kleiner machen' })));
});
await fall('halt', async (p) => {
  await kleiner(p); await modal(p).locator('.modal-footer .btn-primary').click();
  await textBis(p, /2 von 2\./, 60000); await foto(p, 'halt-laeuft'); await modal(p).getByRole('button', { name: 'Anhalten' }).click();
  const m = await meldBis(p, /Angehalten|kleiner|Nichts/, 30000); await foto(p, 'halt'); ok(/Angehalten: 1 von 2 Titeln fertig/.test(m), 'Angehalten: sagt, wie weit es kam', m);
});

// ---------- Zuschneiden (daten 4 und 5) ----------
const schneide = async (p) => {
  await fach(p, 1); await p.locator('.split-sidebar .titel-zeile').first().click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Zuschneiden …' }).click(); await warte(2500);
  const m = modal(p); await m.locator('canvas').focus(); for (let i = 0; i < 6; i++) await p.keyboard.press('ArrowRight'); await warte(300);
  await m.getByRole('button', { name: 'Ende hier' }).click(); await warte(500); await m.getByRole('button', { name: 'Speichern' }).click(); await warte(3500);
};
await fall('schnitt-voll', async (p) => {
  const vor = (await dateien(p, '01'))['001.mp3']; await p.evaluate(() => localStorage.setItem('voll', '1')); await schneide(p); await foto(p, 'schnitt-voll');
  const sagt = `${await meld(p)} ${await text(modal(p))}`;
  ok(vor.equals((await dateien(p, '01'))['001.mp3']), 'Kein Platz für das Original: nichts geschnitten'); ok(/keinen? Platz/.test(sagt) && !/zu kurz|keine MP3/.test(sagt), 'Die Meldung nennt den Grund', sagt);
});
await fall('schnitt-falsch', async (p) => {
  const vor = (await dateien(p, '01'))['001.mp3']; await p.evaluate(() => localStorage.setItem('falsch', '1')); await schneide(p); const sagt = `${await meld(p)} ${await text(modal(p))}`;
  ok(vor.equals((await dateien(p, '01'))['001.mp3']) && /nicht sichern/.test(sagt), 'Das Original kommt anders zurück: nichts geschnitten, und das steht da', sagt);
});
await fall('schnitt', async (p) => {
  const vor = (await dateien(p, '01'))['001.mp3']; await schneide(p); const nach = (await dateien(p, '01'))['001.mp3']; ok(nach.length < vor.length, 'Mit Platz wird geschnitten', [vor.length, nach.length]);
  await p.locator('.toast-adw').getByRole('button', { name: 'Rückgängig' }).click(); await warte(2500); ok(vor.equals((await dateien(p, '01'))['001.mp3']), 'Rückgängig: das Original, Byte für Byte');
  ok(!Object.keys(await p.evaluate(async () => { const r = await window.showDirectoryPicker(), o = {}; for await (const [n] of r.entries()) o[n] = 1; return o; })).some((n) => /papierkorb|trash/i.test(n)), 'Nichts im Papierkorb der SD-Karte');
});

// ---------- Anhören (regal 3) ----------
await fall('kaputt', async (p) => {
  await fach(p, 2); const z = (i) => p.locator('.split-sidebar .titel-zeile').nth(i);
  await z(0).getByRole('button', { name: /anhören/ }).click(); const m = await meldBis(p, /./, 5000); await foto(p, 'kaputt');
  ok(/„Igel 1“ lässt sich nicht abspielen\. Datei beschädigt\?/.test(m) && !/supported|source/i.test(m), 'Kaputte Datei: deutsche Meldung mit Namen', m);
  await z(1).getByRole('button', { name: /anhören/ }).click(); await warte(1200);
  await p.evaluate(() => { const r = document.querySelector('.titel-zeile.spielt input[type=range]'); r.value = String(Number(r.max) - 0.5); r.dispatchEvent(new Event('input', { bubbles: true })); });
  const an = await bis(async () => /Igel 4/.test((await p.locator('.titel-zeile.spielt').first().getAttribute('aria-label').catch(() => '')) ?? ''), 6000);
  ok(an, 'In der Reihe geht es mit dem nächsten Titel weiter', await text(p.locator('.titel-zeile.spielt'))); ok(/„Igel 3“ lässt sich nicht abspielen/.test(await meld(p)), 'und der kaputte wird genannt', await meld(p));
});

// ---------- Texte und Paket (einstieg) ----------
await fall('keine', async (p) => { const t = await lies(p, 'keine'); await foto(p, 'keine'); ok(/Keine der Dateien kann so auf die SD-Karte\./.test(t), 'Text ohne doppelte Verneinung', t); });
await fall('ansagen', async (p) => {
  await lies(p, 'lang'); const t = await uebertrage(p); await foto(p, 'ansagen'); ok(/Die Systemansagen fehlen noch\./.test(t) && !/nur noch eine Karte/.test(t), 'Ohne Systemansagen heißt es nicht „nur noch eine Karte“', t);
});
await fall('paket', async (p) => {
  const [ein] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'SD-Karte einlesen …' }).first().click()]); await ein.setFiles(KARTE); await kachel(p, 1).waitFor({ timeout: 30000 });
  await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click();
  const [w] = await Promise.all([p.waitForEvent('filechooser'), modal(p).getByRole('button', { name: 'Dateien auswählen …' }).click()]); await w.setFiles(readdirSync(join(IMP, 'album', 'CD1')).map((n) => join(IMP, 'album', 'CD1', n)));
  const los = modal(p).getByRole('button', { name: /Ins Paket/ }); await los.waitFor({ timeout: 30000 }); await warte(800); await los.click(); await textBis(p, /bereit fürs Paket/, 60000); await warte(400); await foto(p, 'paket');
  const haupt = await modal(p).locator('.modal-footer .btn-primary').allInnerTexts(); if (!ok(haupt.join() === 'Paket herunterladen', 'Hauptknopf: „Paket herunterladen“', haupt)) return;
  await modal(p).locator('.modal-footer .btn-primary').click(); await warte(800); await foto(p, 'paket-dialog');
  const zweit = modal(p).getByRole('button', { name: 'Paket herunterladen' }); const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), zweit.click()]); ok(/\.zip$/.test(dl.suggestedFilename()), 'Das Paket kommt', dl.suggestedFilename());
}, { paket: true });

await s.close();
console.log(fehler ? `\n${fehler} Fehler` : '\nAlles in Ordnung');
process.exit(fehler ? 1 : 0);
