/**
 * What was deleted from a card and can come back: before a folder or single tracks go,
 * their files, names and cover are copied to the computer. "Rückgängig" and "Gelöschtes zurückholen …" put them back.
 *
 * Here is only the logic, on a Dir each app chooses (Linux: the cache folder; a browser: its own storage).
 * The run on the open card is in features/box/trashRun.ts.
 *
 * In that folder: <card id>/<entry id>/ with "dateien/" (the files under their names), "cover/" and MANIFEST. The
 * manifest is written last, once every copy was read back and compared. A folder without one is a copy that never
 * finished: nothing was deleted for it yet.
 */
import type { Dir } from '../../platform/types';
import { crc32 } from '../zip/crc32';
import { emptyEntry, trackRows, type Catalog, type CatalogFolder, type CatalogTrack, type ExtraCard } from './catalog';
import { coverMimeType, coversInUse, freeCoverName, type CoverMap } from './covers';
import { modeByCode } from './modes';
import { blocker } from './movetracks';
import { copyChecked, PACK_STAGE_SUFFIX } from './pack';
import { entryOrder } from './package';
import { crcOfSource } from './rebuild';
import { renumberTargets } from './repair';
import { folderName, isJunk, MAX_TRACKS, type SdFolder, type SdScan } from './sd';

/** Fixed limits, no setting: so long and so much stays, the oldest goes first. */
export const TRASH_DAYS = 30;
export const TRASH_MAX_BYTES = 2 * 1024 ** 3;
/** Room that stays free on the computer's disk. */
export const TRASH_RESERVE = 200 * 1024 ** 2;

const MANIFEST = 'eintrag.json';
const FILES = 'dateien';
const COVERS = 'cover';
const FORMAT = 1;
const DAY = 86_400_000;
/** A copy without a manifest is given up after this; until then it may still be running (another window). */
const UNFINISHED_MS = 3_600_000;
/** Room a file takes on the card: whole clusters, 32 KB on a card formatted as the box wants it. */
const CLUSTER = 32 * 1024;

export interface TrashFile {
  /** Below the folder, "001.mp3" or "Bonus/001.mp3". */
  path: string;
  size: number;
  crc32: number;
}

/** A track of the folder as it was before: where a deleted one belongs is told by its neighbours. */
export interface TrackBefore {
  name: string;
  size: number;
  title: string;
}

export interface TrashEntry {
  id: string;
  /** Catalog id of the card, the same for the card and its working copy. */
  catalogId: string;
  deletedAt: number;
  /** A whole folder, or single tracks out of one. */
  kind: 'folder' | 'tracks';
  /** Its number then. */
  folder: number;
  /** The folder's title then. */
  title: string;
  /** Titles of the deleted tracks (kind "tracks"), in order. */
  titles: string[];
  /** Tracks deleted. */
  trackCount: number;
  files: TrashFile[];
  /** The folder was on the card without a file (not only in the list). */
  empty?: true;
  /** Kind "tracks": all tracks of the folder before, in order. */
  before: TrackBefore[];
  /** The folder's names and settings; for single tracks its list holds only those. Missing: the catalog did not know the folder. */
  entry?: CatalogFolder;
  /** Special cards that went with the folder, or that play one of the single tracks. */
  cards: ExtraCard[];
  covers: { name: string; file: string; size: number; crc32: number }[];
}

/** Bytes an entry takes on the computer. */
export const trashBytes = (e: Pick<TrashEntry, 'files' | 'covers'>): number => [...e.files, ...e.covers].reduce((n, f) => n + f.size, 0);

/** Whether so much can be kept: more than the trash holds at all, or no room on the disk (`free` unknown: tried). */
export function trashRoom(bytes: number, free?: number): 'ok' | 'size' | 'space' {
  if (bytes > TRASH_MAX_BYTES) return 'size';
  return free !== undefined && free < bytes + TRASH_RESERVE ? 'space' : 'ok';
}

/** The copy for the trash did not come about. Nothing was deleted. */
export class TrashError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'TrashError';
  }
}

const lower = (s: string) => s.toLowerCase();
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const text = (v: unknown) => new TextEncoder().encode(JSON.stringify(v, null, 1));
/** Folder name for a card id. An id comes from the card, so it may say anything. */
const cardDir = (catalogId: string) => catalogId.replace(/[^A-Za-z0-9-]/g, '_').slice(0, 80) || '_';

/** Opens the folders of paths ("Bonus/001.mp3") once each. */
function pathsIn(root: Dir, create: boolean) {
  const seen = new Map<string, Promise<Dir>>([['', Promise.resolve(root)]]);
  const dir = (path: string): Promise<Dir> => {
    const known = seen.get(path);
    if (known) return known;
    const cut = path.lastIndexOf('/');
    const d = dir(cut < 0 ? '' : path.slice(0, cut)).then((up) => up.dir(path.slice(cut + 1), { create }));
    seen.set(path, d);
    return d;
  };
  return async (path: string): Promise<{ dir: Dir; name: string }> => {
    const cut = path.lastIndexOf('/');
    return { dir: await dir(cut < 0 ? '' : path.slice(0, cut)), name: path.slice(cut + 1) };
  };
}

/** Every file below `dir` but junk, in the order the box finds them. */
async function filesBelow(dir: Dir, prefix = ''): Promise<{ path: string; size: number }[]> {
  const out: { path: string; size: number }[] = [];
  const list = (await dir.list()).filter((e) => !isJunk(e.name)).sort((a, b) => entryOrder(a.name, b.name));
  for (const e of list) if (e.kind === 'file') out.push({ path: prefix + e.name, size: e.size ?? (await dir.source(e.name)).size });
  for (const e of list) if (e.kind === 'directory') out.push(...(await filesBelow(await dir.dir(e.name), `${prefix}${e.name}/`)));
  return out;
}

/* ------------------------------------------------------------------ keep */

export interface KeepInput {
  catalogId: string;
  catalog: Pick<Catalog, 'folders' | 'extraCards'> | null;
  covers: CoverMap;
  scan: SdScan;
  folder: number;
  /** Single tracks by file name; missing: the whole folder. */
  files?: readonly string[];
  /** The tracks as the app shows them, for titles the catalog does not know. */
  rows?: readonly { file: string; title: string }[];
}

/**
 * Copies a folder or single tracks of it from the card into the trash. Resolves once everything is there, read back
 * and compared; only then may anything go from the card. Fails with a TrashError, or with the reason of `signal`.
 * What was copied so far is removed again then.
 */
export async function keepInTrash(trash: Dir, card: Dir, what: KeepInput, opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; now?: number } = {}): Promise<TrashEntry> {
  const now = opts.now ?? Date.now();
  const name = folderName(what.folder);
  const onCard = what.scan.folders.find((f) => f.number === what.folder);
  const known = what.catalog?.folders[name];
  const id = `${now}-${name}-${Math.random().toString(36).slice(2, 8)}`;
  let home: Dir | undefined;
  try {
    opts.signal?.throwIfAborted();
    const src = onCard ? await card.dir(name) : null;
    const all = src ? await filesBelow(src) : [];
    const wanted = what.files && new Set(what.files.map(lower));
    const files = wanted ? all.filter((f) => wanted.has(lower(f.path))) : all;
    if (wanted && files.length !== wanted.size) throw new Error(`In Ordner ${name} hat sich etwas geändert. SD-Karte neu einlesen.`);
    const bytes = files.reduce((n, f) => n + f.size, 0);
    if (bytes > TRASH_MAX_BYTES) throw new Error('Das ist zu groß für den Papierkorb.');

    home = await trash.dir(cardDir(what.catalogId), { create: true });
    const dir = await home.dir(id, { create: true });
    const kept: TrashFile[] = [];
    let done = 0;
    if (src && files.length) {
      const from = pathsIn(src, false);
      const to = pathsIn(await dir.dir(FILES, { create: true }), true);
      for (const f of files) {
        opts.signal?.throwIfAborted();
        const a = await from(f.path);
        const b = await to(f.path);
        const crc = await copyChecked(a.dir, a.name, b.dir, b.name, opts.signal, (n) => opts.onProgress?.(done + n, bytes));
        kept.push({ path: f.path, size: f.size, crc32: crc });
        done += f.size;
        opts.onProgress?.(done, bytes);
      }
    }

    // With single tracks go the cards that play just one of them (cardsAfterOrder takes them off the list).
    const numbers = new Set((what.files ?? []).map((f) => Number(/^\d+/.exec(f)?.[0] ?? 0)));
    const cards = (what.catalog?.extraCards ?? []).filter((x) => x.folder === what.folder && (!wanted || (modeByCode(x.mode)?.params === 'track' && numbers.has(x.special))));
    const covers: TrashEntry['covers'] = [];
    for (const cover of new Set([known?.cover, ...cards.map((x) => x.cover)])) {
      const data = cover ? what.covers.get(cover) : undefined;
      if (!cover || !data) continue;
      const pictures = await dir.dir(COVERS, { create: true });
      const file = String(covers.length + 1);
      const crc = crc32(data);
      await pictures.write(file, data);
      if (crc32(await pictures.read(file)) !== crc) throw new Error('Das Cover kam nicht heil an.');
      covers.push({ name: cover, file, size: data.length, crc32: crc });
    }

    const shown = new Map((what.rows ?? []).map((r) => [lower(r.file), r.title]));
    const rows = onCard ? trackRows(onCard, known) : [];
    const titleOf = (r: { file: string; title: string }) => known?.tracks.find((t) => lower(t.file) === lower(r.file))?.title?.trim() || shown.get(lower(r.file)) || r.title;
    const gone = wanted ? rows.filter((r) => wanted.has(lower(r.file))) : rows;
    const entry: TrashEntry = {
      id,
      catalogId: what.catalogId,
      deletedAt: now,
      kind: wanted ? 'tracks' : 'folder',
      folder: what.folder,
      title: known?.title.trim() || `Ordner ${name}`,
      titles: wanted ? gone.map(titleOf) : [],
      trackCount: gone.length,
      files: kept,
      ...(src && !wanted && !files.length ? { empty: true as const } : {}),
      before: wanted ? rows.map((r) => ({ name: r.file, size: r.size, title: titleOf(r) })) : [],
      cards: structuredClone(cards),
      covers,
      ...(known || wanted ? { entry: wanted ? { ...structuredClone(known ?? emptyEntry(what.folder)), tracks: tracksOf(known, gone.map((r) => ({ ...r, title: titleOf(r) }))) } : structuredClone(known!) } : {}),
    };
    opts.signal?.throwIfAborted();
    const manifest = text({ app: 'tonuino-studio', art: 'papierkorb', format: FORMAT, ...entry });
    await dir.write(MANIFEST, manifest);
    if (crc32(await dir.read(MANIFEST)) !== crc32(manifest)) throw new Error('Die Liste dazu kam nicht heil an.');
    return entry;
  } catch (e) {
    await home?.remove(id, { recursive: true }).catch(() => undefined);
    if (opts.signal?.aborted) throw opts.signal.reason ?? e;
    throw new TrashError(messageOf(e), { cause: e });
  }
}

function tracksOf(known: CatalogFolder | undefined, rows: readonly { file: string; size: number; title: string; durationSec?: number }[]): CatalogTrack[] {
  return rows.map((r) => {
    const t = known?.tracks.find((x) => lower(x.file) === lower(r.file));
    return { ...(t ? structuredClone(t) : {}), file: r.file, title: r.title, durationSec: t?.durationSec ?? r.durationSec, size: r.size };
  });
}

/* ------------------------------------------------------------------ list, limits */

async function readEntry(home: Dir, id: string): Promise<TrashEntry | null> {
  const dir = await home.dir(id);
  if (!(await dir.exists(MANIFEST))) return null;
  let raw: Partial<TrashEntry> & { format?: number };
  try {
    raw = JSON.parse(new TextDecoder().decode(await dir.read(MANIFEST)));
  } catch (e) {
    if (e instanceof SyntaxError) return null;
    throw e;
  }
  if (raw.format !== FORMAT || typeof raw.deletedAt !== 'number' || typeof raw.folder !== 'number' || !Array.isArray(raw.files) || !Array.isArray(raw.covers)) return null;
  return { ...(raw as TrashEntry), id, titles: raw.titles ?? [], before: raw.before ?? [], cards: raw.cards ?? [] };
}

const expired = (at: number, now: number) => at < now - TRASH_DAYS * DAY;
const folders = async (d: Dir) => (await d.list()).filter((e) => e.kind === 'directory').map((e) => e.name);

/** What was deleted from this card and is still there, the newest first. */
export async function listTrash(trash: Dir, catalogId: string, now = Date.now()): Promise<TrashEntry[]> {
  const name = cardDir(catalogId);
  if (!(await trash.exists(name))) return [];
  const home = await trash.dir(name);
  const out: TrashEntry[] = [];
  for (const id of await folders(home)) {
    const e = await readEntry(home, id);
    if (e && e.catalogId === catalogId && !expired(e.deletedAt, now)) out.push(e);
  }
  return out.sort((a, b) => b.deletedAt - a.deletedAt || b.id.localeCompare(a.id));
}

/** Removes an entry for good. */
export async function dropFromTrash(trash: Dir, e: Pick<TrashEntry, 'id' | 'catalogId'>): Promise<void> {
  const name = cardDir(e.catalogId);
  if (!(await trash.exists(name))) return;
  const home = await trash.dir(name);
  if (!(await home.exists(e.id))) return;
  const dir = await home.dir(e.id);
  // The manifest first: whatever stops this, no entry is offered whose files are gone.
  if (await dir.exists(MANIFEST)) await dir.remove(MANIFEST);
  await home.remove(e.id, { recursive: true });
}

/** Keeps the limits over all cards: what is older than 30 days, copies that never finished, then the oldest beyond 2 GB. */
export async function tidyTrash(trash: Dir, opts: { now?: number; maxBytes?: number } = {}): Promise<void> {
  const now = opts.now ?? Date.now();
  const stay: { home: Dir; id: string; at: number; bytes: number }[] = [];
  for (const name of await folders(trash)) {
    const home = await trash.dir(name);
    for (const id of await folders(home)) {
      const e = await readEntry(home, id);
      const at = e?.deletedAt ?? Number(/^\d+/.exec(id)?.[0] ?? 0);
      if (expired(at, now) || (!e && at < now - UNFINISHED_MS)) await dropIn(home, id);
      else stay.push({ home, id, at, bytes: e ? trashBytes(e) : 0 });
    }
    if (!(await home.list()).length) await trash.remove(name);
  }
  let sum = stay.reduce((n, x) => n + x.bytes, 0);
  for (const x of stay.sort((a, b) => a.at - b.at)) {
    if (sum <= (opts.maxBytes ?? TRASH_MAX_BYTES)) break;
    await dropIn(x.home, x.id);
    sum -= x.bytes;
  }
}

async function dropIn(home: Dir, id: string): Promise<void> {
  const dir = await home.dir(id);
  if (await dir.exists(MANIFEST)) await dir.remove(MANIFEST);
  await home.remove(id, { recursive: true });
}

/* ------------------------------------------------------------------ put back */

/** Files of a folder as scanned, by lower-case name. */
function contents(f: SdFolder): Map<string, number> {
  const all = [...f.tracks, ...f.wrongDigits, ...f.unnumbered, ...f.others].map((x) => [lower(x.name), x.size ?? 0] as const);
  return new Map(all);
}

/** The entry's own files are all in their folder: never deleted (the run stopped before), or put back by other means. Then there is nothing to offer. */
export function stillThere(e: TrashEntry, scan: SdScan, catalog: Pick<Catalog, 'folders'> | null): boolean {
  const name = folderName(e.folder);
  const f = scan.folders.find((x) => x.number === e.folder);
  const named = !e.entry || !!catalog?.folders[name];
  if (!f) return e.kind === 'folder' && !e.files.length && named;
  if (e.kind === 'folder' && !named) return false;
  const now = contents(f);
  const subs = new Set(f.subfolders.map((s) => lower(s.name)));
  const list = e.kind === 'tracks' ? e.before : e.files.map((x) => ({ name: x.path, size: x.size }));
  return list.every((x) => (x.name.includes('/') ? subs.has(lower(x.name.slice(0, x.name.indexOf('/')))) : now.get(lower(x.name)) === x.size));
}

export interface PutBackPlan {
  folder: number;
  /** The folder is not on the card yet. */
  created: boolean;
  /** Its old folder, or the one it was under another number by now; else a free one. */
  same: boolean;
  /** `to`: name in the folder. */
  files: { from: TrashFile; to: string }[];
  /** Own files cut off when an earlier run stopped: written anew. */
  redo: string[];
  /** Kind "tracks" in the old folder: all its files in the order wanted, new names included. */
  order?: string[];
  bytes: number;
  /** Why it does not work now. */
  problem?: string;
}

/** The current file of each track that was there before, by its place then: same size and title, else size, else title. */
function survivors(before: readonly TrackBefore[], now: readonly { file: string; size: number; title: string }[], gone: ReadonlySet<string>): Map<number, string> {
  const out = new Map<number, string>();
  const free = new Set(now.map((_, i) => i));
  const fits: ((a: TrackBefore, b: { size: number; title: string }) => boolean)[] = [(a, b) => a.size === b.size && a.title === b.title, (a, b) => a.size === b.size, (a, b) => a.title === b.title];
  for (const fit of fits) {
    before.forEach((b, i) => {
      if (out.has(i) || gone.has(lower(b.name))) return;
      const k = [...free].find((n) => fit(b, now[n]));
      if (k === undefined) return;
      free.delete(k);
      out.set(i, now[k].file);
    });
  }
  return out;
}

/**
 * Where an entry goes: into its old folder when that is free or still the same one, else into the first free number that no other deleted folder waits for.
 * No other folder gets another number, and no file on the card is written over. `elsewhere`: not into the old one.
 */
export function planPutBack(e: TrashEntry, scan: SdScan, catalog: Pick<Catalog, 'folders'> | null, opts: { pureNumbers?: boolean; freeBytes?: number; clusterSize?: number; elsewhere?: boolean; /** Numbers other deleted folders came from: their cards still point there. */ reserved?: readonly number[] } = {}): PutBackPlan {
  const plan: PutBackPlan = { folder: e.folder, created: false, same: true, files: [], redo: [], bytes: 0 };
  const find = (n: number) => scan.folders.find((f) => f.number === n);
  const noted = (n: number) => catalog?.folders[folderName(n)];
  const free = renumberTargets(scan, catalog).sort((a, b) => Number(!!opts.reserved?.includes(a)) - Number(!!opts.reserved?.includes(b)));
  const old = find(e.folder);
  const empty = old && !contents(old).size && !old.subfolders.length;

  if (e.kind === 'tracks') {
    const gone = new Set(e.files.map((f) => lower(f.path)));
    const rest = e.before.filter((b) => !gone.has(lower(b.name)));
    const rowsOf = (n: number) => { const f = find(n); return f ? trackRows(f, noted(n)) : []; };
    /** The album is the same when the catalog says so and at least one of its other tracks is still in it. */
    const isIt = (n: number) => {
      const c = noted(n);
      const rows = rowsOf(n);
      const matches = rest.filter((b) => rows.some((r) => r.size === b.size)).length;
      if (c && e.entry && c.addedAt === e.entry.addedAt) return (!rest.length && n === e.folder) || matches > 0 || rest.some((b) => rows.some((r) => r.title === b.title));
      return rest.length > 0 && matches * 2 >= rest.length;
    };
    const candidates = opts.elsewhere ? [] : [e.folder, ...scan.folders.map((f) => f.number).filter((n) => n !== e.folder && noted(n)?.addedAt === e.entry?.addedAt)];
    const home = candidates.find((n) => find(n) && isIt(n)) ?? (!opts.elsewhere && (free.includes(e.folder) || (empty && !noted(e.folder)?.tracks.length) || (!old && !!e.entry && noted(e.folder)?.addedAt === e.entry.addedAt)) ? e.folder : undefined);
    plan.folder = home ?? free[0] ?? 0;
    plan.same = home !== undefined;
    const rows = rowsOf(plan.folder);
    const f = find(plan.folder);
    const last = Math.max(0, ...(f?.tracks ?? []).map((t) => t.number));
    if (last + e.files.length > MAX_TRACKS) return { ...plan, problem: `Ordner ${folderName(plan.folder)} hat keinen Platz für ${e.files.length === 1 ? 'einen weiteren Titel' : `${e.files.length} weitere Titel`}.` };
    const names = new Map<string, string>();
    const list = e.before.filter((b) => gone.has(lower(b.name)));
    list.forEach((b, i) => {
      const m = /^\d+(.*)(\.[^.]+)$/.exec(b.name);
      const to = `${String(last + 1 + i).padStart(3, '0')}${opts.pureNumbers ? '' : (m?.[1] ?? '')}${lower(m?.[2] ?? '.mp3')}`;
      names.set(lower(b.name), to);
      plan.files.push({ from: e.files.find((x) => lower(x.path) === lower(b.name))!, to });
    });
    // Each behind the track that stood before it, else before the one that came after it.
    const order = rows.map((r) => r.file);
    const at = survivors(e.before, rows, gone);
    e.before.forEach((b, i) => {
      const to = names.get(lower(b.name));
      if (!to) return;
      let k = order.length;
      const prev = [...at.keys()].filter((j) => j < i).sort((x, y) => y - x)[0];
      const next = [...at.keys()].filter((j) => j > i).sort((x, y) => x - y)[0];
      if (prev !== undefined) k = order.indexOf(at.get(prev)!) + 1;
      else if (next !== undefined) k = order.indexOf(at.get(next)!);
      order.splice(k, 0, to);
      at.set(i, to);
    });
    plan.order = order;
  } else {
    const mine = new Map(e.files.map((f) => [lower(f.path), f.size]));
    const subs = new Set(e.files.filter((f) => f.path.includes('/')).map((f) => lower(f.path.slice(0, f.path.indexOf('/')))));
    const cut = new Set([...(old?.unfinished ?? []), ...(old?.empty ?? [])].map(lower));
    const c = noted(e.folder);
    const ours = !c || (!!e.entry && c.addedAt === e.entry.addedAt);
    // Only what is ours in it: half deleted or half put back before.
    const partly = old && [...contents(old)].every(([n, size]) => mine.has(n) && (mine.get(n) === size || cut.has(n))) && old.subfolders.every((s) => subs.has(lower(s.name)));
    const home = !opts.elsewhere && (free.includes(e.folder) || (ours && (old ? !!partly : true)));
    plan.folder = home ? e.folder : (free[0] ?? 0);
    plan.same = home;
    plan.files = e.files.map((f) => ({ from: f, to: f.path }));
    if (home && old) plan.redo = e.files.filter((f) => cut.has(lower(f.path)) && contents(old).get(lower(f.path)) !== f.size).map((f) => f.path);
  }

  if (!plan.folder) return { ...plan, problem: 'Alle 99 Ordner sind belegt.' };
  // A folder that was empty comes back empty: without it, its number would still count as taken and its name would go to the next album.
  plan.created = !find(plan.folder) && (!!e.empty || e.files.length > 0);
  // Sub-folders are no obstacle for a whole folder: they are its own.
  const stop = blocker(e.kind === 'folder' ? { ...scan, folders: [] } : scan, plan.folder);
  if (stop) return { ...plan, problem: stop };
  const cluster = opts.clusterSize || CLUSTER;
  const there = plan.same && old && e.kind === 'folder' ? contents(old) : new Map<string, number>();
  const missing = plan.files.filter((f) => there.get(lower(f.to)) !== f.from.size);
  plan.bytes = missing.reduce((n, f) => n + f.from.size, 0);
  const need = missing.reduce((n, f) => n + Math.ceil(f.from.size / cluster) * cluster, 0) + 2 * cluster;
  if (opts.freeBytes !== undefined && need > opts.freeBytes) return { ...plan, problem: 'Auf der SD-Karte ist nicht genug Platz dafür.' };
  return plan;
}

/** A file on the card has the name of one that comes back, but not its content. */
export class NameTaken extends Error {
  constructor(path: string) {
    super(`${path} gibt es auf der SD-Karte schon.`);
    this.name = 'NameTaken';
  }
}

/**
 * Copies the files of an entry back and calls `arrived` (covers, catalog) once all are there and checked. When
 * anything fails, what this run wrote goes again; the entry stays in the trash either way (dropFromTrash).
 */
export async function putBack(trash: Dir, card: Dir, e: TrashEntry, plan: PutBackPlan, opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; arrived: (covers: CoverMap) => Promise<void> }): Promise<void> {
  const name = folderName(plan.folder);
  const kept = await (await trash.dir(cardDir(e.catalogId))).dir(e.id);
  const covers: CoverMap = new Map();
  for (const c of e.covers) {
    const data = await (await kept.dir(COVERS)).read(c.file);
    // A picture that broke on the computer is no reason to keep the music back.
    if (crc32(data) === c.crc32) covers.set(c.name, data);
  }
  const wrote: { dir: Dir; name: string }[] = [];
  let folder: Dir | undefined;
  let made = false;
  try {
    if (plan.files.length || plan.created) {
      const from = pathsIn(plan.files.length ? await kept.dir(FILES) : kept, false);
      made = !(await card.exists(name));
      if (plan.created !== made) throw new Error(`In Ordner ${name} hat sich etwas geändert. SD-Karte neu einlesen.`);
      folder = await card.dir(name, { create: true });
      const to = pathsIn(folder, true);
      // Tracks wait under a name the box does not play until all are there; a whole folder is written in its order.
      const stage = e.kind === 'tracks' ? PACK_STAGE_SUFFIX : '';
      const redo = new Set(plan.redo);
      let done = 0;
      for (const f of plan.files) {
        opts.signal?.throwIfAborted();
        const a = await from(f.from.path);
        const b = await to(f.to);
        if (await b.dir.exists(b.name)) {
          if (redo.has(f.to)) await b.dir.remove(b.name);
          else if (e.kind === 'folder' && (await sameFile(b.dir, b.name, f.from, opts.signal))) continue;
          else throw new NameTaken(`${name}/${f.to}`);
        }
        wrote.push({ dir: b.dir, name: b.name + stage });
        const crc = await copyChecked(a.dir, a.name, b.dir, b.name + stage, opts.signal, (n) => opts.onProgress?.(done + n, plan.bytes));
        if (crc !== f.from.crc32) throw new Error(`Die Kopie von ${f.from.path} auf dem Computer ist beschädigt.`);
        done += f.from.size;
        opts.onProgress?.(done, plan.bytes);
      }
      opts.signal?.throwIfAborted();
      if (stage) {
        for (const w of [...wrote]) {
          const final = w.name.slice(0, -stage.length);
          if (await w.dir.exists(final)) throw new NameTaken(`${name}/${final}`);
          await w.dir.rename(w.name, final);
          w.name = final;
        }
      }
    }
    await opts.arrived(covers);
  } catch (err) {
    // On a card that is gone these fail too (workOnCard), so nothing of another card goes.
    for (const w of wrote) if (await w.dir.exists(w.name).catch(() => false)) await w.dir.remove(w.name).catch(() => undefined);
    if (folder && made && !(await filesBelow(folder).catch(() => [null])).length) await card.remove(name, { recursive: true }).catch(() => undefined);
    if (opts.signal?.aborted) throw opts.signal.reason ?? err;
    throw err;
  }
}

async function sameFile(dir: Dir, name: string, want: TrashFile, signal?: AbortSignal): Promise<boolean> {
  const src = await dir.source(name);
  if (src.size !== want.size) return false;
  return (await crcOfSource(src, { signal })) === want.crc32;
}

/** Names for the pictures in the cover file: their old ones, or a free one when somebody else has it by now or the folder has another number. */
export function coverNames(e: TrashEntry, plan: PutBackPlan, covers: CoverMap, catalog: Pick<Catalog, 'folders' | 'extraCards'>, now: CoverMap): Map<string, string> {
  const taken = new Set([...now.keys(), ...coversInUse(catalog)]);
  const out = new Map<string, string>();
  for (const old of covers.keys()) {
    let to = old === e.entry?.cover && plan.folder !== e.folder ? freeCoverName(folderName(plan.folder), coverMimeType(old), taken) : old;
    for (let i = 2; taken.has(to); i++) to = old.replace(/(\.[^.]*)?$/, (ext) => `-${i}${ext}`);
    taken.add(to);
    out.set(old, to);
  }
  return out;
}

/** Whether the entry's pictures are needed: a folder that is there keeps its own. */
export const bringsCovers = (e: TrashEntry, plan: PutBackPlan): boolean => e.kind === 'folder' || plan.created;

/** The files are back: names, order, special cards and cover go into the catalog as they were. */
export function noteBack(c: Catalog, e: TrashEntry, plan: PutBackPlan, covers: ReadonlyMap<string, string>, now = Date.now()): void {
  const name = folderName(plan.folder);
  if (!e.entry) return;
  const cover = (x: string | undefined) => (x === undefined ? undefined : covers.get(x));
  const saved = structuredClone(e.entry);
  // "Ordner 05" was no name anyone gave it.
  if (saved.title === `Ordner ${folderName(e.folder)}`) saved.title = `Ordner ${name}`;
  if (e.kind === 'folder') {
    c.folders[name] = { ...saved, cover: cover(saved.cover), updatedAt: now };
    const have = new Set(c.extraCards.map((x) => x.id));
    for (const x of e.cards) if (!have.has(x.id)) c.extraCards.push({ ...structuredClone(x), folder: plan.folder, ...(x.cover ? { cover: cover(x.cover) } : {}) });
    return;
  }
  const names = new Map(plan.files.map((f) => [lower(f.from.path), f.to]));
  const tracks = saved.tracks.map((t) => ({ ...t, file: names.get(lower(t.file)) ?? t.file }));
  const into = (c.folders[name] ??= { ...saved, cover: cover(saved.cover), tracks: [], origins: undefined, fingerprint: undefined });
  const back = new Set(tracks.map((t) => lower(t.file)));
  into.tracks = [...into.tracks.filter((t) => !back.has(lower(t.file))), ...tracks];
  const have = new Set((into.origins ?? []).map((o) => o.id));
  const more = (saved.origins ?? []).filter((o) => !have.has(o.id) && tracks.some((t) => t.origin === o.id));
  if (more.length) into.origins = [...(into.origins ?? []), ...more];
  // Their cards play them under the number they have now; the reorder after this takes the cards along (putBackOnCard).
  const number = (f: string) => Number(/^\d+/.exec(f)?.[0] ?? 0);
  const at = new Map(plan.files.map((f) => [number(f.from.path), number(f.to)]));
  for (const x of e.cards) {
    const special = at.get(x.special);
    if (special !== undefined && !c.extraCards.some((y) => y.id === x.id)) c.extraCards.push({ ...structuredClone(x), folder: plan.folder, special, ...(x.cover ? { cover: cover(x.cover) ?? x.cover } : {}) });
  }
  into.updatedAt = now;
}
