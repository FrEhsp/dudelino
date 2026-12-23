/**
 * "In anderen Ordner …": some tracks of a folder go into another one (or
 * into a new one), behind the tracks that are there.
 *
 * No track is ever in fewer than one place: the tracks are copied into the
 * target under names the box does not play ("019.mp3.tonuino-tmp", as when
 * packing a series, pack.ts), each copy is checked against its original by
 * size and CRC, then all of them get their real names, the catalog notes
 * them, and only then the originals go. They go the way "Löschen" on the
 * folder page removes tracks (repair.ts planReorder), so the old folder has
 * no gap afterwards and an interruption can be put back. A run that stops
 * leaves the tracks in the old folder or in both, never in none.
 *
 * Cards for a single track or a part of the old folder follow their tracks
 * in the catalog (cardsAfterMove); the ones already written need writing anew.
 */
import type { Dir } from '../../platform/types';
import { trackRows, type Catalog, type CatalogTrack } from './catalog';
import { modeByCode } from './modes';
import { copyChecked, PACK_STAGE_SUFFIX, type PackTrack } from './pack';
import { planReorder, renumberTargets } from './repair';
import { folderName, helperFolders, isJunk, isOutOfOrder, MAX_TRACKS, missingTrackNumbers, type SdFolder, type SdScan } from './sd';

/** Room a file takes on the card: whole clusters, 32 KB on a card formatted as the box wants it. */
const CLUSTER = 32 * 1024;

export interface MoveInput {
  scan: SdScan;
  catalog: Pick<Catalog, 'folders'> | null;
  from: number;
  /** File names in the old folder. */
  files: readonly string[];
  /** The folder the tracks go into; one that is not on the card yet is made. */
  to: number;
  pureNumbers?: boolean;
  freeBytes?: number;
  clusterSize?: number;
}

export interface MovePlan {
  from: number;
  to: number;
  /** The target is not on the card yet. */
  created: boolean;
  /** In the order they had, numbered on behind the target's last track. */
  tracks: PackTrack[];
  /** What stays in the old folder, in order (planReorder). */
  rest: string[];
  bytes: number;
  /** What keeps the tracks from being moved, in plain German. */
  problem?: string;
}

const highest = (f: SdFolder | undefined) => Math.max(0, ...(f?.tracks ?? []).map((t) => t.number));

/** Why nothing can go into this folder (or out of it) now; undefined when it can. */
export function blocker(scan: SdScan, n: number): string | undefined {
  const name = folderName(n);
  if (scan.tempDirs.some((t) => t.folder === null || helperFolders(t).includes(n))) return `Eine frühere Änderung an Ordner ${name} wurde unterbrochen. Erst die Dateien zurücklegen, unter „SD-Karte prüfen“.`;
  if (scan.readOnly?.some((p) => p === name || p.startsWith(`${name}/`))) return `Ordner ${name} ist schreibgeschützt. Den Schutz erst unter „SD-Karte prüfen“ aufheben.`;
  if (scan.folders.find((f) => f.number === n)?.subfolders.length) return `In Ordner ${name} liegen Unterordner. Aufräumen unter „SD-Karte prüfen“.`;
  return undefined;
}

export interface MoveTarget {
  number: number;
  title: string;
  tracks: number;
  /** Tracks that still go in. */
  room: number;
}

/** The folders on the card tracks of `from` can go into, by number. */
export function moveTargets(scan: SdScan, catalog: Pick<Catalog, 'folders'> | null, from: number): MoveTarget[] {
  return scan.folders
    .filter((f) => f.number !== from)
    .map((f) => ({ number: f.number, title: catalog?.folders[f.name]?.title?.trim() || `Ordner ${f.name}`, tracks: f.tracks.length, room: Math.max(0, MAX_TRACKS - highest(f)) }))
    .sort((a, b) => a.number - b.number);
}

/** The number a new folder for the tracks gets: the first one free on the card and in the catalog; undefined when all are taken. */
export function newMoveTarget(scan: SdScan, catalog: Pick<Catalog, 'folders'> | null): number | undefined {
  return renumberTargets(scan, catalog)[0];
}

export function planMove(i: MoveInput): MovePlan {
  const src = i.scan.folders.find((f) => f.number === i.from);
  const dst = i.scan.folders.find((f) => f.number === i.to);
  const plan: MovePlan = { from: i.from, to: i.to, created: !dst, tracks: [], rest: [], bytes: 0 };
  const stop = (problem: string): MovePlan => ({ ...plan, problem });
  if (!src) return stop(`Ordner ${folderName(i.from)} ist nicht mehr auf der SD-Karte. SD-Karte neu einlesen.`);
  if (i.from === i.to) return stop('Die Titel liegen schon in diesem Ordner.');
  const why = blocker(i.scan, i.from) ?? blocker(i.scan, i.to);
  if (why) return stop(why);
  if (!dst && !renumberTargets(i.scan, i.catalog).includes(i.to)) return stop(`Die Nummer ${folderName(i.to)} ist nicht frei.`);

  const wanted = new Set(i.files.map((f) => f.toLowerCase()));
  const rows = trackRows(src, i.catalog?.folders[src.name]).sort((a, b) => a.number - b.number);
  const going = rows.filter((r) => wanted.has(r.file.toLowerCase()));
  if (!going.length || going.length !== wanted.size) return stop(`In Ordner ${src.name} hat sich etwas geändert. SD-Karte neu einlesen.`);
  const last = highest(dst);
  if (last + going.length > MAX_TRACKS) {
    const room = MAX_TRACKS - last;
    return stop(room > 0 ? `In Ordner ${folderName(i.to)} ${room === 1 ? 'passt nur noch 1 Titel' : `passen nur noch ${room} Titel`}.` : `Ordner ${folderName(i.to)} ist voll.`);
  }
  plan.tracks = going.map((r, k) => {
    const t = src.tracks.find((x) => x.name === r.file)!;
    const number = last + 1 + k;
    return { from: r.file, to: `${String(number).padStart(3, '0')}${i.pureNumbers ? '' : t.suffix}.${t.ext}`, number, size: r.size, title: r.title };
  });
  plan.rest = rows.filter((r) => !wanted.has(r.file.toLowerCase())).map((r) => r.file);
  plan.bytes = plan.tracks.reduce((n, t) => n + t.size, 0);
  // The originals go only at the end: until then both need room.
  const cluster = i.clusterSize || CLUSTER;
  const need = plan.tracks.reduce((n, t) => n + Math.ceil(t.size / cluster) * cluster, 0) + 2 * cluster;
  if (i.freeBytes !== undefined && need > i.freeBytes) return stop('Auf der SD-Karte ist nicht genug Platz: Beim Verschieben liegen die Titel kurz doppelt darauf.');
  // What planReorder would refuse at the end is said before anything is copied.
  const later = planReorder(src, plan.rest, { pureNumbers: i.pureNumbers, tempDirs: i.scan.tempDirs }).leftovers[0];
  return later ? stop(later) : plan;
}

/**
 * Copies the tracks into the target and calls `arrived` (the catalog) once
 * all of them are there and checked. The originals stay: removing them is the
 * caller's next step. When anything fails, the copies go again.
 */
export async function copyToTarget(root: Dir, plan: MovePlan, opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; arrived: () => Promise<void>; stillHere?: () => boolean }): Promise<void> {
  const src = await root.dir(folderName(plan.from));
  // The card as planned: every track still there, with its size; no name in the target taken.
  const now = new Map((await src.list()).map((e) => [e.name.toLowerCase(), e.size]));
  if (plan.tracks.some((t) => now.get(t.from.toLowerCase()) !== t.size)) throw new Error(`In Ordner ${folderName(plan.from)} hat sich etwas geändert. SD-Karte neu einlesen.`);
  const name = folderName(plan.to);
  if (plan.created && (await root.exists(name))) throw new Error(`Ordner ${name} gibt es inzwischen schon. SD-Karte neu einlesen.`);
  const dst = await root.dir(name, { create: plan.created });
  const there = new Set((await dst.list()).map((e) => e.name.toLowerCase()));
  const taken = plan.tracks.find((t) => there.has(t.to.toLowerCase()));
  if (taken) throw new Error(`In Ordner ${name} gibt es ${taken.to} schon. SD-Karte neu einlesen.`);

  const mine = new Set<string>();
  let done = 0;
  try {
    for (const t of plan.tracks) {
      opts.signal?.throwIfAborted();
      mine.add(t.to + PACK_STAGE_SUFFIX);
      await copyChecked(src, t.from, dst, t.to + PACK_STAGE_SUFFIX, opts.signal, (n) => opts.onProgress?.(done + n, plan.bytes));
      done += t.size;
      opts.onProgress?.(done, plan.bytes);
    }
    opts.signal?.throwIfAborted();
    for (const t of plan.tracks) {
      mine.add(t.to);
      await dst.rename(t.to + PACK_STAGE_SUFFIX, t.to);
    }
    const sizes = new Map((await dst.list()).map((e) => [e.name.toLowerCase(), e.size]));
    const lost = plan.tracks.find((t) => sizes.get(t.to.toLowerCase()) !== t.size);
    if (lost) throw new Error(`${lost.to} in Ordner ${name} ist nach dem Umbenennen nicht mehr da.`);
    await opts.arrived();
  } catch (e) {
    // Another card may lie under the same path by now: nothing of it goes.
    if (opts.stillHere && !opts.stillHere()) throw e;
    for (const n of mine) if (await dst.exists(n).catch(() => false)) await dst.remove(n).catch(() => undefined);
    if (plan.created) {
      const rest = await dst.list().catch(() => null);
      if (rest?.every((x) => isJunk(x.name))) await root.remove(name, { recursive: true }).catch(() => undefined);
    }
    throw e;
  }
}

/**
 * The tracks arrived: their entries go into the target's list, with title,
 * length and origin. The old folder keeps its entries until the files go
 * there too. A new folder takes over what the old one is (kind, artist).
 */
export function noteArrival(c: Catalog, plan: MovePlan, opts: { title?: string; titles?: ReadonlyMap<string, { title?: string; durationSec?: number }>; now?: number } = {}): void {
  const now = opts.now ?? Date.now();
  const F = c.folders[folderName(plan.from)];
  const name = folderName(plan.to);
  const T = (c.folders[name] ??= {
    title: opts.title?.trim() || `Ordner ${name}`,
    ...(plan.created && F?.artist ? { artist: F.artist } : {}),
    ...(plan.created && F?.kind ? { kind: F.kind } : {}),
    tracks: [],
    addedAt: now,
    updatedAt: now,
  });
  const byFile = new Map((F?.tracks ?? []).map((t) => [t.file.toLowerCase(), t]));
  const arrived: CatalogTrack[] = plan.tracks.map((p) => {
    const was = byFile.get(p.from.toLowerCase());
    const shown = opts.titles?.get(p.from.toLowerCase());
    const { episode: _episode, ...rest } = was ?? { file: p.from };
    return { ...rest, file: p.to, title: was?.title?.trim() ? was.title : shown?.title || p.title, durationSec: was?.durationSec ?? shown?.durationSec, size: p.size };
  });
  const names = new Set(arrived.map((t) => t.file.toLowerCase()));
  T.tracks = [...T.tracks.filter((t) => !names.has(t.file.toLowerCase())), ...arrived];
  const used = new Set(arrived.map((t) => t.origin));
  const have = new Set((T.origins ?? []).map((o) => o.id));
  const more = (F?.origins ?? []).filter((o) => used.has(o.id) && !have.has(o.id));
  if (more.length) T.origins = [...(T.origins ?? []), ...more];
  T.updatedAt = now;
}

/**
 * The originals are gone and the old folder is numbered anew: cards for a
 * single track or a part of it follow their tracks. A part that was split
 * plays what stayed. The folder's own card cannot go to another folder; it
 * follows only the tracks that stayed. Returns how many cards play other
 * numbers now and need writing anew.
 */
export function cardsAfterMove(c: Pick<Catalog, 'folders' | 'extraCards'>, plan: MovePlan): number {
  const number = (file: string) => Number(/^\d+/.exec(file)?.[0] ?? 0);
  const gone = new Map(plan.tracks.map((t) => [number(t.from), t.number]));
  const stay = new Map(plan.rest.map((f, k) => [number(f), k + 1]));
  let changed = 0;
  const follow = (x: { mode: number; special?: number; special2?: number }, move?: () => void) => {
    const params = modeByCode(x.mode)?.params;
    if (params !== 'track' && params !== 'range') return;
    const a = x.special ?? 1;
    const b = params === 'range' ? (x.special2 ?? a) : a;
    const inside = (m: Map<number, number>) => [...m].filter(([old]) => old >= a && old <= b).map(([, now]) => now);
    const kept = inside(stay);
    const now = kept.length ? kept : move ? inside(gone) : [];
    if (!now.length) return;
    if (!kept.length) move!();
    const first = Math.min(...now);
    const last = Math.max(...now);
    if (kept.length && first === a && (params === 'track' || last === b)) return;
    x.special = first;
    if (params === 'range') x.special2 = last;
    changed++;
  };
  for (const x of c.extraCards) if (x.folder === plan.from) follow(x, () => (x.folder = plan.to));
  const own = c.folders[folderName(plan.from)]?.card;
  if (own) follow(own);
  return changed;
}

/**
 * What a folder's own card plays once tracks were deleted: the tracks it played, under their new numbers, else (all of
 * them gone, or in another order now) as many as are left. `list`: the files that stay, track 1 first. The same object
 * when nothing changes, also for an empty folder.
 */
export function cardAfterDelete<T extends { mode: number; special?: number; special2?: number }>(card: T, list: readonly string[]): T {
  const params = modeByCode(card.mode)?.params;
  if ((params !== 'track' && params !== 'range') || !list.length || card.special === undefined) return card;
  const a = card.special, b = params === 'range' ? (card.special2 ?? a) : a;
  const now = list.flatMap((f, i) => { const old = Number(/^\d+/.exec(f)?.[0] ?? 0); return old >= a && old <= b ? [i + 1] : []; });
  const inRow = now.length > 0 && now[now.length - 1] - now[0] === now.length - 1;
  const first = inRow ? now[0] : Math.min(a, list.length), last = inRow ? now[now.length - 1] : Math.min(b, list.length);
  if (first === a && (params === 'track' || last === b)) return card;
  return { ...card, special: first, ...(params === 'range' ? { special2: last } : {}) };
}

/** The tracks of a folder with a gap in their numbers, or that lie in another order on the card: their order for planReorder, else null. */
export function tidyList(folder: SdFolder): string[] | null {
  if (!missingTrackNumbers(folder).length && !isOutOfOrder(folder.tracks)) return null;
  return [...folder.tracks].sort((a, b) => a.number - b.number || a.order - b.order).map((t) => t.name);
}
