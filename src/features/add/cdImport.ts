/**
 * "Von einer CD": what lies in the drive, its titles from MusicBrainz, and
 * the chosen ones read into files that go into the import like picked ones
 * (session.ts), one CD after the other. The state outlives the dialog, so
 * the reading goes on while something else is open. Both surfaces
 * (GTK, src/bs) show it; the words that depend on nothing else are here.
 */
import { computed, signal } from '@preact/signals';
import { isCard, type CardKey } from '../../app/cardkey';
import { formatBytes, formatDuration, plural } from '../../app/format';
import { card, openCardKey, plat, settings } from '../../app/state';
import { holdWhile, writeGuard } from '../../app/writeguard';
import { fileSource } from '../../core/audio/source';
import { cdCover, lookupCd, type CdAlbum } from '../../core/cd/musicbrainz';
import { resetServiceHealth } from '../../core/covers/net';
import type { TrackInfo } from '../../core/library/tags';
import type { ByteSource, CdDisc, CdDrive } from '../../platform/types';
import { coverFetch } from '../box/CoverSearch';
import { recordingBlocked, startsAfresh } from './recordingImport';
import { addSources, resetImport, session, type AddResult } from './session';

export interface CdRow {
  no: number;
  sec: number;
  title: string;
  artist?: string;
  on: boolean;
}

/** The disc in the drive, as the dialog shows it. */
export interface CdShown {
  drive: string;
  toc: string;
  rows: CdRow[];
  /** What MusicBrainz says it may be; `pick` is the one taken, -1 none of them. */
  albums: CdAlbum[];
  pick: number;
  lookup: 'busy' | 'done' | 'failed' | 'off';
  album: string;
  artist: string;
}

/** A disc whose titles are read. */
export interface CdTaken {
  toc: string;
  album: string;
  files: { source: ByteSource; hint: Partial<TrackInfo> }[];
  cover?: ByteSource;
  /** What could not be read, ready to show. */
  faults: string[];
}

export interface CdState {
  /** The dialog is open: the drive is watched while there is no disc. */
  open: boolean;
  /** The folder the titles go to, and the card it is on. */
  folder?: number;
  card?: CardKey;
  drives: CdDrive[];
  /** The drive chosen in the dialog, when there are several. */
  drive?: string;
  freeBytes?: number;
  /** The first look is not over. */
  looking: boolean;
  disc?: CdShown;
  reading?: { title: string; at: number; of: number; fraction: number; leftSec?: number };
  problem?: string;
  taken: CdTaken[];
  /** On the way into the import. */
  adding?: boolean;
}

const START: CdState = { open: false, drives: [], looking: true, taken: [] };
export const cd = signal<CdState>(START);

const set = (patch: Partial<CdState>) => (cd.value = { ...cd.peek(), ...patch });
const setDisc = (patch: Partial<CdShown>) => {
  const d = cd.peek().disc;
  if (d) set({ disc: { ...d, ...patch } });
};

/** True where the computer's drive can be read: the desktop apps. */
export const cdOffered = () => !!plat().cd;

// Closing the app asks first: what was read lives only as long as the app.
holdWhile(writeGuard, 'selection', () => !!cd.value.reading || cd.value.taken.length > 0);

const BYTES_PER_SEC = 176_400;
/** How often an empty drive is looked at. */
const WATCH_MS = 2000;

/** Files read already, by disc and number: reading again after a stop goes on where it was. */
const kept = new Map<string, { source: ByteSource; badSec: number }>();
const keyOf = (toc: string, no: number) => `${toc}#${no}`;
const drop = (source: ByteSource) => void plat().cd?.remove(source).catch(() => undefined);

function dropKept(except?: string) {
  for (const [k, f] of kept) {
    if (except !== undefined && k.startsWith(`${except}#`)) continue;
    kept.delete(k);
    drop(f.source);
  }
}

// ---------------------------------------------------------------- looking

let timer: ReturnType<typeof setTimeout> | undefined;
let asking: AbortController | undefined;
let reader: AbortController | undefined;
/** Counts looks, so a late answer does not undo a newer one. */
let turn = 0;

/** The dialog opens, for a folder or for a new one. What is being read or was read stays. */
export function openCd(folder?: number) {
  const s = cd.peek();
  const busy = s.reading || s.taken.length || s.adding;
  set({ open: true, ...(busy ? {} : { folder, card: openCardKey(), problem: undefined, looking: !s.disc }) });
  if (!s.reading) void look();
}

export function closeCd() {
  set({ open: false });
  clearTimeout(timer);
  // Stopped and closed: what was read of this disc is not worth its hundreds of megabytes.
  if (!cd.peek().reading) dropKept();
}

/** Looks at the drives now. While there is nothing to read it looks again by itself. */
export async function look(): Promise<void> {
  clearTimeout(timer);
  const access = plat().cd;
  if (!access || cd.peek().reading) return;
  const mine = ++turn;
  let drives = cd.peek().drives;
  let freeBytes = cd.peek().freeBytes;
  try {
    const r = await access.look();
    drives = r.drives;
    freeBytes = r.freeBytes;
  } catch (e) {
    console.error('CD drives', e);
  }
  if (mine !== turn || cd.peek().reading) return;
  const s = cd.peek();
  set({ drives, freeBytes, looking: false });
  // A disc that was just read does not come up again until another one is in.
  const done = (d: CdDrive) => s.taken.some((t) => t.toc === d.disc?.toc);
  const at = drives.find((d) => d.id === s.drive && d.disc && !done(d)) ?? drives.find((d) => d.disc && !done(d));
  if (!at?.disc) {
    asking?.abort();
    set({ disc: undefined });
  } else if (at.disc.toc !== s.disc?.toc || at.id !== s.disc.drive) show(at.id, at.disc);
  if (cd.peek().open && !cd.peek().disc) timer = setTimeout(() => void look(), WATCH_MS);
}

/** Several drives with a disc: shows the one of `id`. */
export function chooseDrive(id: string) {
  const d = cd.peek().drives.find((x) => x.id === id);
  set({ drive: id });
  if (d?.disc) show(d.id, d.disc);
}

function show(drive: string, disc: CdDisc) {
  dropKept(disc.toc);
  const before = cd.peek().taken.at(-1);
  set({
    problem: undefined,
    disc: {
      drive, toc: disc.toc, albums: [], pick: -1, lookup: 'off',
      rows: disc.tracks.map((t, i) => ({ ...t, title: `Titel ${i + 1}`, on: true })),
      // The next disc of the same box, when nobody knows it: into the same album.
      album: before?.album ?? '', artist: before?.files[0]?.hint.albumArtist ?? '',
    },
  });
  if (settings.peek().findCovers) void ask();
}

/** Asks MusicBrainz what the disc is. Also the button, after a failure or with the setting off. */
export async function ask(again = false): Promise<void> {
  const d = cd.peek().disc;
  if (!d) return;
  asking?.abort();
  const mine = (asking = new AbortController());
  if (again) resetServiceHealth();
  setDisc({ lookup: 'busy' });
  try {
    const albums = await lookupCd(d.toc, d.rows.map((r) => ({ no: r.no, sec: r.sec })), { fetchFn: coverFetch, signal: mine.signal });
    if (mine.signal.aborted) return;
    setDisc({ albums, lookup: 'done' });
    // A name typed in the meantime stays.
    if (albums.length && cd.peek().disc?.album === d.album && !cd.peek().reading) chooseAlbum(likeliest(albums));
  } catch (e) {
    if (mine.signal.aborted) return;
    console.error('MusicBrainz', e);
    setDisc({ lookup: 'failed' });
  }
}

/** With a box: the album the last disc belongs to, when it is among them. */
function likeliest(albums: CdAlbum[]): number {
  const before = cd.peek().taken.at(-1)?.album;
  const i = albums.findIndex((a) => a.title === before);
  return i < 0 ? 0 : i;
}

/** Takes titles and names of one of the albums found; -1: none of them, "Titel 1" and so on. */
export function chooseAlbum(pick: number) {
  const d = cd.peek().disc;
  if (!d) return;
  const a = d.albums[pick];
  setDisc({
    pick: a ? pick : -1,
    album: a?.title ?? '',
    artist: a?.artist ?? '',
    rows: d.rows.map((r, i) => ({ no: r.no, sec: r.sec, on: r.on, title: a?.tracks[i]?.title || `Titel ${i + 1}`, ...(a?.tracks[i]?.artist ? { artist: a.tracks[i].artist } : {}) })),
  });
}

export const setAlbum = (album: string) => setDisc({ album });
export const setArtist = (artist: string) => setDisc({ artist });
export const setRow = (no: number, on: boolean) => setDisc({ rows: cd.peek().disc?.rows.map((r) => (r.no === no ? { ...r, on } : r)) ?? [] });
export const setAllRows = (on: boolean) => setDisc({ rows: cd.peek().disc?.rows.map((r) => ({ ...r, on })) ?? [] });

/** One of the albums found, for the list: "Album (CD 2 von 3, 2005)". */
export const albumLabel = (a: CdAlbum) => {
  const more = [a.discs > 1 ? `CD ${a.disc} von ${a.discs}` : '', a.year ?? ''].filter(Boolean).join(', ');
  return [a.artist, a.title].filter(Boolean).join(': ') + (more ? ` (${more})` : '');
};

// ---------------------------------------------------------------- reading

const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;
const safe = (t: string) => t.replace(/[/\\:*?"<>|\0]/g, ' ').replace(/\s+/g, ' ').trim();

/** Reads the chosen titles. Resolves when the disc is read, or the reading stopped (see `problem`). */
export async function readCd(): Promise<void> {
  const access = plat().cd;
  const s = cd.peek();
  const d = s.disc;
  const rows = d?.rows.filter((r) => r.on) ?? [];
  if (!access || !d || !rows.length || s.reading) return;
  clearTimeout(timer);
  turn++;
  if (d.lookup === 'busy') {
    asking?.abort();
    setDisc({ lookup: 'off' });
  }
  const missing = rows.filter((r) => !kept.has(keyOf(d.toc, r.no)));
  const need = missing.reduce((n, r) => n + r.sec, 0) * BYTES_PER_SEC;
  if (s.freeBytes !== undefined && s.freeBytes < need + 100e6) {
    set({ problem: `Auf dem Computer ist zu wenig Platz: ${formatBytes(s.freeBytes)} frei, ${formatBytes(need + 100e6)} nötig.` });
    return;
  }
  const mine = (reader = new AbortController());
  const total = rows.reduce((n, r) => n + r.sec, 0);
  const album = d.album.trim() || 'CD';
  const artist = d.artist.trim();
  const found = d.albums[d.pick];
  // Of discs nobody knows, the n-th of the same album is its n-th.
  const discNo = found && found.discs > 1 ? found.disc : s.taken.filter((t) => t.album === album).length + 1;
  const dir = `${safe(album) || 'CD'}${discNo > 1 ? ` CD ${discNo}` : ''}`;
  const cover = found?.hasCover ? cdCover(found, { fetchFn: coverFetch, signal: mine.signal }) : undefined;
  const taken: CdTaken = { toc: d.toc, album, files: [], faults: [] };
  const started = Date.now();
  let before = 0;
  let had = 0;
  let current = '';
  try {
    for (const [i, r] of rows.entries()) {
      mine.signal.throwIfAborted();
      current = r.title;
      const tell = (f: number) => {
        if (mine.signal.aborted) return;
        const sec = before + f * r.sec;
        const read = sec - had;
        // The first seconds say nothing: the drive is still getting up to speed.
        const leftSec = read > 60 ? ((Date.now() - started) / 1000 / read) * (total - sec) : undefined;
        set({ reading: { title: r.title, at: i + 1, of: rows.length, fraction: total ? sec / total : 0, leftSec } });
      };
      tell(0);
      const key = keyOf(d.toc, r.no);
      let file = kept.get(key);
      const name = `${String(r.no).padStart(2, '0')} ${safe(r.title) || `Titel ${r.no}`}.wav`;
      const names = { name, relativePath: `${dir}/${name}` };
      if (file) {
        had += r.sec;
        // The names may be others than at the first start.
        file = { ...file, source: access.named(file.source, names) };
        kept.set(key, file);
      } else {
        if (i === 0) set({ problem: undefined });
        try {
          file = await access.read(d.drive, d.toc, r.no, { ...names, signal: mine.signal, onProgress: tell });
          kept.set(key, file);
        } catch (e) {
          if (codeOf(e) !== 'unreadable') throw e;
          taken.faults.push(`„${r.title}“ ist nicht lesbar.`);
        }
      }
      if (file) {
        if (file.badSec) taken.faults.push(file.badSec < 1 ? `In „${r.title}“ fehlt ein kurzes Stück.` : `In „${r.title}“ fehlen ${plural(Math.round(file.badSec), 'Sekunde', 'Sekunden')}.`);
        taken.files.push({
          source: file.source,
          hint: { title: r.title, album, ...(r.artist || artist ? { artist: r.artist || artist } : {}), ...(artist ? { albumArtist: artist } : {}), trackNo: r.no, discNo, ...(found && found.discs > 1 ? { discOf: found.discs } : {}), durationSec: r.sec },
        });
      }
      before += r.sec;
    }
  } catch (e) {
    // Stopped: perhaps the next reading runs already.
    if (mine.signal.aborted) return;
    set({ reading: undefined });
    console.error('Reading the CD', e);
    const code = codeOf(e);
    if (code === 'disc-gone' || code === 'disc-changed') set({ disc: undefined });
    set({ problem: code === 'disc-gone' ? 'Die CD ist nicht mehr im Laufwerk.' : code === 'disc-changed' ? 'Im Laufwerk liegt jetzt eine andere CD.' : `„${current}“ ließ sich nicht einlesen: ${e instanceof Error ? e.message : String(e)}` });
    if (cd.peek().open) void look();
    return;
  }
  if (!taken.files.length) {
    set({ reading: undefined, problem: 'Diese CD lässt sich nicht lesen. Sie ist zerkratzt, verschmutzt oder kopiergeschützt.' });
    return;
  }
  const picture = await cover;
  // Stopped or thrown away while the cover was on its way.
  if (mine.signal.aborted) return;
  if (picture) taken.cover = fileSource(new Blob([picture as BlobPart]), picture[0] === 0x89 ? 'cover.png' : 'cover.jpg', `${dir}/cover.${picture[0] === 0x89 ? 'png' : 'jpg'}`);
  for (const f of taken.files) for (const [k, v] of kept) if (v.source === f.source) kept.delete(k);
  dropKept();
  set({ reading: undefined, disc: undefined, problem: undefined, taken: [...cd.peek().taken, taken] });
  // The open tray says: done, and makes room for the next one.
  await access.eject(d.drive).catch((e: unknown) => console.error('Eject', e));
  if (cd.peek().open) void look();
}

/** Stops the reading. Titles that are read already stay for the next start. */
export function stopCd() {
  reader?.abort();
  set({ reading: undefined });
}

/** Throws away what was read and is not in the import yet. */
export function discardCd() {
  stopCd();
  asking?.abort();
  clearTimeout(timer);
  turn++;
  for (const t of cd.peek().taken) for (const f of t.files) drop(f.source);
  dropKept();
  cd.value = { ...START, open: cd.peek().open };
}

/** The folder the titles go to. With another card in by now, its number means another album there: then a new one. */
export const cdFolder = computed(() => (cd.value.folder && cd.value.card && isCard(card.value, cd.value.card) ? cd.value.folder : undefined));

/** Why the titles cannot go into the import now; null when they can. */
export const cdBlocked = computed(() => (card.value?.status !== 'ready' || !card.value.scan ? 'Keine SD-Karte geöffnet.' : recordingBlocked(session.value, cdFolder.value)));

/** Hands what was read to the import. Throws the reason when it cannot; the files stay then. */
export async function takeCd(): Promise<AddResult | null> {
  const { taken } = cd.peek();
  const folder = cdFolder.peek();
  if (!taken.length || cd.peek().adding) return null;
  const blocked = cdBlocked.peek();
  if (blocked) throw new Error(blocked);
  set({ adding: true });
  dropKept();
  try {
    if (startsAfresh(session.peek(), folder) && session.peek().phase !== 'reading') resetImport(folder);
    const files = taken.flatMap((t) => t.files);
    const done = addSources(taken.flatMap((t) => [...t.files.map((f) => f.source), ...(t.cover ? [t.cover] : [])]), {
      hints: new Map(files.map((f) => [f.source, f.hint])),
      release: () => files.forEach((f) => drop(f.source)),
    });
    // From here on the import owns the files.
    cd.value = { ...START, open: cd.peek().open };
    return await done;
  } finally {
    set({ adding: false });
  }
}

// ---------------------------------------------------------------- words

/** What the dialog says while there is no disc to show. */
export function emptyText(s: Pick<CdState, 'drives' | 'looking' | 'taken'>): { title: string; text?: string; busy?: boolean } {
  if (s.looking) return { title: 'CD wird gesucht …', busy: true };
  const has = (status: CdDrive['status']) => s.drives.some((d) => d.status === status);
  if (has('loading')) return { title: 'CD wird gelesen …', busy: true };
  if (s.taken.length) return { title: takenText(s.taken), text: 'Die nächste CD kann ins Laufwerk.' };
  if (!s.drives.length) return { title: 'Kein CD-Laufwerk gefunden', text: 'Auch ein Laufwerk mit USB-Kabel geht.' };
  if (has('denied')) return { title: 'Das CD-Laufwerk ist gesperrt', text: 'Dieses Benutzerkonto darf es nicht benutzen.' };
  if (has('busy')) return { title: 'Das CD-Laufwerk ist belegt', text: 'Ein anderes Programm benutzt es gerade.' };
  if (has('data')) return { title: 'Keine Musik-CD', text: 'Dateien auf einer CD kommen über „Dateien auswählen“ dazu.' };
  return { title: 'Keine CD im Laufwerk' };
}

/** "12 Titel eingelesen", "2 CDs mit 24 Titeln eingelesen". */
export function takenText(taken: readonly CdTaken[]): string {
  const n = taken.reduce((sum, t) => sum + t.files.length, 0);
  return taken.length > 1 ? `${taken.length} CDs mit ${n} Titeln eingelesen` : `${n} Titel eingelesen`;
}

/** "3 von 12, noch etwa 4 Minuten". */
export function readingText(r: NonNullable<CdState['reading']>): string {
  const left = r.leftSec === undefined ? '' : r.leftSec < 60 ? ', noch unter einer Minute' : `, noch etwa ${plural(Math.ceil(r.leftSec / 60), 'Minute', 'Minuten')}`;
  return `${r.at} von ${r.of}${left}`;
}

/** "9 von 12 Titeln, 41 Minuten" under the list. */
export function chosenText(rows: readonly CdRow[]): string {
  const on = rows.filter((r) => r.on);
  return `${on.length === rows.length ? plural(rows.length, 'Titel', 'Titel') : `${on.length} von ${rows.length} Titeln`}, ${formatDuration(on.reduce((n, r) => n + r.sec, 0))}`;
}
