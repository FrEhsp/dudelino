import type { Dir, DirEntry } from '../../platform/types';
import type { Catalog, CatalogFolder } from './catalog';
import type { CoverMap } from './covers';
import { entryOrder } from './package';
import { copyEntries, type BackupEntry, type CopyProgress } from './rebuild';
import { isJunk, parseFolderNumber } from './sd';

/**
 * The working copy (Frank, 15.11.2026: „eine Sicherung auf dem PC, mit der man arbeitet …, dann später die SD
 * Karte einfach aktualisiert, wenn sie wieder dran ist“): the whole card in a folder on the computer. The app
 * works on it while the card is out; with the card back, both are compared folder by folder.
 *
 * The unit is a folder of the box (01 … 99, mp3, advert), as for a Paket (writeplan.ts): a folder that changed
 * is copied as a whole, in the order of its files, so the box plays it in the right order. The app's own files
 * (catalog and covers) are merged folder by folder instead (mergeCatalog, mergeCovers).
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

const changed = (now: UnitSig | undefined, then: UnitSig | undefined) => (now?.full ?? '') !== (then?.full ?? '');

/**
 * Compares card and copy with what they were at the last comparison. Without one (`base` null), only the
 * shape counts: what is the same on both is in step, what is on one side only goes to the other.
 */
export function planSync(base: SyncBase | null, card: Sigs, copy: Sigs): SyncPlan {
  const plan: SyncPlan = { toCard: [], toCopy: [], conflicts: [] };
  const names = [...new Set([...Object.keys(card), ...Object.keys(copy), ...Object.keys(base?.card ?? {}), ...Object.keys(base?.copy ?? {})])].sort(entryOrder);
  for (const n of names) {
    const c = card[n], k = copy[n];
    if ((c?.shape ?? null) === (k?.shape ?? null)) continue; // the same on both
    if (!base) {
      if (!k) plan.toCopy.push(n);
      else if (!c) plan.toCard.push(n);
      else plan.conflicts.push(n);
      continue;
    }
    const onCard = changed(c, base.card[n]);
    const onCopy = changed(k, base.copy[n]);
    if (onCopy && !onCard) plan.toCard.push(n);
    else if (onCard && !onCopy) plan.toCopy.push(n);
    else plan.conflicts.push(n);
  }
  return plan;
}

/** The files of a box folder, in the order the box finds them. */
async function unitFiles(root: Dir, unit: string): Promise<BackupEntry[]> {
  if (!(await root.exists(unit))) return [];
  const list = (await (await root.dir(unit)).list()).filter((e) => e.kind === 'file' && !isJunk(e.name));
  return list.sort((a, b) => entryOrder(a.name, b.name)).map((e) => ({ dir: unit, name: e.name, size: e.size ?? 0 }));
}

/**
 * Makes a folder of the box on `to` the same as on `from`: removes it on `to`, then copies it file by
 * file in order, each checked (size and CRC). A folder missing on `from` is removed on `to`.
 */
export async function copyUnit(from: Dir, to: Dir, unit: string, opts: { signal?: AbortSignal; onProgress?: (p: CopyProgress) => void } = {}): Promise<void> {
  const files = await unitFiles(from, unit);
  const there = (await to.list()).find((e) => e.kind === 'directory' && e.name.toLowerCase() === unit.toLowerCase());
  if (there) await to.remove(there.name, { recursive: true });
  if (!files.length) {
    // An empty folder of the box stays a folder.
    if (await from.exists(unit)) await to.dir(unit, { create: true });
    return;
  }
  await copyEntries(from, to, files, { verify: true, signal: opts.signal, onProgress: opts.onProgress });
}

/** Everything a first copy of the card takes: its folders, then the app's files, as they are. */
export async function wholeCard(root: Dir, appFiles: string[]): Promise<BackupEntry[]> {
  const out: BackupEntry[] = [];
  const top = await root.list();
  for (const e of top.filter((x) => x.kind === 'directory' && isUnitName(x.name)).sort((a, b) => entryOrder(a.name, b.name))) out.push(...(await unitFiles(root, e.name)));
  for (const want of appFiles) {
    const f = top.find((x) => x.kind === 'file' && x.name.toLowerCase() === want.toLowerCase());
    if (f) out.push({ dir: '', name: f.name, size: f.size ?? 0 });
  }
  return out;
}

export type Side = 'card' | 'copy';

const newer = (a?: { updatedAt?: number }, b?: { updatedAt?: number }) => ((a?.updatedAt ?? 0) >= (b?.updatedAt ?? 0) ? 'a' : 'b');

/**
 * One catalog of both: each folder's entry from the side whose folder stays (`winner`), else the one
 * changed last; the box's own settings from the catalog saved last. `null` for a side without catalog.
 */
export function mergeCatalog(card: Catalog | null, copy: Catalog | null, winner: (folder: string) => Side | null): Catalog | null {
  if (!card || !copy) return card ?? copy;
  const base = newer(card, copy) === 'a' ? card : copy;
  const folders: Record<string, CatalogFolder> = {};
  for (const key of new Set([...Object.keys(card.folders), ...Object.keys(copy.folders)])) {
    const w = winner(key);
    const a = card.folders[key], b = copy.folders[key];
    const pick = w === 'card' ? a : w === 'copy' ? b : !a ? b : !b ? a : newer(a, b) === 'a' ? a : b;
    if (pick) folders[key] = pick;
  }
  return { ...base, id: card.id, folders, updatedAt: Math.max(card.updatedAt ?? 0, copy.updatedAt ?? 0) };
}

/** The pictures the merged catalog names, each from the side its folder entry came from (else the other). */
export function mergeCovers(merged: Catalog, card: Catalog | null, cardCovers: CoverMap, copyCovers: CoverMap): CoverMap {
  const out: CoverMap = new Map();
  const want = (name: string | undefined, fromCard: boolean) => {
    if (!name || out.has(name)) return;
    const first = fromCard ? cardCovers : copyCovers, second = fromCard ? copyCovers : cardCovers;
    const data = first.get(name) ?? second.get(name);
    if (data) out.set(name, data);
  };
  for (const [key, f] of Object.entries(merged.folders)) want(f.cover, card?.folders[key] === f);
  for (const x of merged.extraCards ?? []) want((x as { cover?: string }).cover, !!card?.extraCards?.includes(x));
  // Pictures no entry names (left by older versions): kept, the card's first.
  for (const [k, v] of [...cardCovers, ...copyCovers]) if (!out.has(k)) out.set(k, v);
  return out;
}
