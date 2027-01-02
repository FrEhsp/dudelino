/**
 * A made-up SD card for the speed comparison, a full one:
 * 48 folders (music albums, a few long audio books, one folder without a
 * cover), the full system announcements in mp3/ and advert/, a catalog and
 * a cover zip as the app writes them. Built once with ffmpeg and kept
 * (BENCH_TMP/card-<version>); the files hold real MP3 frames, short ones
 * except the first title of the long audio book, which runs ten minutes
 * (for the player: playing and seeking).
 *
 * Also a few MP3 files for the import measurement (BENCH_TMP/import-<version>).
 *
 *   node web/scripts/bench/card.mjs        prints the folders
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BEISPIEL, NAME } from './beispiel/liste.mjs';
import { KINDERZIMMER, KINDERZIMMER_NAME } from './beispiel/kinderzimmer.mjs';

const VERSION = 5;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BENCH_TMP = process.env.BENCH_TMP ?? '/tmp/tonuino-bench';

/** The folder that holds the ten-minute title and the longest track list. */
export const LONG_FOLDER = 16;
/** The folder with many short titles for the import (it does not exist on the card). */
export const IMPORT_TRACKS = 24;

/** BENCH_CARD=kinderzimmer: the card for the pictures on the GitHub page (beispiel/kinderzimmer.mjs), covers from the network. */
const ZIMMER = process.env.BENCH_CARD === 'kinderzimmer';
/** BENCH_CARD=beispiel: old fairy tales with free pictures (beispiel/liste.mjs). */
const SCHAU = ZIMMER || process.env.BENCH_CARD === 'beispiel';
const SCHAU_LISTE = ZIMMER ? KINDERZIMMER : BEISPIEL;

const KINDS = ['musik', 'lieder', 'hoerspiel', 'hoerbuch'];
const NAMES = ['Testalbum', 'Übungslieder zum Mitsingen', 'Hörspiel mit Umlauten: Ähre, Öl und Übermut', 'Ein Hörbuch mit einem besonders langen Titel (ungekürzte Lesung)'];
const ARTISTS = ['Testband', 'Diverse Interpreten', 'Sprecherin Eins', 'Sprecher Zwei'];
/** A full card of generated folders: title, artist, kind, number of tracks; every kind, short and long names. */
const FOLDERS = Array.from({ length: 48 }, (_, i) => [`${NAMES[i % 4]} ${i + 1}`, ARTISTS[i % 4], KINDS[i % 4], i % 16 === 15 ? 100 : 10 + ((i * 7) % 25)]);

const FAT_TIME = new Date('2025-11-02T10:00:00Z');

function ffmpeg(args) {
  execFileSync('nice', ['-n', '15', 'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', ...args]);
}

/** An MP3 of `seconds` with a tone that differs per `seed`, mono 32 kbit/s, with an ID3 title. */
function mp3(path, seconds, seed, title) {
  const freq = 220 + ((seed * 37) % 600);
  ffmpeg(['-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${seconds}`, '-ac', '1', '-ar', '22050', '-b:a', '32k', '-metadata', `title=${title}`, '-id3v2_version', '3', path]);
}

function jpeg(path, seed) {
  const hue = (seed * 47) % 360;
  ffmpeg(['-f', 'lavfi', '-i', `testsrc2=size=600x600:rate=1,hue=h=${hue}:s=1.4`, '-frames:v', '1', '-q:v', '4', path]);
}

/** The cover of a Deezer album, 1000 x 1000. */
async function deezerCover(album) {
  const r = await fetch(`https://api.deezer.com/album/${album}/image?size=xl`);
  if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw new Error(`cover ${album}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

function fatTimes(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) fatTimes(p);
    utimesSync(p, FAT_TIME, FAT_TIME);
  }
  utimesSync(dir, FAT_TIME, FAT_TIME);
}

/** A ZIP with stored entries, as the app writes its cover file (via JSZip from the repo). */
async function coverZip(covers) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const [name, bytes] of [...covers].sort()) zip.file(name, bytes, { binary: true, date: new Date(0) });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
}

async function buildCard(dir) {
  const tmp = `${dir}.part`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const base = join(tmp, '.base');
  mkdirSync(base);
  // A handful of short MP3s, copied as titles (the content does not matter, the frames are real).
  const shorts = [0, 1, 2, 3].map((k) => {
    const p = join(base, `short${k}.mp3`);
    mp3(p, 20 + k * 3, k, `Titel ${k}`);
    return readFileSync(p);
  });
  const longPath = join(base, 'long.mp3');
  mp3(longPath, 600, 99, 'Kapitel 1');
  const long = readFileSync(longPath);
  const announce = join(base, 'announce.mp3');
  mp3(announce, 1, 7, 'Ansage');
  const announceBytes = readFileSync(announce);

  const catalog = {
    app: 'tonuino-studio',
    format: 1,
    id: '6f0e2c1a-bench-4c1d-9d4e-tonuinobench',
    name: ZIMMER ? KINDERZIMMER_NAME : SCHAU ? NAME : 'Messkarte',
    profile: 'tng',
    folders: {},
    extraCards: [],
    updatedAt: FAT_TIME.getTime(),
  };
  const covers = new Map();
  const list = SCHAU ? SCHAU_LISTE.map(([n, title, artist, kind, bild, titel]) => [title, artist, kind, titel.length, n, bild, titel]) : FOLDERS.map((f, i) => [...f, i + 1, undefined]);
  for (const [title, artist, kind, count, n, bild, titel] of list) {
    const name = String(n).padStart(2, '0');
    mkdirSync(join(tmp, name));
    const tracks = [];
    let bytes = 0;
    for (let t = 1; t <= count; t++) {
      const file = `${String(t).padStart(3, '0')}.mp3`;
      const data = !SCHAU && n === LONG_FOLDER && t === 1 ? long : shorts[(n + t) % shorts.length];
      writeFileSync(join(tmp, name, file), data);
      bytes += data.length;
      const chapter = titel ? titel[t - 1] : kind === 'hoerbuch' || kind === 'hoerspiel' ? `Kapitel ${t}` : `Lied Nummer ${t} aus ${title}`;
      tracks.push({ file, title: chapter, durationSec: !SCHAU && n === LONG_FOLDER && t === 1 ? 600 : (SCHAU && !ZIMMER && kind !== 'lieder' ? 380 : 140) + ((t * 37 + n) % 160), size: data.length });
    }
    const entry = { title, artist, kind, card: { mode: kind === 'hoerbuch' ? 5 : 2 }, tracks, fingerprint: `${count}:${bytes}`, addedAt: FAT_TIME.getTime(), updatedAt: FAT_TIME.getTime() };
    // Folder 09 has no cover, as happens on real cards.
    if (SCHAU ? !!bild : n !== 9) {
      const cover = join(base, `${name}.jpg`);
      if (ZIMMER) writeFileSync(cover, await deezerCover(bild));
      else if (SCHAU) writeFileSync(cover, readFileSync(join(ROOT, 'scripts', 'bench', 'beispiel', `${bild}.jpg`)));
      else jpeg(cover, n);
      covers.set(`${name}.jpg`, readFileSync(cover));
      entry.cover = `${name}.jpg`;
      entry.coverSource = 'iTunes';
    }
    catalog.folders[name] = entry;
  }
  // System announcements as the TNG set brings them.
  mkdirSync(join(tmp, 'mp3'));
  mkdirSync(join(tmp, 'advert'));
  for (let k = 1; k <= (SCHAU ? 999 : 320); k++) writeFileSync(join(tmp, 'mp3', `${String(k).padStart(4, '0')}.mp3`), announceBytes);
  for (let k = 1; k <= (SCHAU ? 326 : 262); k++) writeFileSync(join(tmp, 'advert', `${String(k).padStart(4, '0')}.mp3`), announceBytes);
  writeFileSync(join(tmp, 'tonuino-studio.json'), JSON.stringify(catalog, null, 1) + '\n');
  writeFileSync(join(tmp, 'tonuino-studio-covers.zip'), await coverZip(covers));
  rmSync(base, { recursive: true, force: true });
  fatTimes(tmp);
  rmSync(dir, { recursive: true, force: true });
  renameSync(tmp, dir);
}

function buildImport(dir) {
  const tmp = `${dir}.part`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  // An album as one gets it: 24 titles of about two minutes each, 128 kbit/s stereo (about 2 MB each).
  for (let t = 1; t <= IMPORT_TRACKS; t++) {
    const p = join(tmp, `${String(t).padStart(2, '0')} - Messlied ${t}.mp3`);
    const freq = 300 + t * 20;
    ffmpeg(['-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${110 + t}`, '-ac', '2', '-ar', '44100', '-b:a', '128k', '-metadata', `title=Messlied ${t}`, '-metadata', 'album=Messalbum', '-metadata', 'artist=Messband', '-metadata', `track=${t}`, '-id3v2_version', '3', p]);
  }
  rmSync(dir, { recursive: true, force: true });
  renameSync(tmp, dir);
}

/** Every file below `dir`: path, size, time; sorted like the card lists them (FAT order is the order of writing). */
export function indexOf(dir) {
  const out = [];
  const walk = (at) => {
    for (const name of readdirSync(at).sort()) {
      const p = join(at, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        out.push({ path: relative(dir, p), dir: true });
        walk(p);
      } else out.push({ path: relative(dir, p), size: st.size, mtime: st.mtimeMs });
    }
  };
  walk(dir);
  return out;
}

/** Builds what is missing and returns where card and import files are. */
export async function ensureCard() {
  mkdirSync(BENCH_TMP, { recursive: true });
  const card = join(BENCH_TMP, `card-${VERSION}${ZIMMER ? '-kinderzimmer' : SCHAU ? '-beispiel' : ''}`);
  const imp = join(BENCH_TMP, `import-${VERSION}`);
  if (!existsSync(join(card, 'tonuino-studio.json'))) await buildCard(card);
  if (!existsSync(imp)) buildImport(imp);
  const files = indexOf(card);
  const bytes = files.reduce((a, f) => a + (f.size ?? 0), 0);
  const tag = createHash('sha1').update(JSON.stringify(files)).digest('hex').slice(0, 8);
  return { card, imp, folders: SCHAU ? SCHAU_LISTE.length : FOLDERS.length, files: files.filter((f) => !f.dir).length, bytes, tag };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const c = await ensureCard();
  console.log(JSON.stringify(c, null, 1));
}
