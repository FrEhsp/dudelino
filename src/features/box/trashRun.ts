/**
 * Deleting with a way back, on the open card (core/tonuino/trash.ts): copy to the computer, check, delete, and put
 * back again. The app says once where the trash is (startTrash); without one everything is deleted for good, and
 * trashRoom says so before anyone is asked.
 */
import { computed, effect, signal, untracked } from '@preact/signals';
import { isCard, isCardGone, keyOf, OtherCardError, type CardKey } from '../../app/cardkey';
import { card, changeCovers, needCard, rescan, runRepair, settings, updateCatalog, workOnCard } from '../../app/state';
import { writeGuard } from '../../app/writeguard';
import { eitherSignal } from '../../core/covers/net';
import { forgetFolder } from '../../core/tonuino/catalog';
import { tidyList, type CardChange } from '../../core/tonuino/movetracks';
import { planReorder } from '../../core/tonuino/repair';
import { folderName, transferMarker, type SdScan } from '../../core/tonuino/sd';
import { bringsCovers, coverNames, dropFromTrash, keepInTrash, listTrash, NameTaken, noteBack, planPutBack, putBack, stillThere, tidyTrash, trashRoom as roomFor, TrashError, type TrashEntry } from '../../core/tonuino/trash';
import type { Dir } from '../../platform/types';

/** Where the trash is on this computer. */
export interface TrashPlace {
  /** The folder; made when missing. */
  dir(): Promise<Dir>;
  /** Free bytes on its disk; undefined when the platform cannot tell. */
  freeBytes?(): Promise<number | undefined>;
}

let place: TrashPlace | null = null;
const entries = signal<TrashEntry[]>([]);
let listed = 0;

/** What was deleted from the open card and can come back, the newest first. */
export const deletedHere = computed<TrashEntry[]>(() => {
  const s = card.value;
  if (!s?.scan || !s.catalog) return [];
  return entries.value.filter((e) => e.catalogId === s.catalog!.id && !stillThere(e, s.scan!, s.catalog ?? null));
});

/** Reads the list again. */
export async function refreshTrash(): Promise<void> {
  const id = card.peek()?.catalog?.id;
  const run = ++listed;
  const list = place && id ? await listTrash(await place.dir(), id) : [];
  if (run === listed) entries.value = list;
}

/** Sets the trash of this computer, tidies it and follows the open card. `failed`: the list or the tidying did not work. Returns the function that stops following. */
export function startTrash(p: TrashPlace, failed: (e: unknown) => void = () => undefined): () => void {
  place = p;
  void p.dir().then((d) => tidyTrash(d)).catch(failed);
  let last: string | undefined;
  return effect(() => {
    const id = card.value?.catalog?.id;
    if (id === last) return;
    last = id;
    untracked(() => void refreshTrash().catch(failed));
  });
}

/** Whether so many bytes can come back after deleting: "size" (more than the trash holds), "space" (the disk is full), "none" (no trash here). */
export async function trashRoom(bytes: number): Promise<'ok' | 'size' | 'space' | 'none'> {
  if (!place) return 'none';
  try {
    await place.dir();
    return roomFor(bytes, await place.freeBytes?.());
  } catch {
    return 'none';
  }
}

export interface KeepRun {
  key?: CardKey;
  /** Stops the copying. Once `onKept` was called, it has no effect any more. */
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Every copy is there and checked, now the card is changed. */
  onKept?: () => void;
}

async function forget(list: readonly TrashEntry[]): Promise<void> {
  if (!place || !list.length) return;
  // No folder for it: never a reason to say that deleting failed.
  const d = await place.dir().catch(() => undefined);
  if (d) for (const e of list) await dropFromTrash(d, e).catch(() => undefined);
}

/**
 * After deleting: what is on the card after all needs no way back; then the limits. Only a fresh look at the card
 * can say so: without one everything stays in the trash. Never fails, the deleting is done.
 */
async function settle(list: readonly TrashEntry[], key: CardKey): Promise<TrashEntry[]> {
  const scan = await rescan(key).catch(() => undefined);
  const s = card.peek();
  const there = scan && isCard(s, key) ? list.filter((e) => stillThere(e, scan, s.catalog)) : [];
  await forget(there);
  await place?.dir().then((d) => tidyTrash(d)).catch(() => undefined);
  await refreshTrash().catch(() => undefined);
  return list.filter((e) => !there.includes(e));
}

export interface DeleteOutcome {
  /** Folders that are gone. */
  gone: number[];
  /** What can come back. */
  kept: TrashEntry[];
  /** Deleting stopped here. */
  error?: unknown;
}

/**
 * Deletes folders with their names, special cards and covers. With `keep` they are copied into the trash first, all
 * of them, and nothing goes from the card when one copy does not come about (TrashError) or `signal` stops it.
 */
export async function deleteFolders(numbers: readonly number[], opts: KeepRun & { keep: boolean }): Promise<DeleteOutcome> {
  if (opts.key) needCard(opts.key);
  const s = card.peek();
  const key = opts.key ?? keyOf(s);
  if (!s?.scan || !key) throw new OtherCardError(s);
  return writeGuard.during('delete', async () => {
    const kept = opts.keep ? await keep(numbers.map((folder) => ({ folder })), s.scan!, { ...opts, key }) : [];
    opts.onKept?.();
    const gone: number[] = [];
    let error: unknown;
    try {
      await workOnCard(key, async (root) => {
        // All folders first, then the list once: it is right for those that went, also when one does not go.
        for (const n of numbers) {
          if (await root.exists(folderName(n))) await root.remove(folderName(n), { recursive: true });
          gone.push(n);
        }
      });
    } catch (e) {
      error = e;
    }
    try {
      let pictures: string[] = [];
      if (gone.length) await updateCatalog((c) => { pictures = gone.flatMap((n) => forgetFolder(c, n, card.peek()?.covers.keys())); }, { gone, key });
      // A picture nobody shows any more does no harm in the cover file.
      if (pictures.length) await changeCovers((cv) => { for (const p of pictures) cv.delete(p); }, key).catch(() => undefined);
    } catch (e) {
      error ??= e;
    }
    return { gone, kept: await settle(kept, key), ...(error ? { error } : {}) };
  });
}

async function keep(what: readonly { folder: number; files?: readonly string[]; rows?: readonly { file: string; title: string }[] }[], scan: SdScan, opts: KeepRun & { key: CardKey }): Promise<TrashEntry[]> {
  if (!place) throw new TrashError('Auf diesem Computer gibt es keinen Platz dafür.');
  const kept: TrashEntry[] = [];
  try {
    const trash = await place.dir().catch((e: unknown) => { throw new TrashError(e instanceof Error ? e.message : String(e), { cause: e }); });
    const s = card.peek()!;
    const size = (w: (typeof what)[number]) => {
      const f = scan.folders.find((x) => x.number === w.folder);
      return w.files ? (f?.tracks ?? []).filter((t) => w.files!.includes(t.name)).reduce((n, t) => n + t.size, 0) : (f?.totalBytes ?? 0);
    };
    const total = what.reduce((n, w) => n + size(w), 0);
    let before = 0;
    for (const w of what) {
      kept.push(await workOnCard(opts.key, (root, lost) => keepInTrash(trash, root, { ...w, catalogId: opts.key.catalogId, catalog: s.catalog ?? null, covers: s.covers, scan }, {
        signal: eitherSignal(lost, opts.signal),
        onProgress: (done) => opts.onProgress?.(Math.min(total, before + done), total),
      })));
      before += size(w);
    }
    opts.signal?.throwIfAborted();
    return kept;
  } catch (e) {
    await forget(kept);
    throw e;
  }
}

/**
 * Single tracks of a folder into the trash, before the caller removes them (planReorder). `removed` says afterwards
 * whether that worked: it drops the copy when the tracks are still on the card. Resolves with what can come back.
 */
export async function keepTracks(folder: number, files: readonly string[], opts: KeepRun & { rows?: readonly { file: string; title: string }[] } = {}): Promise<{ removed: () => Promise<TrashEntry[]> }> {
  if (opts.key) needCard(opts.key);
  const s = card.peek();
  const key = opts.key ?? keyOf(s);
  if (!s?.scan || !key) throw new OtherCardError(s);
  const kept = await writeGuard.during('delete', () => keep([{ folder, files, rows: opts.rows }], s.scan!, { ...opts, key }));
  opts.onKept?.();
  return { removed: () => settle(kept, key) };
}

/** Whether copying to the trash failed, and not the card or the user: then deleting for good can be offered. */
export function onlyTrashFailed(e: unknown): boolean {
  return e instanceof TrashError && !isCardGone(e);
}

export interface PutBackOutcome {
  folder: number;
  /** In its old folder, else in a free one. */
  same: boolean;
  /** The files are back, but something after that did not go through, in plain German. */
  error?: string;
  /** Cards whose tracks have other numbers now that these are back. */
  cards?: CardChange[];
}

/** Puts an entry back on the open card and takes it out of the trash. Throws when nothing came back; the entry stays then. */
export async function putBackOnCard(e: TrashEntry, opts: { key?: CardKey; signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<PutBackOutcome> {
  const key = opts.key ?? keyOf(card.peek());
  if (!key || !place) throw new OtherCardError(card.peek());
  if (key.catalogId !== e.catalogId) throw new OtherCardError(card.peek());
  needCard(key);
  const trash = await place.dir();
  return writeGuard.during('tracks', async () => {
    const pureNumbers = settings.peek().pureNumbers;
    // As the card is now, not as it was when the message or the dialog came up.
    const plan = async (elsewhere = false) => {
      const scan = await rescan(key);
      const s = card.peek();
      if (!scan || !s?.catalog) throw new OtherCardError(s);
      const p = planPutBack(e, scan, s.catalog, { pureNumbers, freeBytes: s.info?.freeBytes, clusterSize: s.info?.clusterSize, elsewhere, reserved: deletedHere.peek().filter((o) => o.kind === 'folder' && o.id !== e.id).map((o) => o.folder) });
      if (p.problem) throw new Error(p.problem);
      return p;
    };
    const run = (p: Awaited<ReturnType<typeof plan>>) => workOnCard(key, async (root, lost) => {
      // As after an interrupted transfer: with the app closed in the middle, the next start says so (sd.ts TRANSFER_PREFIX).
      const marker = transferMarker(p.folder);
      const marked = p.files.length > 0 && card.peek()?.volume.access !== 'snapshot' && (await root.write(marker, new Uint8Array(0)).then(() => true, () => false));
      try {
        await putBack(trash, root, e, p, {
          signal: eitherSignal(lost, opts.signal),
          onProgress: opts.onProgress,
          arrived: async (pictures) => {
            const s = card.peek()!;
            const names = bringsCovers(e, p) ? coverNames(e, p, pictures, s.catalog!, s.covers) : new Map<string, string>();
            if (names.size && !(await changeCovers((cv) => { for (const [old, to] of names) cv.set(to, pictures.get(old)!); }, key))) throw new OtherCardError(card.peek());
            try {
              await updateCatalog((c) => noteBack(c, e, p, names), { key });
            } catch (err) {
              if (names.size) await changeCovers((cv) => { for (const to of names.values()) cv.delete(to); }, key).catch(() => undefined);
              throw err;
            }
          },
        });
      } finally {
        if (marked) await root.remove(marker).catch(() => undefined);
      }
    });
    let p = await plan();
    try {
      await run(p).catch(async (err: unknown) => {
        // Something else has its names by now: that stays, this goes into a free folder.
        if (!(err instanceof NameTaken) || !p.same || e.kind !== 'folder') throw err;
        p = await plan(true);
        await run(p);
      });
    } catch (err) {
      await rescan(key).catch(() => undefined);
      throw err;
    }
    // From here on it is on the card, checked and in the catalog.
    await forget([e]);
    await refreshTrash().catch(() => undefined);
    const out: PutBackOutcome = { folder: p.folder, same: p.same };
    const name = folderName(p.folder);
    try {
      const scan = await rescan(key);
      await updateCatalog(() => undefined, { touchFolders: [p.folder], key });
      const f = scan?.folders.find((x) => x.number === p.folder);
      if (f) {
        // The tracks go to their old place; a folder that was half there gets its order on the card again, where that is possible (sub-folders).
        const now = f.tracks.map((t) => t.name);
        const moved = p.order && p.order.join('/') !== now.join('/');
        const order = moved ? p.order! : p.created && e.kind === 'folder' ? null : tidyList(f);
        const steps = order && planReorder(f, order, { pureNumbers, tempDirs: scan!.tempDirs });
        if (steps && !(e.kind === 'folder' && steps.leftovers.length)) {
          const ordered = steps.leftovers.length ? undefined : await runRepair(steps, { kind: 'order', key, folders: () => [p.folder], order: { folder: p.folder, list: order!, added: p.files.map((x) => x.to), cards: e.cards.map((x) => x.id) } });
          // A card that came back and plays its old number again fits as it is.
          const cards = ordered?.cards.filter((x) => !e.cards.some((y) => y.id === x.id && y.special === x.now?.special && p.folder === e.folder)) ?? [];
          if (cards.length) out.cards = cards;
          const why = steps.leftovers[0] ?? ordered?.result.error?.message;
          if (why) out.error = `Die Reihenfolge in Ordner ${name} stimmt noch nicht. ${why}`;
        }
      }
    } catch (err) {
      out.error = `Ordner ${name} ließ sich danach nicht ganz fertig machen. ${err instanceof Error ? err.message : String(err)}`;
    }
    return out;
  });
}
