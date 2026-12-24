// Ein nachgemachtes Tauri für die Klick-Tests der Windows- und der Mac-App in Chromium: dieselben Befehle wie
// src-tauri, hier in Node über echten Ordnern im temporären Verzeichnis (eine SD-Karte ist ein Ordner, ihr Laufwerk
// heißt für die App E:\ oder /Volumes/TONUINO). Dazu NFC-Leser, zwei Drucker, Dateidialoge, Anschlüsse, Spieler.
// Die Seite bekommt window.__TAURI_INTERNALS__ (wie im Muster tests/e2e/android-app.mjs) und den User-Agent des Systems.
//
//   const f = await falschesTauri({ os: 'windows', dist: '/tmp/desk-win' });
//   const { p } = await f.seite(browser);           Seite mit der App
//   await f.einstecken(karte)  f.ziehen()           SD-Karte rein, raus
//   f.antwort.dateien = [...]                       was der nächste Dateidialog liefert
//   f.rufe('print_pdf')                             alle Aufrufe eines Befehls
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { serve } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const UA = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
  macos: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
};
export const fehler = (code, detail = code) => Object.assign(new Error(detail), { tauri: { code, detail } });

/** TSB1-Rahmen: JSON-Kopf und Nutzdaten (src-tauri/src/framing.rs). */
function rahmen(kopf, daten = Buffer.alloc(0)) {
  const j = Buffer.from(JSON.stringify(kopf));
  const laenge = Buffer.alloc(4);
  laenge.writeUInt32LE(j.length);
  const vorn = Buffer.concat([Buffer.from('TSB1'), laenge, j]);
  return Buffer.concat([vorn, Buffer.alloc((4 - (vorn.length % 4)) % 4), daten]);
}

/** Läuft in der Seite, bevor die App startet. */
function einbauen({ base, plattform }) {
  const uebel = (window.__uebel = []);
  let nr = 0;
  const hoerer = new Map();
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback(fn) { const id = ++nr; window[`_${id}`] = fn; return id; },
    unregisterCallback(id) { delete window[`_${id}`]; },
    convertFileSrc: (p) => p,
    async invoke(cmd, args, options) {
      if (cmd === 'plugin:event|listen') {
        const id = ++nr;
        const m = hoerer.get(args.event) ?? new Map();
        hoerer.set(args.event, m);
        m.set(id, args.handler);
        return id;
      }
      if (cmd === 'plugin:event|unlisten') { hoerer.get(args.event)?.delete(args.eventId); return null; }
      const roh = args instanceof Uint8Array || args instanceof ArrayBuffer;
      const r = await fetch(`${base}${encodeURIComponent(cmd)}`, { method: 'POST', headers: { 'x-roh': roh ? '1' : '', 'x-kopf': JSON.stringify(options?.headers ?? {}) }, body: roh ? args : JSON.stringify(args ?? {}) });
      if (r.status === 299) return r.arrayBuffer();
      const j = await r.json();
      if (!r.ok) throw j;
      return j;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener(event, id) { hoerer.get(event)?.delete(id); } };
  window.__tauriMelde = (event, payload) => { for (const [id, h] of [...(hoerer.get(event) ?? [])]) window[`_${h}`]?.({ event, id, payload }); };
  window.__tauriHoert = (event) => !!hoerer.get(event)?.size;
  Object.defineProperty(navigator, 'platform', { get: () => plattform });
  window.__gedruckt = 0;
  // Was in WebView2 oder WKWebView nicht oder anders geht, darf die App nicht benutzen.
  window.print = () => { window.__gedruckt++; setTimeout(() => window.dispatchEvent(new Event('afterprint')), 20); };
  window.open = (u) => (uebel.push(`window.open(${u})`), null);
  window.alert = (t) => uebel.push(`alert(${t})`);
  window.confirm = (t) => (uebel.push(`confirm(${t})`), false);
  window.prompt = (t) => (uebel.push(`prompt(${t})`), null);
  const klick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download')) uebel.push(`download(${this.download})`); return klick.call(this); };
}

export async function falschesTauri({ os = 'windows', dist = process.env.DIST ?? '/tmp/desk-platt', karte = true } = {}) {
  const c = await ensureCard();
  const win = os === 'windows';
  const sep = win ? '\\' : '/';
  const tmp = mkdtempSync(join(tmpdir(), 'falsches-tauri-'));
  const orte = new Map(); // Pfad der App → echter Ordner
  const heim = win ? 'C:\\Users\\Eva Jäger' : '/Users/eva';
  for (const n of ['heim', 'temp']) mkdirSync(join(tmp, n));
  orte.set(heim, join(tmp, 'heim'));
  const tempPfad = win ? 'C:\\Temp\\dudelino' : '/private/tmp/dudelino';
  orte.set(tempPfad, join(tmp, 'temp'));
  mkdirSync(join(tmp, 'heim', 'Musik'));
  mkdirSync(join(tmp, 'heim', 'Downloads'));
  cpSync(c.imp, join(tmp, 'heim', 'Musik', 'Neues Hörspiel'), { recursive: true });

  const f = {
    os, sep, heim, tmp,
    laufwerke: [],
    nurLesen: new Set(),
    leser: [],
    /** Was auf dem NFC-Leser liegt: { uid, data: 16 Bytes } oder null. */
    nfcKarte: null,
    anschluesse: [],
    drucker: { way: win ? 'open' : 'system', printers: win ? [] : ['Brother_HL_L3210CW', 'EPSON_ET_2850'], default: win ? null : 'EPSON_ET_2850' },
    antwort: { dateien: null, ordner: null, speichern: null },
    /** Wartezeit je Schreibbefehl, für „während der Übertragung“. */
    schreibPause: 0,
    update: { geht: false, laden: async () => { throw fehler('unreachable'); } },
    log: [],
    zu: false,
    unbekannt: new Set(),
  };
  f.rufe = (cmd) => f.log.filter((x) => x.cmd === cmd);

  const echt = (pfad) => {
    for (const [v, r] of orte) {
      if (pfad === v || pfad.startsWith(v.endsWith(sep) ? v : v + sep)) return join(r, ...pfad.slice(v.length).split(sep).filter(Boolean));
    }
    return null;
  };
  f.echt = echt;
  const muss = (pfad) => {
    const r = echt(pfad);
    if (!r) throw fehler('not-found', `${pfad} liegt auf keinem Laufwerk`);
    return r;
  };
  const schreibbar = (pfad) => {
    for (const w of f.nurLesen) if (pfad.startsWith(w)) throw fehler('read-only', pfad);
    return muss(pfad);
  };
  const io = (tun) => {
    try { return tun(); } catch (e) {
      if (e.tauri) throw e;
      throw fehler({ ENOENT: 'not-found', EEXIST: 'exists', ENOTEMPTY: 'not-empty', EACCES: 'permission', ENOTDIR: 'not-a-directory' }[e.code] ?? 'io', String(e.message));
    }
  };
  const datei = (pfad, relativePath = null) => ({ path: pfad, name: pfad.split(sep).at(-1), size: statSync(muss(pfad)).size, relativePath });
  const alleIn = (pfad, vorn) => readdirSync(muss(pfad), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }))
    .flatMap((e) => (e.name.startsWith('.') ? [] : e.isDirectory() ? alleIn(pfad + sep + e.name, `${vorn}/${e.name}`) : [datei(pfad + sep + e.name, `${vorn}/${e.name}`)]));
  const laenge = (r) => { try { return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', r]).toString()) || 0; } catch { return 0; } };
  const infoVon = (v) => ({ fsType: v.fsType, clusterSize: v.clusterSize, totalBytes: v.totalBytes, freeBytes: v.freeBytes, removable: v.removable, device: v.device, canEject: v.canEject, writable: !f.nurLesen.has(v.mountPath), readOnly: f.nurLesen.has(v.mountPath) });
  const dto = (v) => ({ id: v.id, label: v.label, mountPath: v.mountPath, ...infoVon(v) });
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let handle = 0, stimme = 0;
  const pcm = new Map(), abgebrochen = new Set(), stimmen = new Map();

  const befehle = {
    volumes_list: () => f.laufwerke.map(dto),
    volumes_refresh: () => f.laufwerke.map(dto),
    volume_info: ({ path }) => { muss(path); const v = f.laufwerke.find((x) => path.startsWith(x.mountPath)); return v ? { ...infoVon(v), mountPath: v.mountPath } : { fsType: win ? 'NTFS' : 'apfs', clusterSize: 4096, totalBytes: 5e11, freeBytes: 2e11, removable: false, device: null, canEject: false, writable: true, mountPath: win ? 'C:\\' : '/' }; },
    volume_eject: async ({ id, path, mountPath }) => {
      const v = f.laufwerke.find((x) => [id, path, mountPath].includes(x.id));
      if (!v) throw fehler('not-found');
      if ([...stimmen.values()].some((s) => s.pfad?.startsWith(v.mountPath))) throw fehler('busy', 'a file on the card is still open');
      await f.ziehen(v.id);
      return null;
    },
    fs_list: ({ path }) => io(() => readdirSync(muss(path), { withFileTypes: true }).map((e) => { const s = statSync(join(muss(path), e.name)); return { name: e.name, kind: e.isDirectory() ? 'directory' : 'file', ...(e.isDirectory() ? {} : { size: s.size }), modified: s.mtimeMs }; })),
    fs_read: ({ path }) => io(() => readFileSync(muss(path))),
    fs_read_range: ({ path, start, length }) => io(() => readFileSync(muss(path)).subarray(start, start + length)),
    fs_stat: ({ path }) => io(() => { const s = statSync(muss(path)); return { kind: s.isDirectory() ? 'directory' : 'file', size: s.isDirectory() ? 0 : s.size, modified: s.mtimeMs, readOnly: false }; }),
    fs_exists: ({ path }) => existsSync(muss(path)),
    fs_mkdir: ({ path }) => io(() => { mkdirSync(schreibbar(path), { recursive: true }); return null; }),
    fs_remove: ({ path, recursive }) => io(() => { const r = schreibbar(path); statSync(r); if (!recursive && statSync(r).isDirectory() && readdirSync(r).length) throw fehler('not-empty'); rmSync(r, { recursive: true }); return null; }),
    fs_rename: ({ from, to }) => io(() => { renameSync(schreibbar(from), schreibbar(to)); return null; }),
    fs_make_writable: () => 0,
    fs_write: async (daten, kopf) => { const p = decodeURIComponent(kopf['x-path']); await pause(f.schreibPause); return io(() => { writeFileSync(schreibbar(p), daten); return null; }); },
    fs_write_chunk: async (daten, kopf) => {
      const p = decodeURIComponent(kopf['x-path']), ab = Number(kopf['x-offset']);
      await pause(f.schreibPause);
      return io(() => { const h = openSync(`${schreibbar(p)}.part`, ab ? 'r+' : 'w'); try { writeSync(h, daten, 0, daten.length, ab); } finally { closeSync(h); } return null; });
    },
    fs_write_finish: ({ path }) => io(() => { renameSync(`${schreibbar(path)}.part`, muss(path)); return null; }),
    fs_write_abort: ({ path }) => { const r = echt(path); if (r) rmSync(`${r}.part`, { force: true }); return null; },
    fs_copy: async ({ from, to, copyId }) => {
      const total = io(() => statSync(muss(from)).size);
      schreibbar(to);
      for (let i = 1; i <= 4; i++) {
        await pause(f.schreibPause);
        if (abgebrochen.has(copyId)) throw fehler('cancelled');
        schreibbar(to);
        await f.melde('copy-progress', { copyId, copied: Math.round((total * i) / 4), total });
      }
      return io(() => { cpSync(muss(from), schreibbar(to)); return null; });
    },
    fs_copy_cancel: ({ copyId }) => { abgebrochen.add(copyId); return null; },
    fs_temp_file: ({ extension }) => `${tempPfad}${sep}t${++handle}${extension ? `.${extension}` : ''}`,
    fs_temp_remove: ({ path }) => { rmSync(muss(path), { force: true }); return null; },
    dialog_pick_files: () => { const a = f.antwort.dateien ?? []; f.antwort.dateien = null; return a.map((x) => datei(x)); },
    dialog_pick_folder: ({ purpose }) => { const a = f.antwort.ordner; f.antwort.ordner = null; return a ? { path: a, name: a.split(sep).at(-1), files: purpose === 'import' ? alleIn(a, a.split(sep).at(-1)) : null } : null; },
    dialog_save: ({ suggestedName }) => { const a = f.antwort.speichern; f.antwort.speichern = null; return a === true ? `${heim}${sep}${suggestedName}` : a; },
    drop_resolve: ({ paths }) => paths.flatMap((x) => (statSync(muss(x)).isDirectory() ? alleIn(x, x.split(sep).at(-1)) : [datei(x)])),
    workcopy_folder: ({ name, create }) => {
      const o = [heim, 'Musik', 'Dudelino', ...(name ? [name] : [])].join(sep);
      if (create && name) mkdirSync(muss(o), { recursive: true });
      return { path: o, name: name ?? 'Dudelino', exists: existsSync(muss(o)) };
    },
    trash_folder: () => { const o = [heim, 'Cache', 'papierkorb'].join(sep); mkdirSync(muss(o), { recursive: true }); return o; },
    downloads_recent: ({ sinceMs, extensions }) => {
      const o = `${heim}${sep}Downloads`;
      return { folder: o, files: readdirSync(muss(o)).filter((n) => extensions.includes(n.split('.').at(-1))).map((n) => ({ ...datei(o + sep + n), modifiedMs: statSync(muss(o + sep + n)).mtimeMs })).filter((x) => x.modifiedMs >= sinceMs) };
    },
    serial_list: () => f.anschluesse,
    serial_diagnose: () => [],
    serial_open: () => { throw fehler('busy', 'fake'); },
    nfc_list_readers: () => { if (f.leser === null) throw fehler('pcsc-unavailable'); return f.leser; },
    nfc_wait_card: async ({ timeoutMs }) => { for (let t = 0; !f.nfcKarte && t < timeoutMs; t += 50) await pause(50); return f.nfcKarte ? { uid: f.nfcKarte.uid, cardType: 'mifare-classic-1k', atr: '3B 8F' } : null; },
    nfc_read: () => { if (!f.nfcKarte) throw fehler('no-card'); return { uid: f.nfcKarte.uid, cardType: 'mifare-classic-1k', atr: '3B 8F', data: f.nfcKarte.data }; },
    nfc_write: ({ data }) => { if (!f.nfcKarte) throw fehler('no-card'); f.nfcKarte.data = data; return { uid: f.nfcKarte.uid, cardType: 'mifare-classic-1k', atr: '3B 8F' }; },
    nfc_diagnose: () => [],
    audio_analyze: ({ path }) => {
      const d = laenge(muss(path)), n = Math.max(1, Math.round(d / 0.05));
      return rahmen({ durationSec: d, sampleRate: 22050, channels: 1, windowSec: 0.05, windowCount: n, lufs: -16, peak: 0.7, clips: 0, chapters: [], codec: 'mp3', bitrateKbps: 32 }, Buffer.from(new Float32Array(n).fill(0.02).buffer));
    },
    audio_cancel: () => null,
    audio_pcm_open: ({ path, targetSampleRate }) => {
      const rate = targetSampleRate ?? 22050;
      const d = io(() => execFileSync('ffmpeg', ['-v', 'error', '-i', muss(path), '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 29 }));
      pcm.set(++handle, { d, ab: 0 });
      return { handle, sampleRate: rate, channels: 1, durationSec: d.length / 4 / rate };
    },
    audio_pcm_read: ({ handle: h, maxFrames }) => { const x = pcm.get(h); if (!x) throw fehler('closed'); const s = x.d.subarray(x.ab, x.ab + maxFrames * 4); x.ab += s.length; return Buffer.from(s); },
    audio_pcm_close: ({ handle: h }) => { pcm.delete(h); return null; },
    player_warm: () => null,
    player_load: ({ path, at, play }) => {
      const id = ++stimme, durationSec = laenge(muss(path));
      stimmen.set(id, { pfad: path });
      if (play) setTimeout(() => void f.melde('player', { voice: id, kind: 'started', track: 0, posSec: at ?? 0, playing: true, startMs: 5 }), 20);
      return { voice: id, track: 0, durationSec, exact: true };
    },
    player_load_data: (daten, kopf) => { const id = ++stimme; stimmen.set(id, { daten: daten.length }); if (kopf['x-play'] === '1') setTimeout(() => void f.melde('player', { voice: id, kind: 'started', track: 0, posSec: 0, playing: true }), 20); return { voice: id, track: 0, durationSec: 20, exact: true }; },
    player_play: () => null, player_pause: () => null, player_volume: () => null,
    player_seek: ({ voice, sec }) => { setTimeout(() => void f.melde('player', { voice, kind: 'seeked', track: 0, posSec: sec, playing: true }), 5); return null; },
    player_close: ({ voice }) => { stimmen.delete(voice); return null; },
    player_close_all: () => { stimmen.clear(); return null; },
    http_plain: () => { throw fehler('unreachable'); },
    speech_voice: () => ({ engine: win ? 'sapi' : 'say', voice: win ? 'Microsoft Hedda' : 'Anna', german: true }),
    speech_say: () => { const n = 22050, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 8)), 44 + i * 2); return b; },
    beenden_halten: ({ an }) => { f.haelt = an; return null; },
    // „Jetzt aktualisieren“ (klick-update.mjs): f.update.laden(stand) liefert die Fassung oder wirft.
    update_moeglich: () => f.update.geht,
    update_laden: ({ onProgress }) => {
      const id = Number(String(onProgress).split(':')[1]);
      let index = 0;
      return f.update.laden((done, total) => dieSeite.evaluate(([i, m]) => window[`_${i}`]?.(m), [id, { index: index++, message: { done, total } }]));
    },
    update_abbrechen: () => { f.update.abgebrochen?.(); return null; },
    update_einspielen: () => { if (f.haelt) throw fehler('busy'); f.eingespielt = true; return f.update.einspielen?.() ?? null; },
    print_printers: () => f.drucker,
    print_paper: () => ({ size: 'A4', kinds: ['plain', 'photo'] }),
    print_pdf: ({ path, open }) => { f.letztesPdf = readFileSync(muss(path)); return { way: open || win ? 'opened' : 'sent' }; },
    // Kein Internet: „Entdecken“ nimmt die mitgelieferte Liste, die Cover-Suche findet nichts.
    sources_fetch: () => { throw fehler('unreachable'); },
    sources_cache_read: () => null,
    sources_cache_write: () => null,
    cover_fetch: () => { throw fehler('unreachable'); },
    open_external: () => null,
    measure_mode: () => null,
    measure_step: () => null,
    measure_short: () => false,
    'plugin:window|destroy': () => { f.zu = true; return null; },
  };
  f.befehle = befehle;

  let dieSeite = null;
  /** Ein Ereignis des Backends an die Seite. */
  f.melde = async (event, payload) => { await dieSeite?.evaluate(([e, x]) => window.__tauriMelde?.(e, x), [event, payload]).catch(() => undefined); };

  const web = await serve(dist, { card: c.card, imp: c.imp });
  // Eigener Server für die Befehle, an der Seite vorbei (die Seite ist an ihn gebunden wie an Tauris IPC).
  const ipc = createServer((req, res) => {
    const kopf = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method === 'OPTIONS') { res.writeHead(204, kopf).end(); return; }
    const stuecke = [];
    req.on('data', (d) => stuecke.push(d));
    req.on('end', async () => {
      const cmd = decodeURIComponent(req.url.slice(1));
      const daten = Buffer.concat(stuecke);
      const eigene = JSON.parse(req.headers['x-kopf'] || '{}');
      const args = req.headers['x-roh'] ? daten : JSON.parse(daten.toString() || '{}');
      f.log.push({ cmd, args: Buffer.isBuffer(args) ? { bytes: args.length } : args, kopf: eigene });
      try {
        if (!befehle[cmd]) { if (!cmd.startsWith('plugin:')) { f.unbekannt.add(cmd); throw fehler('other', `Command ${cmd} not found`); } res.writeHead(200, kopf).end('null'); return; }
        const r = await befehle[cmd](args, eigene);
        if (Buffer.isBuffer(r)) res.writeHead(299, { ...kopf, 'content-type': 'application/octet-stream' }).end(r);
        else res.writeHead(200, { ...kopf, 'content-type': 'application/json' }).end(JSON.stringify(r ?? null));
      } catch (e) {
        if (!e.tauri) console.error(`falsches Tauri, ${cmd}:`, e);
        res.writeHead(500, { ...kopf, 'content-type': 'application/json' }).end(JSON.stringify(e.tauri ?? { code: 'other', detail: String(e) }));
      }
    });
  });
  await new Promise((r) => ipc.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${ipc.address().port}/`;

  let kartenNr = 0;
  /** Steckt eine SD-Karte ein: `inhalt` ein Ordner (Vorgabe: die erfundene Karte), `null`: leer. */
  f.einstecken = async ({ inhalt = c.card, name = 'TONUINO', brief, ...mehr } = {}) => {
    const ordner = join(tmp, `karte${++kartenNr}`);
    if (inhalt) cpSync(inhalt, ordner, { recursive: true, preserveTimestamps: true }); else mkdirSync(ordner);
    const weg = win ? `${brief ?? 'EFGH'[f.laufwerke.length]}:\\` : `/Volumes/${name}${f.laufwerke.some((v) => v.label === name) ? ' 1' : ''}`;
    orte.set(weg, ordner);
    const v = { id: weg, label: name, mountPath: weg, fsType: win ? 'FAT32' : 'msdos', clusterSize: 32768, totalBytes: 16e9, freeBytes: 12e9, removable: true, device: win ? '\\\\.\\PHYSICALDRIVE2' : '/dev/disk4s1', canEject: true, ordner, ...mehr };
    f.laufwerke.push(v);
    await f.melde('volumes-changed', f.laufwerke.map(dto));
    return v;
  };
  /** Zieht sie heraus (ohne Auswerfen). */
  f.ziehen = async (id = f.laufwerke[0]?.id) => {
    f.laufwerke = f.laufwerke.filter((v) => v.id !== id);
    orte.delete(id);
    await f.melde('volumes-changed', f.laufwerke.map(dto));
  };
  /** Dateien aus dem Explorer oder Finder über das Fenster ziehen und an (x, y) loslassen (CSS-Pixel). */
  f.reinziehen = async (paths, { x = 600, y = 400, nurDrueber = false } = {}) => {
    const position = { x, y };
    await f.melde('tauri://drag-enter', { paths, position });
    await f.melde('tauri://drag-over', { position });
    if (nurDrueber) return;
    await dieSeite.waitForTimeout(150);
    await f.melde('tauri://drag-drop', { paths, position });
  };
  f.rausziehen = () => f.melde('tauri://drag-leave', null);
  /** Das X der Titelleiste: Mit einem Hörer fragt die Seite, sonst schließt Tauri. */
  f.fensterZu = async () => { if (await dieSeite.evaluate(() => window.__tauriHoert('tauri://close-requested'))) await f.melde('tauri://close-requested', null); else f.zu = true; };

  /** Öffnet die App. */
  f.seite = async (browser, { groesse = [1366, 860], theme = 'light', warten = true } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, userAgent: UA[os], colorScheme: theme, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
    await ctx.addInitScript(einbauen, { base, plattform: win ? 'Win32' : 'MacIntel' });
    const p = await ctx.newPage();
    dieSeite = p;
    p.fehler = [];
    p.on('pageerror', (e) => p.fehler.push(e.message));
    p.fenster = [];
    ctx.on('page', (x) => p.fenster.push(x.url()));
    await p.goto(`${web.url}bootstrap.html`);
    await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
    if (warten && f.laufwerke.length) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
    await p.waitForTimeout(300);
    return { p, ctx };
  };
  f.ende = async () => { await web.close(); ipc.closeAllConnections?.(); await new Promise((r) => ipc.close(r)); rmSync(tmp, { recursive: true, force: true }); };
  /** Die Dateien, die „Neues Hörspiel“ im Musikordner hat, wie sie die App nennt. */
  f.musik = `${heim}${sep}Musik${sep}Neues Hörspiel`;
  f.lieder = () => readdirSync(join(tmp, 'heim', 'Musik', 'Neues Hörspiel')).filter((n) => n.endsWith('.mp3')).sort().map((n) => `${f.musik}${sep}${n}`);
  if (karte) await f.einstecken();
  return f;
}

/** Zählt und druckt die Prüfungen. */
export function pruefer() {
  let schlecht = 0, alle = 0;
  const ok = (wahr, was, mehr) => { alle++; if (!wahr) schlecht++; console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}${!wahr && mehr !== undefined ? `: ${typeof mehr === 'string' ? mehr : JSON.stringify(mehr)}` : ''}`); return wahr; };
  ok.schluss = () => { console.log(`${alle - schlecht} von ${alle} ok`); return schlecht; };
  return ok;
}
export const SYSTEME = (process.env.SYSTEME ?? 'windows,macos').split(',');
export { basename, dirname };
