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
import { trackRows, type Catalog, type CatalogTrack, type ExtraCard } from './catalog';
import { modeByCode } from './modes';
import { copyChecked, PACK_STAGE_SUFFIX, type PackTrack } from './pack';
import { planReorder, renumberTargets, type PlanStep } from './repair';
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
  // Its copy would look whole: the mark of a half title stays with the old file (sd.ts OPEN_SUFFIX).
  const half = going.find((r) => src.unfinished?.includes(r.file));
  if (half) return stop(`„${half.title}“ ist nur halb kopiert. Erst unter „SD-Karte prüfen“ löschen.`);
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
    if (!now.length) {
      // The folder's own card, and all it played went elsewhere: it plays as many as are left, and that is said.
      if (move || !inside(gone).length) return;
      if (plan.rest.length) {
        x.special = Math.min(a, plan.rest.length);
        if (params === 'range') x.special2 = Math.max(x.special, Math.min(b, plan.rest.length));
      }
      changed++;
      return;
    }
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

/** What the folder's own card plays, when it plays a single track or a part of the folder. */
type OwnCard = NonNullable<Catalog['folders'][string]['card']>;

/** A card whose tracks got other numbers: the one in the hand still has the old ones and has to be written anew. */
export interface CardChange {
  folder: number;
  /** The further card (ExtraCard.id); missing for the folder's own card. */
  id?: string;
  /** How the card is called in the list; empty for the folder's own card. */
  label: string;
  /**
   * moved: the list has the new numbers, write the card anew.
   * gone: its tracks were deleted, the card is off the list; the folder's own card plays another song instead (`now`).
   * split: its tracks do not lie in a row any more, no card can play just them; the list keeps the old numbers.
   */
  how: 'moved' | 'gone' | 'split';
  /** The card before, to take the change back. */
  before: ExtraCard | OwnCard;
  /** What it plays now (moved, and always for the folder's own card while the folder has tracks). */
  now?: { special: number; special2?: number };
}

/** The name a card for a track or a part gets by itself (items.ts extraLabel): it names the numbers, so it goes along with them. */
const numberLabel = (x: { special?: number; special2?: number }, range: boolean) => (range ? `Titel ${x.special} bis ${x.special2}` : `Titel ${x.special}`);

/**
 * The cards of a folder follow its tracks: `to` has the new numbers of an old one, none when the track is gone.
 * `never`: no track had this number, so none went: a card for such numbers only stays as it is.
 */
function followCards(c: Pick<Catalog, 'folders' | 'extraCards'>, folder: number, to: (old: number, id?: string) => number | undefined, count?: number, fresh?: ReadonlySet<number>, never?: (old: number) => boolean): CardChange[] {
  const out: CardChange[] = [];
  const look = (x: { id?: string; mode: number; special?: number; special2?: number }): Pick<CardChange, 'how' | 'now'> | undefined => {
    const params = modeByCode(x.mode)?.params;
    if ((params !== 'track' && params !== 'range') || x.special === undefined) return undefined;
    const a = x.special, b = params === 'range' ? (x.special2 ?? a) : a;
    const now = new Set<number>();
    let went = false;
    for (let n = a; n <= b; n++) { went ||= !never?.(n); const t = to(n, x.id); if (t !== undefined) now.add(t); }
    if (!now.size) return went ? { how: 'gone' } : undefined;
    const first = Math.min(...now), last = Math.max(...now);
    // Added tracks in between belong to the part from now on.
    for (let n = first; n <= last; n++) if (!now.has(n) && !fresh?.has(n)) return { how: 'split' };
    if (first === a && last === b) return undefined;
    return { how: 'moved', now: params === 'range' ? { special: first, special2: last } : { special: first } };
  };
  const kept: ExtraCard[] = [];
  for (const x of c.extraCards) {
    const r = x.folder === folder ? look(x) : undefined;
    if (r) out.push({ folder, id: x.id, label: x.label, before: structuredClone(x), ...r });
    if (r?.now) {
      const range = r.now.special2 !== undefined;
      const own = x.label === numberLabel(x, range);
      Object.assign(x, r.now);
      if (own) x.label = numberLabel(x, range);
    }
    if (r?.how !== 'gone') kept.push(x);
  }
  if (kept.length !== c.extraCards.length) c.extraCards = kept;
  const entry = c.folders[folderName(folder)];
  const r = entry?.card && look(entry.card);
  if (entry?.card && r) {
    const before = structuredClone(entry.card);
    // A folder always has its own card: with its tracks gone or scattered it plays as many as there are.
    const special = Math.min(before.special ?? 1, count ?? Infinity);
    const range = modeByCode(before.mode)?.params === 'range';
    const now = r.now ?? (count === 0 ? undefined : { special, ...(range ? { special2: Math.max(special, Math.min(before.special2 ?? special, count ?? Infinity)) } : {}) });
    if (now) entry.card = { ...before, ...now };
    out.unshift({ folder, label: '', how: r.how, before, now });
  }
  return out;
}

/**
 * After a reorder or delete (planReorder): `list` are the files that stay, track 1 first, under their old names.
 * `merged`: the tracks that are missing are part of this file now ("Zusammenfügen"), their cards play that one.
 * `added`: files that came just now and have their place in the order. `cards`: the ids of the cards that came with them;
 * only those mean the added files, a card that already was there for the same number played nothing.
 */
export function cardsAfterOrder(c: Pick<Catalog, 'folders' | 'extraCards'>, folder: number, list: readonly string[], opts: { merged?: string; added?: readonly string[]; cards?: readonly string[] } = {}): CardChange[] {
  const no = (f: string) => Number(/^\d+/.exec(f)?.[0] ?? 0);
  const to = new Map<number, number>();
  // Of two files with the same number the first one is the one the card meant.
  const added = new Set(opts.added);
  const fresh = new Set<number>(), came = new Map<number, number>();
  list.forEach((f, i) => {
    if (added.has(f)) { fresh.add(i + 1); came.set(no(f), i + 1); }
    else if (!to.has(no(f))) to.set(no(f), i + 1);
  });
  const into = opts.merged === undefined ? -1 : list.indexOf(opts.merged);
  return followCards(c, folder, (n, id) => to.get(n) ?? (id !== undefined && opts.cards?.includes(id) ? came.get(n) : undefined) ?? (into < 0 ? undefined : into + 1), list.length, fresh, added.size ? (n) => !to.has(n) : undefined);
}

/**
 * After steps that gave tracks a lower number ("Lücken schließen"). A higher number is a second file with the same
 * number that went to the end: the card keeps playing the first one. `whole`: no step is missing. From the first gap on
 * every track gets another number then, so a number that did not move had no track: the part of a card goes on without it.
 */
export function cardsAfterRenames(c: Pick<Catalog, 'folders' | 'extraCards'>, done: readonly PlanStep[], whole = true): CardChange[] {
  const byFolder = new Map<number, Map<number, number>>();
  /** Numbers a track moved to: no track had them before, unless it moved on itself. A card for one played nothing. */
  const taken = new Map<number, Set<number>>();
  const no = (f: string) => Number(/^(\d{3})(?!\d)/.exec(f)?.[1] ?? 0);
  for (const s of done) {
    if (s.op !== 'rename' || s.dir.length !== 1 || !/^\d{2}$/.test(s.dir[0])) continue;
    const a = no(s.from), b = no(s.to), folder = Number(s.dir[0]);
    if (!b || b >= a) continue;
    taken.set(folder, (taken.get(folder) ?? new Set<number>()).add(b));
    byFolder.set(folder, (byFolder.get(folder) ?? new Map<number, number>()).set(a, b));
  }
  return [...byFolder].flatMap(([folder, m]) => {
    const gap = Math.min(...m.values()), last = Math.max(...m.keys());
    const none = (n: number) => !m.has(n) && (taken.get(folder)!.has(n) || (n > gap && (whole || n < last)));
    return followCards(c, folder, (n) => m.get(n) ?? (none(n) ? undefined : n));
  });
}

const plays = (x: { special?: number; special2?: number }, y: { special?: number; special2?: number } | undefined) =>
  !!y && x.special === y.special && (y.special2 === undefined || x.special2 === y.special2);

/** All tracks are back and in the order of before, by their sizes: a new order or another track in between means other numbers. */
export const allBack = (before: readonly { size: number }[], now: { tracks: readonly { number: number; size: number }[] } | undefined): boolean =>
  now?.tracks.length === before.length && [...now.tracks].sort((a, b) => a.number - b.number).every((t, i) => t.size === before[i].size);

/** The changes whose cards nobody set differently since: ask before the tracks come back, their return moves the cards once more. */
export function cardsStillSo(c: Pick<Catalog, 'folders' | 'extraCards'>, changes: readonly CardChange[]): CardChange[] {
  return changes.filter((ch) => {
    const x = ch.id === undefined ? c.folders[folderName(ch.folder)]?.card : c.extraCards.find((y) => y.id === ch.id);
    return ch.how === 'gone' && ch.id !== undefined ? !x : !!x && !(ch.id !== undefined && (x as ExtraCard).folder !== ch.folder) && x.mode === ch.before.mode && plays(x, ch.now ?? ch.before);
  });
}

/**
 * Takes the changes back once the tracks have their old numbers again. What was set differently since stays.
 * `sure`: that was asked already (cardsStillSo).
 */
export function undoCardChanges(c: Pick<Catalog, 'folders' | 'extraCards'>, changes: readonly CardChange[], sure = false): void {
  for (const ch of changes) {
    if (ch.id === undefined) {
      const entry = c.folders[folderName(ch.folder)];
      if (entry?.card && entry.card.mode === ch.before.mode && (sure || plays(entry.card, ch.now))) entry.card = structuredClone(ch.before) as OwnCard;
      continue;
    }
    const i = c.extraCards.findIndex((x) => x.id === ch.id);
    if (ch.how === 'gone') { if (i < 0) c.extraCards.push(structuredClone(ch.before) as ExtraCard); }
    else if (i >= 0 && c.extraCards[i].mode === ch.before.mode && (sure || plays(c.extraCards[i], ch.now))) Object.assign(c.extraCards[i], { special: ch.before.special, special2: ch.before.special2, label: (ch.before as ExtraCard).label });
  }
}

/**
 * After "Rückgängig" on deleted tracks: the cards in the hand still have the numbers from before the deletion, and the
 * question about them was answered for a state that is gone again. Which of them do not fit now? `deleted`: the changes
 * of the deletion, `back`: those of the return (putBackOnCard), `undone`: undoCardChanges ran, all is as it was. Without
 * it the same number may be another song, so every card that changed is named.
 */
export function cardsAfterUndo(c: Pick<Catalog, 'folders' | 'extraCards'>, deleted: readonly CardChange[], back: readonly CardChange[], undone: boolean): CardChange[] {
  const key = (x: CardChange) => (x.id === undefined ? `own ${x.folder}` : x.id);
  const all = [...deleted, ...back];
  return [...new Set(all.map(key))].flatMap((k): CardChange[] => {
    const mine = all.filter((x) => key(x) === k), first = mine[0];
    const x = first.id === undefined ? c.folders[folderName(first.folder)]?.card : c.extraCards.find((y) => y.id === first.id);
    if (!x) return [{ ...first, how: 'gone', now: undefined }];
    const params = modeByCode(x.mode)?.params, range = params === 'range';
    if (params !== 'track' && !range) return [];
    const folder = first.id === undefined ? first.folder : (x as ExtraCard).folder;
    const same = undone && folder === first.folder && x.mode === first.before.mode && x.special === first.before.special && (!range || x.special2 === first.before.special2);
    if (same) return [];
    const split = !undone && mine.at(-1)!.how === 'split';
    return [{ ...first, folder, how: split ? 'split' : 'moved', now: split && first.id !== undefined ? undefined : { special: x.special!, ...(range ? { special2: x.special2 } : {}) } }];
  });
}

/** What to do with the cards, one line per card, for the message after the change. `title`: the name of a folder. */
export function cardChangeLines(changes: readonly CardChange[], title: (folder: number) => string): string[] {
  return changes.map((x) => {
    const name = `„${x.label || title(x.folder)}“`;
    const { special, special2 } = x.now ?? {};
    const plays = special === undefined ? '' : `Titel ${special}${special2 !== undefined && special2 !== special ? ` bis ${special2}` : ''}`;
    if (x.id === undefined && !plays) return `${name}: Der Ordner ist leer.`;
    // The own card stays in the list: say that the song is gone, not that it got another number.
    if (x.id === undefined && x.how === 'gone') {
      const same = special === x.before.special && (special2 === undefined || special2 === x.before.special2);
      return `${name}: ${special2 !== undefined ? 'Die Titel der Karte sind' : 'Der Titel der Karte ist'} nicht mehr da. ${same ? `Die Karte spielt jetzt etwas anderes: ${plays}.` : `Neu beschreiben, dann spielt sie etwas anderes: ${plays}.`}`;
    }
    if (x.how === 'gone') return `${name}: Der Titel ist gelöscht, die Karte spielt jetzt etwas anderes oder nichts. Löschen oder für etwas Neues nehmen.`;
    if (x.how === 'split' && !plays) return `${name}: Die Titel liegen nicht mehr hintereinander, die Karte spielt jetzt andere. Neu einrichten.`;
    return `${name}: ${x.how === 'split' ? 'Die Titel liegen nicht mehr hintereinander. Neu' : 'neu'} beschreiben für ${plays}.`;
  });
}

/** The tracks of a folder with a gap in their numbers, or that lie in another order on the card: their order for planReorder, else null. */
export function tidyList(folder: SdFolder): string[] | null {
  if (!missingTrackNumbers(folder).length && !isOutOfOrder(folder.tracks)) return null;
  return [...folder.tracks].sort((a, b) => a.number - b.number || a.order - b.order).map((t) => t.name);
}
