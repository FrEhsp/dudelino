import type { Dir, DirEntry } from '../../platform/types';
import { tidyFolder } from '../library/tidy';
import { crc32 } from '../zip/crc32';
import { loadCatalog, saveCatalog, type Catalog, type CatalogFolder } from './catalog';
import { DEFAULT_CLUSTER } from './clone';
import { loadCovers, saveCovers, type CoverMap } from './covers';
import { entryOrder } from './package';
import { copyEntries, type BackupEntry, type CopyProgress } from './rebuild';
import { CATALOG_FILE, isJunk, parseFolderNumber, parseTempDir } from './sd';
import { UnreadableCardFile } from './unreadable';

/**
 * The working copy (Frank, 15.11.2026: „eine Sicherung auf dem PC, mit der man arbeitet …, dann später die SD
 * Karte einfach aktualisiert, wenn sie wieder dran ist“): the whole card in a folder on the computer. The app
 * works on it while the card is out; with the card back, both are compared folder by folder.
 *
 * The unit is a folder of the box (01 … 99, mp3, advert), as for a Paket (writeplan.ts): a folder that changed
 * is copied as a whole, in the order of its files, so the box plays it in the right order. The folder's names and
 * cover (catalog and cover zip) belong to it: they are compared with it and always come from the same side.
 *
 * What changed is told by comparing each side with what both were when they last agreed (SyncBase), never by
 * which side was saved last. Changed on both, or music that would be deleted: asked, and until then nothing of
 * that folder is touched on either side.
 */

/** A folder of the box as it was seen: `full` changes with every write, `shape` only with names and sizes. */
export interface UnitSig {
  full: string;
  shape: string;
}

/** Folder name (lower case) → its signature. */
export type Sigs = Record<string, UnitSig>;

/** What was the same on card and copy at the last comparison. */
export interface SyncBase {
  card: Sigs;
  copy: Sigs;
  /** Names and cover of each unit when both had the same (see Names). Missing in what 0.5.11 and older stored. */
  names?: Names;
  /** When the card's catalog of that time was saved: a card with an earlier one holds an older state (a backup written back). */
  savedAt?: number;
  /** Only in what 0.5.11 and older stored: the catalog of that time as text, without its times. Read, never written. */
  kat?: string;
}

export interface SyncPlan {
  /** Changed on the computer only: they wait for "Auf die Karte". */
  toCard: string[];
  /** Changed on the card only: the copy takes them. */
  toCopy: string[];
  /** Changed on both: which one stays is asked. */
  conflicts: string[];
}

/** Whether a name in the card's root is a folder of the box. */
export function isUnitName(name: string): boolean {
  const n = name.toLowerCase();
  return n === 'mp3' || n === 'advert' || (/^\d{2}$/.test(n) && parseFolderNumber(n) !== null);
}

function sigOf(files: DirEntry[]): UnitSig {
  const list = files.filter((e) => e.kind === 'file' && !isJunk(e.name)).sort((a, b) => entryOrder(a.name, b.name));
  return {
    full: list.map((e) => `${e.name}:${e.size ?? 0}:${Math.round((e.modified ?? 0) / 2000)}`).join('|'),
    shape: list.map((e) => `${e.name.toLowerCase()}:${e.size ?? 0}`).join('|'),
  };
}

/** The signatures of all folders of the box on `root`. */
export async function unitSigs(root: Dir): Promise<Sigs> {
  const out: Sigs = {};
  for (const e of await root.list()) {
    if (e.kind !== 'directory' || !isUnitName(e.name)) continue;
    const sig = sigOf(await (await root.dir(e.name)).list());
    // An empty folder counts as none: the box finds nothing in either.
    if (sig.shape) out[e.name.toLowerCase()] = sig;
  }
  return out;
}

/** Which side changed the names or the cover of a unit; units not listed have the same on both. */
export type NameChanges = Record<string, { card: boolean; copy: boolean }>;

const shapeOf = (sig: UnitSig | undefined) => sig?.shape ?? '';
/** The parts of a signature: file name → its last number (size in `shape`, time in `full`). */
const partsOf = (text: string) => (text ? text.split('|') : []).map((x) => [x.slice(0, x.lastIndexOf(':')), Number(x.slice(x.lastIndexOf(':') + 1))] as const);

/**
 * Whether a folder was written since. A card keeps local time (FAT), so when the clocks change, all its files
 * seem to have moved by one hour: that alone is no change.
 */
export function changed(now: UnitSig | undefined, then: UnitSig | undefined): boolean {
  if ((now?.full ?? '') === (then?.full ?? '')) return false;
  if (!now?.full || !then?.full) return true;
  const a = partsOf(now.full), b = partsOf(then.full);
  if (a.length !== b.length || a.some(([name], i) => name !== b[i][0])) return true;
  // Times are kept in steps of two seconds, so an hour is 1800.
  const shift = a[0][1] - b[0][1];
  return Math.abs(Math.abs(shift) - 1800) > 1 || a.some(([, t], i) => Math.abs(t - b[i][1] - shift) > 1);
}

/**
 * Whether `part` can be what an interrupted copy of `whole` left: only files of `whole`, none bigger.
 * Anything else in it was put there by somebody afterwards.
 */
export function isPartOf(part: UnitSig | undefined, whole: UnitSig | undefined): boolean {
  const all = new Map(partsOf(shapeOf(whole)));
  return partsOf(shapeOf(part)).every(([name, size]) => size <= (all.get(name) ?? -1));
}

/**
 * Whether `now` can be what a copy of `whole` over `before` left when it stopped in the middle: what was there
 * before with files gone already, or the first files of `whole`, only the last of them perhaps cut off.
 */
export function isHalf(now: UnitSig | undefined, before: UnitSig | undefined, whole: UnitSig | undefined): boolean {
  const there = partsOf(shapeOf(now)), all = partsOf(shapeOf(whole));
  if (there.every(([name, size], i) => all[i]?.[0] === name && (size === all[i][1] || (i === there.length - 1 && size < all[i][1])))) return true;
  const names = new Set(there.map(([name]) => name));
  const left = (before?.full ?? '').split('|').filter((x) => names.has(x.slice(0, x.lastIndexOf(':', x.lastIndexOf(':') - 1)).toLowerCase()));
  return !changed(now, { full: left.join('|'), shape: '' });
}

/**
 * Compares card and copy with what they were at the last comparison. Without one (`base` null), only the
 * shape counts: what is the same on both is in step, what is on one side only goes to the other.
 * `names`: changes of names and covers count like changes of the files.
 */
export function planSync(base: SyncBase | null, card: Sigs, copy: Sigs, names: NameChanges = {}): SyncPlan {
  const plan: SyncPlan = { toCard: [], toCopy: [], conflicts: [] };
  const units = [...new Set([...Object.keys(card), ...Object.keys(copy), ...Object.keys(base?.card ?? {}), ...Object.keys(base?.copy ?? {}), ...Object.keys(names)])].sort(entryOrder);
  for (const n of units) {
    const c = card[n], k = copy[n], said = names[n];
    const files = shapeOf(c) !== shapeOf(k);
    if (!files && !said) continue; // the same on both
    if (!base) {
      if (!k && c) plan.toCopy.push(n);
      else if (!c && k) plan.toCard.push(n);
      else plan.conflicts.push(n);
      continue;
    }
    const onCard = (files && changed(c, base.card[n])) || !!said?.card;
    const onCopy = (files && changed(k, base.copy[n])) || !!said?.copy;
    if (onCopy && !onCard) plan.toCard.push(n);
    else if (onCard && !onCopy) plan.toCopy.push(n);
    else plan.conflicts.push(n);
  }
  return plan;
}

/** The folder of a unit under the name it really has: "MP3" on the card, while a disk of the computer tells it from "mp3". */
async function unitDir(root: Dir, unit: string): Promise<string | undefined> {
  return (await root.list()).find((e) => e.kind === 'directory' && e.name.toLowerCase() === unit.toLowerCase())?.name;
}

/** The files of a box folder, in the order the box finds them. */
async function unitFiles(root: Dir, dir: string | undefined): Promise<BackupEntry[]> {
  if (!dir) return [];
  const list = (await (await root.dir(dir)).list()).filter((e) => e.kind === 'file' && !isJunk(e.name));
  return list.sort((a, b) => entryOrder(a.name, b.name)).map((e) => ({ dir, name: e.name, size: e.size ?? 0 }));
}

/**
 * Makes a folder of the box on `to` the same as on `from`: removes it on `to`, then copies it file by
 * file in order, each checked (size and CRC). A folder missing on `from` is removed on `to`. Folders inside
 * it (the box does not read them) are in no comparison, so they stay where they are.
 */
export async function copyUnit(from: Dir, to: Dir, unit: string, opts: { signal?: AbortSignal; onProgress?: (p: CopyProgress) => void } = {}): Promise<void> {
  const source = await unitDir(from, unit);
  const files = await unitFiles(from, source);
  const there = await unitDir(to, unit);
  if (there) {
    const dir = await to.dir(there);
    const inside = await dir.list();
    if (!inside.some((e) => e.kind === 'directory')) await to.remove(there, { recursive: true });
    else for (const e of inside) if (e.kind === 'file') await dir.remove(e.name);
  }
  if (!files.length) {
    // An empty folder of the box stays a folder.
    if (source) await to.dir(source, { create: true });
    return;
  }
  await copyEntries(from, to, files, { verify: true, signal: opts.signal, onProgress: opts.onProgress });
}

/** The signature of one unit, as in unitSigs. */
async function unitSig(root: Dir, unit: string): Promise<UnitSig | undefined> {
  const dir = await unitDir(root, unit);
  const sig = dir ? sigOf(await (await root.dir(dir)).list()) : undefined;
  return sig?.shape ? sig : undefined;
}

/** Everything a first copy of the card takes: its folders, then the app's files, as they are. */
export async function wholeCard(root: Dir, appFiles: string[]): Promise<BackupEntry[]> {
  const out: BackupEntry[] = [];
  const top = await root.list();
  for (const e of top.filter((x) => x.kind === 'directory' && isUnitName(x.name)).sort((a, b) => entryOrder(a.name, b.name))) out.push(...(await unitFiles(root, e.name)));
  for (const want of appFiles) {
    const f = top.find((x) => x.kind === 'file' && x.name.toLowerCase() === want.toLowerCase());
    // Under the app's own spelling, which the computer's disk is asked for later.
    if (f) out.push({ dir: '', name: (await root.exists(want)) ? want : f.name, size: f.size ?? 0 });
  }
  return out;
}

export type Side = 'card' | 'copy';

/* ------------------------------------------------------------------ names and covers */

/**
 * What the catalog says about a unit, as short digests: its texts, and the bytes of its picture ('' for none,
 * NO_PICTURE for one that is named but not in the cover zip, UNKNOWN where an old base does not tell).
 * Units: the folders, 'mp3' (which announcements are installed), and the box's own settings (BOX_UNITS).
 */
export type Names = Record<string, [text: string, cover: string]>;

const UNKNOWN = '?';
const NO_PICTURE = '!';
const NOTHING: Names[string] = ['', ''];

/** The box's own settings in the catalog, each compared and taken over by itself. */
export const BOX_UNITS = ['box.name', 'box.firmware', 'box.extraCards'] as const;

const digest = (data: Uint8Array | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return `${crc32(bytes).toString(36)}-${bytes.length}`;
};

/** Left out of the comparison: times, and what the app notes by itself from the files (looking at a folder is no change). */
const NOTED = new Set(['updatedAt', 'addedAt', 'installedAt', 'fingerprint', 'renumbered', 'size', 'durationSec', 'durationExact', 'cover']);

function said(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(said);
  if (typeof v !== 'object' || v === null) return v;
  const o = v as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined && !NOTED.has(k))
      .map((k) => [k, said(o[k])]),
  );
}

function folderText(key: string, entry: CatalogFolder | undefined): string {
  if (!entry) return '';
  const f = tidyFolder({ ...entry, tracks: entry.tracks ?? [] });
  const tracks = (said(f.tracks) as { file?: string }[]).filter((t) => Object.keys(t).length > 1).sort((a, b) => entryOrder(a.file ?? '', b.file ?? ''));
  const out = { ...(said({ ...f, tracks: undefined }) as object), ...(tracks.length ? { tracks } : {}) };
  const text = JSON.stringify(out);
  // An entry that says nothing but the folder's number counts as none.
  return text === JSON.stringify({ title: `Ordner ${key}` }) ? '' : digest(text);
}

const textOf = (v: unknown) => (v === undefined ? '' : digest(JSON.stringify(said(v))));

/** The digests of all units a catalog says something about. */
function namesOf(c: Catalog | null, picture: (cover: string | undefined) => string): Names {
  const out: Names = {};
  if (!c) return out;
  const set = (unit: string, text: string, cover = '') => {
    if (text || cover) out[unit] = [text, cover];
  };
  for (const [key, f] of Object.entries(c.folders)) set(key, folderText(key, f), picture(f.cover));
  set('mp3', textOf(c.systemSounds));
  set('box.name', textOf(c.name));
  set('box.firmware', textOf({ profile: c.profile, profileFrom: c.profileFrom, firmware: c.firmware }));
  const extra = c.extraCards ?? [];
  const pictures = extra.filter((x) => x.cover).map((x) => `${x.id}:${picture(x.cover)}`);
  set('box.extraCards', extra.length ? textOf(extra) : '', pictures.length ? digest(pictures.sort().join('|')) : '');
  return out;
}

const pictureIn = (covers: CoverMap) => {
  const seen = new Map<string, string>();
  return (cover: string | undefined): string => {
    if (!cover) return '';
    let d = seen.get(cover);
    if (d === undefined) {
      const data = covers.get(cover);
      seen.set(cover, (d = data ? digest(data) : NO_PICTURE));
    }
    return d;
  };
};

/** What the base knows about the names; null when it knows nothing (its catalog could not be read then). */
function baseNames(base: SyncBase): Names | null {
  if (base.names) return base.names;
  if (!base.kat) return null;
  try {
    const old = JSON.parse(base.kat) as Catalog;
    // That text names the pictures but not what they showed.
    return namesOf({ ...old, folders: old.folders ?? {}, extraCards: old.extraCards ?? [] }, (cover) => (cover ? UNKNOWN : ''));
  } catch {
    return null;
  }
}

/** Which side changed names or cover since the base. */
function nameChanges(base: SyncBase, card: SideState, copy: SideState): NameChanges {
  const known = baseNames(base);
  const out: NameChanges = {};
  for (const u of new Set([...Object.keys(card.names), ...Object.keys(copy.names)])) {
    const a = card.names[u] ?? NOTHING, b = copy.names[u] ?? NOTHING;
    if (a[0] === b[0] && a[1] === b[1]) continue;
    const was = known ? (known[u] ?? NOTHING) : ([UNKNOWN, UNKNOWN] as const);
    const now = { card: false, copy: false };
    const lost = (x: SideState, y: SideState) => !x.catalog || (!x.names[u]?.[0] && !!x.sigs[u] && !!y.names[u]?.[0]);
    const stray = (x: SideState, y: SideState, had: Sigs) => !x.sigs[u] && !had[u] && !!y.sigs[u] && !y.names[u]?.[0] && !was[0];
    if (stray(card, copy, base.card) || stray(copy, card, base.copy)) {
      // Names on one side that never had files, files without names on the other (a transfer noted on the
      // wrong side): they belong together. The files' side leads, the names stay (see withUnits).
      continue;
    }
    // Files are there but their names are gone, or the whole catalog: nobody deletes names that way. The other side has them.
    if (lost(card, copy)) now.copy = true;
    else if (lost(copy, card)) now.card = true;
    else {
      if (a[0] !== b[0]) {
        now.card ||= a[0] !== was[0];
        now.copy ||= b[0] !== was[0];
      }
      if (a[1] !== b[1]) {
        // A picture that is named but missing in the zip was not taken away on purpose either.
        if (a[1] === NO_PICTURE) now.copy = true;
        else if (b[1] === NO_PICTURE) now.card = true;
        else {
          now.card ||= a[1] !== was[1];
          now.copy ||= b[1] !== was[1];
        }
      }
    }
    out[u] = now;
  }
  return out;
}

/** `name` for a picture that `taken` does not hold yet, with the same beginning ("05.") and type. */
function freeCoverName(name: string, taken: ReadonlySet<string>): string {
  const dot = name.lastIndexOf('.');
  for (let i = 2; ; i++) {
    const n = `${name.slice(0, dot)}.${i}${name.slice(dot)}`;
    if (!taken.has(n)) return n;
  }
}

function sameBytes(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * The catalog and covers of `to` with the given units as `from` has them: names and picture always come
 * together. Everything else on `to` stays, its pictures too. Files without names on `from` keep the names `to` has.
 */
export function withUnits(to: { catalog: Catalog | null; covers: CoverMap }, from: { catalog: Catalog; covers: CoverMap; sigs: Sigs }, units: readonly string[]): { catalog: Catalog; covers: CoverMap } {
  const s = from.catalog;
  const c: Catalog = structuredClone(to.catalog ?? { ...s, folders: {}, extraCards: [], formatChecked: undefined, swap: undefined });
  const covers: CoverMap = new Map(to.covers);
  const moved: { cover?: string }[] = [];
  const old = new Map<string, string | undefined>();
  const left = new Set<string>();
  for (const u of units) {
    if (u === 'box.name') c.name = s.name;
    else if (u === 'box.firmware') Object.assign(c, { profile: s.profile, profileFrom: s.profileFrom, firmware: structuredClone(s.firmware) });
    else if (u === 'mp3') c.systemSounds = structuredClone(s.systemSounds);
    else if (u === 'box.extraCards') {
      for (const x of c.extraCards) if (x.cover) { old.set(x.id, x.cover); left.add(x.cover); }
      c.extraCards = structuredClone(s.extraCards);
      moved.push(...c.extraCards);
    } else if (u !== 'advert') {
      const entry = s.folders[u];
      if (!entry && from.sigs[u]) continue;
      const was = c.folders[u]?.cover;
      if (was) left.add(was);
      if (!entry) delete c.folders[u];
      else {
        c.folders[u] = structuredClone(entry);
        old.set(u, was);
        moved.push(c.folders[u]);
      }
    }
  }
  const isMoved = new Set(moved);
  const taken = new Set<string>();
  for (const x of [...Object.values(c.folders), ...c.extraCards]) if (x.cover && !isMoved.has(x)) taken.add(x.cover);
  const placed = new Map<string, string>();
  for (const [key, x] of [...Object.entries(c.folders), ...c.extraCards.map((e) => [e.id, e] as const)]) {
    if (!isMoved.has(x) || !x.cover) continue;
    const data = from.covers.get(x.cover);
    if (!data) {
      // Named but missing there: the picture this side had stays.
      const had = old.get(key);
      if (had && covers.has(had)) taken.add((x.cover = had));
      continue;
    }
    const wanted = x.cover;
    if (!placed.has(wanted)) placed.set(wanted, taken.has(wanted) && !sameBytes(to.covers.get(wanted), data) ? freeCoverName(wanted, taken) : wanted);
    x.cover = placed.get(wanted)!;
    taken.add(x.cover);
    covers.set(x.cover, data);
  }
  for (const name of left) if (!taken.has(name)) covers.delete(name);
  return { catalog: c, covers };
}

/* ------------------------------------------------------------------ comparing card and copy */

/** One side as read for a comparison. */
export interface SideState {
  sigs: Sigs;
  catalog: Catalog | null;
  covers: CoverMap;
  names: Names;
  /** Files of an interrupted reorder or swap wait in a helper folder: which titles are there is not settled yet. */
  waiting: boolean;
}

/** Reads one side. Throws when its names or covers are there but cannot be read: nothing is compared or written then. */
export async function readSide(root: Dir, side: Side): Promise<SideState> {
  try {
    const waiting = (await root.list()).some((e) => e.kind === 'directory' && parseTempDir(e.name) !== undefined);
    const sigs = await unitSigs(root);
    const catalog = await loadCatalog(root);
    const covers = await loadCovers(root);
    return { sigs, catalog, covers, names: namesOf(catalog, pictureIn(covers)), waiting };
  } catch (e) {
    if (side === 'copy' && e instanceof UnreadableCardFile) throw new Error(e.file === CATALOG_FILE ? 'Namen in der Arbeitskopie nicht lesbar.' : 'Cover in der Arbeitskopie nicht lesbar.', { cause: e });
    throw e;
  }
}

/** Files and names of a unit on one side. */
interface UnitState {
  sig?: UnitSig;
  names?: Names[string];
}

/** A unit on its way: both sides as they were when it set off. That tells what an interruption can have left from what somebody did since. */
export interface UnderWay {
  /** The side it comes from: the version on its way. */
  von: UnitState;
  /** The side written to. Once the files have arrived, they are noted here as they are then. */
  nach: UnitState;
  /** How many files were there before: fewer than that must not be left without a question. */
  vorher: number;
  /** Its files are being copied: this unit alone can be half there. */
  halb?: true;
}

/** What is kept on the computer about a working copy between two comparisons. */
export interface WorkcopyRecord {
  base: SyncBase | null;
  /** Units on their way to the card or into the copy: interrupted, the side written to is half done, and they go the same way again. */
  zurKarte?: string[];
  zurKopie?: string[];
  /** More about the units of these two lists. Missing in what 0.5.11 and older stored. */
  unterwegs?: Record<string, UnderWay>;
  /** Units the copy's version was chosen for, with how both sides looked then: the choice holds as long as that stays. */
  wahl?: Record<string, string>;
}

/** A unit to ask about: how many files each side has (0: the folder is not there). */
export interface SyncQuestion {
  unit: string;
  card: number;
  copy: number;
}

export interface Comparison {
  /** `conflicts` are the units to ask about, see `questions`. */
  plan: SyncPlan;
  questions: SyncQuestion[];
  card: SideState;
  copy: SideState;
  /** The record with everything that is in step now noted in its base. */
  rec: WorkcopyRecord & { base: SyncBase };
  /** Nothing may be carried over, this side has files in a helper folder. */
  waiting?: Side;
  /** The copy lost all its folders while the card has some: it has to be made anew, nothing of it may reach the card. */
  copyGone?: boolean;
}

const fileCount = (sig: UnitSig | undefined) => (sig?.shape ? sig.shape.split('|').length : 0);

/** How both sides of a unit look, for a choice made about it. */
const stateOf = (unit: string, card: SideState, copy: SideState) =>
  digest(JSON.stringify([shapeOf(card.sigs[unit]), shapeOf(copy.sigs[unit]), card.names[unit] ?? NOTHING, copy.names[unit] ?? NOTHING]));

const sameNames = (u: string, a: Names, b: Names) => (a[u]?.[0] ?? '') === (b[u]?.[0] ?? '') && (a[u]?.[1] ?? '') === (b[u]?.[1] ?? '');

/** Notes `units` as in step in `base`, as they are on both sides now. */
function noteInStep(base: SyncBase, units: Iterable<string>, card: SideState, copy: SideState): void {
  base.names ??= {};
  for (const u of units) {
    if (shapeOf(card.sigs[u]) === shapeOf(copy.sigs[u])) {
      if (card.sigs[u]) base.card[u] = card.sigs[u]; else delete base.card[u];
      if (copy.sigs[u]) base.copy[u] = copy.sigs[u]; else delete base.copy[u];
    }
    if (sameNames(u, card.names, copy.names)) {
      if (card.names[u]) base.names[u] = card.names[u]; else delete base.names[u];
    }
  }
}

function allUnits(base: SyncBase, card: SideState, copy: SideState): Set<string> {
  return new Set([base.card, base.copy, base.names ?? {}, card.sigs, copy.sigs, card.names, copy.names].flatMap((x) => Object.keys(x)));
}

/** The base of a copy just made from the card. */
export function firstBase(card: SideState, copy: SideState): SyncBase {
  const base: SyncBase = { card: {}, copy: {}, names: {}, savedAt: card.catalog?.updatedAt };
  noteInStep(base, allUnits(base, card, copy), card, copy);
  return base;
}

/**
 * Compares card and copy with what is noted from the last time. Asked is about a unit that changed on both
 * sides, about every unit that would lose files, and about everything when the card holds an older state than
 * the one last seen (a backup written back): the copy may then be the only place with the newer one.
 */
export async function compareWorkcopy(cardRoot: Dir, copyRoot: Dir, record: WorkcopyRecord): Promise<Comparison> {
  const card = await readSide(cardRoot, 'card');
  const copy = await readSide(copyRoot, 'copy');
  const was = record.base ?? { card: {}, copy: {} };
  const known = baseNames(was);
  const base: SyncBase = { card: { ...was.card }, copy: { ...was.copy }, names: { ...(known ?? {}) }, savedAt: was.savedAt };
  if (!known) for (const u of new Set([...Object.keys(card.names), ...Object.keys(copy.names)])) base.names![u] = [UNKNOWN, UNKNOWN];
  const rec: Comparison['rec'] = { ...record, base };
  const out: Comparison = { plan: { toCard: [], toCopy: [], conflicts: [] }, questions: [], card, copy, rec };
  if (card.waiting || copy.waiting) return { ...out, waiting: card.waiting ? 'card' : 'copy' };
  if (!Object.keys(copy.sigs).length && Object.keys(card.sigs).length) return { ...out, copyGone: true };

  const plan = planSync(base, card.sigs, copy.sigs, nameChanges(base, card, copy));
  const without = (l: string[], u: string) => l.filter((x) => x !== u);
  const workedOn = (u: string, at: Side) => {
    const [half, whole] = at === 'card' ? [card, copy] : [copy, card];
    const way = rec.unterwegs?.[u];
    if (way ? changed(half.sigs[u], way.nach.sig) && !(way.halb && isHalf(half.sigs[u], way.nach.sig, way.von.sig)) : changed(half.sigs[u], base[at][u]) && !isPartOf(half.sigs[u], whole.sigs[u])) return true;
    // The names come last, all at once: they are the old ones or the new ones.
    const now = half.names[u] ?? NOTHING;
    const then = way ? (way.nach.names ?? NOTHING) : known ? (known[u] ?? NOTHING) : undefined;
    const next = (way ? way.von.names : whole.names[u]) ?? NOTHING;
    return !!half.catalog && !!then && [0, 1].some((i) => now[i] !== then[i] && then[i] !== UNKNOWN && now[i] !== next[i] && now[i] !== NO_PICTURE);
  };
  // The same on both by now: nothing of it is half done (older versions could leave such a mark behind).
  const marked = (units: string[] | undefined) => {
    const left = (units ?? []).filter((u) => shapeOf(card.sigs[u]) !== shapeOf(copy.sigs[u]) || !sameNames(u, card.names, copy.names));
    return left.length ? left : undefined;
  };
  rec.zurKarte = marked(record.zurKarte);
  rec.zurKopie = marked(record.zurKopie);
  const onWay = Object.entries(record.unterwegs ?? {}).filter(([u]) => rec.zurKarte?.includes(u) || rec.zurKopie?.includes(u));
  rec.unterwegs = onWay.length ? Object.fromEntries(onWay) : undefined;
  // An interrupted transfer: the same way once more, never the half done side back. Unless somebody worked on
  // that side since: what is there is neither as the transfer left it nor (in the unit it stopped in) a part of
  // what was on its way, so it is asked. What the other side has by now does not matter: it goes over as it is.
  for (const [units, to, other] of [[rec.zurKarte, 'toCard', 'toCopy'], [rec.zurKopie, 'toCopy', 'toCard']] as const) {
    for (const u of units ?? []) {
      plan[other] = without(plan[other], u);
      plan.conflicts = without(plan.conflicts, u);
      if (workedOn(u, to === 'toCard' ? 'card' : 'copy')) {
        plan[to] = without(plan[to], u);
        plan.conflicts.push(u);
      } else if (!plan[to].includes(u)) plan[to].push(u);
    }
  }
  const older = !!card.catalog && base.savedAt !== undefined && card.catalog.updatedAt < base.savedAt;
  const ask = (u: string, to: Side) => {
    const [from, at] = to === 'card' ? [copy, card] : [card, copy];
    // Titles that only came with the stopped transfer are not lost there when the side they came from has dropped them since (K10).
    if (fileCount(from.sigs[u]) < Math.min(fileCount(at.sigs[u]), rec.unterwegs?.[u]?.vorher ?? Infinity)) return true;
    // Without its catalog the copy does not know what its files are.
    return to === 'copy' ? older : !copy.catalog;
  };
  plan.conflicts.push(...plan.toCopy.filter((u) => ask(u, 'copy')), ...plan.toCard.filter((u) => ask(u, 'card')));
  plan.toCopy = plan.toCopy.filter((u) => !ask(u, 'copy'));
  plan.toCard = plan.toCard.filter((u) => !ask(u, 'card'));
  // Chosen before and nothing changed since: the copy's version waits for "Auf die Karte".
  const wahl = Object.fromEntries(Object.entries(record.wahl ?? {}).filter(([u, state]) => plan.conflicts.includes(u) && stateOf(u, card, copy) === state));
  plan.toCard = [...plan.toCard, ...Object.keys(wahl)].sort(entryOrder);
  plan.conflicts = plan.conflicts.filter((u) => !(u in wahl)).sort(entryOrder);
  rec.wahl = wahl;

  const open = new Set([...plan.toCard, ...plan.toCopy, ...plan.conflicts]);
  noteInStep(base, [...allUnits(base, card, copy)].filter((u) => !open.has(u)), card, copy);
  if (!older || !plan.conflicts.length) base.savedAt = card.catalog?.updatedAt;
  return { ...out, plan, questions: plan.conflicts.map((unit) => ({ unit, card: fileCount(card.sigs[unit]), copy: fileCount(copy.sigs[unit]) })) };
}

/** Folders in `units` that `to` loses altogether. */
export function deletedUnits(cmp: Comparison, to: Side, units: readonly string[] = to === 'card' ? cmp.plan.toCard : cmp.plan.toCopy): string[] {
  const [from, at] = to === 'card' ? [cmp.copy, cmp.card] : [cmp.card, cmp.copy];
  return units.filter((u) => !!at.sigs[u] && !from.sigs[u]);
}

/** Notes that the copy's version was chosen for `units`. */
export function chooseCopy(cmp: Comparison, units: readonly string[]): WorkcopyRecord {
  return { ...cmp.rec, wahl: { ...cmp.rec.wahl, ...Object.fromEntries(units.map((u) => [u, stateOf(u, cmp.card, cmp.copy)])) } };
}

/** How many units of the copy differ from the last comparison: what waits for the card while it is out. */
export function openInCopy(record: WorkcopyRecord, sigs: Sigs, catalog: Catalog | null, covers: CoverMap): number {
  const base = record.base;
  if (!base) return 0;
  const known = baseNames(base);
  const names = namesOf(catalog, pictureIn(covers));
  const other = (now: string, then: string) => now !== then && then !== UNKNOWN && now !== NO_PICTURE;
  const units = new Set([...Object.keys(sigs), ...Object.keys(base.copy), ...Object.keys(names), ...Object.keys(known ?? {}), ...(record.zurKarte ?? []), ...Object.keys(record.wahl ?? {})]);
  return [...units].filter((u) => {
    if (record.zurKarte?.includes(u) || record.wahl?.[u]) return true;
    if (changed(sigs[u], base.copy[u])) return true;
    if (!known || !catalog) return false;
    const now = names[u] ?? NOTHING, then = known[u] ?? NOTHING;
    return other(now[0], then[0]) || other(now[1], then[1]);
  }).length;
}

/* ------------------------------------------------------------------ carrying over */

/** Does not fit: nothing was changed. `missing` in bytes. */
export class NoSpace extends Error {
  constructor(readonly to: Side, readonly missing: number) {
    super(to === 'card' ? 'Auf der SD-Karte ist zu wenig Platz.' : 'Auf dem PC ist zu wenig Platz.');
    this.name = 'NoSpace';
  }
}

/**
 * Makes `units` on one side as they are on the other (`to` is written): the folders' files, then their names
 * and covers. `save` keeps the record: before the first change and before each folder, so an interrupted run
 * goes the same way again, and at the end. Returns the last record. Throws before anything is changed when it does not fit.
 */
export async function carryOver(
  cmp: Comparison,
  roots: { card: Dir; copy: Dir },
  to: Side,
  units: readonly string[],
  opts: { save: (rec: WorkcopyRecord) => void; onUnit?: (unit: string, index: number, count: number) => void; freeBytes?: number; clusterSize?: number },
): Promise<WorkcopyRecord> {
  const from: Side = to === 'card' ? 'copy' : 'card';
  const src = cmp[from], dst = cmp[to];
  const [mark, back] = to === 'card' ? (['zurKarte', 'zurKopie'] as const) : (['zurKopie', 'zurKarte'] as const);
  const without = (list: readonly string[] | undefined) => {
    const left = (list ?? []).filter((u) => !units.includes(u));
    return left.length ? left : undefined;
  };
  // The files of a folder whose names changed too may be the same in number and size but in another order.
  const again = new Set(cmp.rec[mark] ?? []);
  const withFiles = units.filter((u) => isUnitName(u) && (again.has(u) || shapeOf(src.sigs[u]) !== shapeOf(dst.sigs[u]) || changed(src.sigs[u], cmp.rec.base[from][u]) || changed(dst.sigs[u], cmp.rec.base[to][u])));

  // A folder that is deleted takes its names along, even where the other side still has them (deleted in a file manager).
  // Emptied in the app, its entry stays there, with no titles: that one goes over like any other.
  const gone = new Set(deletedUnits(cmp, to, units).filter((u) => src.catalog?.folders[u]?.tracks?.length !== 0));
  const given = src.catalog && { ...src, catalog: { ...src.catalog, folders: Object.fromEntries(Object.entries(src.catalog.folders).filter(([u]) => !gone.has(u))) } };

  const cluster = opts.clusterSize || (to === 'card' ? DEFAULT_CLUSTER : 4096);
  const room = (bytes: number) => Math.ceil(bytes / cluster) * cluster;
  const sizeOf = (sig: UnitSig | undefined) => (sig?.shape ? sig.shape.split('|').reduce((n, f) => n + room(Number(f.slice(f.lastIndexOf(':') + 1))), 0) : 0);
  const growth = new Map(withFiles.map((u) => [u, sizeOf(src.sigs[u]) - sizeOf(dst.sigs[u])]));
  if (opts.freeBytes !== undefined && given) {
    // The app's two files are written anew before the old ones go.
    const next = withUnits(dst, given, units);
    const own = room([...next.covers.values()].reduce((n, d) => n + d.length + 200, 0)) + room(JSON.stringify(next.catalog).length * 2);
    const missing = [...growth.values()].reduce((a, b) => a + b, 0) + own - opts.freeBytes;
    if (missing > 0) throw new NoSpace(to, missing);
  }

  // From here on this way counts, also for a unit that was on its way back before and stopped there (K2).
  const way: Record<string, UnderWay> = { ...cmp.rec.unterwegs };
  for (const u of units) way[u] = { von: { sig: src.sigs[u], names: src.names[u] }, nach: { sig: dst.sigs[u], names: dst.names[u] }, vorher: (again.has(u) ? way[u]?.vorher : undefined) ?? fileCount(dst.sigs[u]) };
  const note = () => opts.save({ ...cmp.rec, [mark]: [...new Set([...again, ...units])], [back]: without(cmp.rec[back]), unterwegs: { ...way } });
  // What makes room goes first, so everything fits on the way too.
  withFiles.sort((a, b) => growth.get(a)! - growth.get(b)!);
  for (const [i, u] of withFiles.entries()) {
    opts.onUnit?.(u, i, withFiles.length);
    way[u] = { ...way[u], halb: true };
    note();
    await copyUnit(roots[from], roots[to], u);
    way[u] = { ...way[u], nach: { ...way[u].nach, sig: await unitSig(roots[to], u) }, halb: undefined };
  }
  note();
  if (given) {
    // Read again: what was changed there meanwhile in other folders stays.
    const now = { catalog: await loadCatalog(roots[to]), covers: await loadCovers(roots[to]) };
    const next = withUnits(now, given, units);
    if (next.covers.size !== now.covers.size || [...next.covers].some(([k, v]) => !sameBytes(now.covers.get(k), v))) await saveCovers(roots[to], next.covers);
    // The covers take a while to write: a name given in the app meanwhile stays (K6).
    await saveCatalog(roots[to], withUnits({ ...now, catalog: await loadCatalog(roots[to]) }, given, units).catalog);
  }
  const after = await readSide(roots[to], to);
  const missing = units.filter((u) => shapeOf(after.sigs[u]) !== shapeOf(src.sigs[u]));
  if (missing.length) throw new Error(`Nicht alles angekommen: ${missing.map((u) => (/^\d/.test(u) ? `Ordner ${u}` : u)).join(', ')}.`);
  const card = to === 'card' ? after : cmp.card, copy = to === 'card' ? cmp.copy : after;
  const base: SyncBase = { ...cmp.rec.base, card: { ...cmp.rec.base.card }, copy: { ...cmp.rec.base.copy }, names: { ...cmp.rec.base.names } };
  noteInStep(base, units, card, copy);
  // Names left behind without their folder are nothing new: they go by themselves, nobody is asked once more (K5).
  for (const u of gone) if (!sameNames(u, src.names, after.names) && src.names[u]) base.names![u] = src.names[u];
  if (to === 'card') base.savedAt = after.catalog?.updatedAt;
  const wahl = Object.fromEntries(Object.entries(cmp.rec.wahl ?? {}).filter(([u]) => !units.includes(u)));
  const rec: WorkcopyRecord = { ...cmp.rec, base, wahl, [mark]: without(cmp.rec[mark]), [back]: without(cmp.rec[back]), unterwegs: undefined };
  const others = Object.entries(cmp.rec.unterwegs ?? {}).filter(([u]) => !units.includes(u));
  if (others.length) rec.unterwegs = Object.fromEntries(others);
  opts.save(rec);
  return rec;
}
