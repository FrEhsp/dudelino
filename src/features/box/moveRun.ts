/**
 * Moves tracks into another folder on the open card (core/tonuino/movetracks.ts):
 * copy and check, note them in the catalog, then remove the originals the way
 * the folder page saves a new order (planReorder, runRepair), so both folders
 * are numbered without a gap. Stops before the originals go when anything
 * fails, so a track is in one of the folders or in both, never in none.
 */
import type { CardKey } from '../../app/cardkey';
import { card, needCard, openCardKey, rescan, runRepair, settings, updateCatalog, watchCard } from '../../app/state';
import { writeGuard } from '../../app/writeguard';
import { eitherSignal } from '../../core/covers/net';
import type { Catalog } from '../../core/tonuino/catalog';
import { cardsAfterMove, copyToTarget, noteArrival, tidyList, type MovePlan } from '../../core/tonuino/movetracks';
import { planReorder } from '../../core/tonuino/repair';
import { folderName, REORDER_DONE_MARKER, transferMarker } from '../../core/tonuino/sd';
import { applyShownRows, type ShownRow } from './shownRows';

export interface MoveOutcome {
  /** Cards for single tracks or a part of a folder that need writing anew. */
  cards: number;
  /** The tracks arrived, but something after that did not go through, in plain German. */
  error?: string;
}

/** A catalog change that has to reach the card before the run goes on. */
async function note(key: CardKey, mutate: (c: Catalog) => void, touchFolders?: number[]): Promise<void> {
  await updateCatalog(mutate, { touchFolders, key });
}

/**
 * Runs the plan. Throws when nothing was moved (then the card is as it was);
 * a problem after the tracks arrived comes back in `error`. `rows`: the old
 * folder as shown, for titles the catalog does not know. `title`: the name of
 * a new folder. `key`: the card the plan was made for (openCardKey).
 */
export async function moveOnCard(
  plan: MovePlan,
  opts: { rows?: readonly ShownRow[]; title?: string; signal?: AbortSignal; onProgress?: (done: number, total: number) => void; onTidy?: () => void; key?: CardKey } = {},
): Promise<MoveOutcome> {
  if (opts.key) needCard(opts.key);
  const s = card.value;
  const key = opts.key ?? openCardKey();
  if (!s?.scan || !key) throw new Error('Es ist keine SD-Karte geöffnet.');
  if (plan.problem) throw new Error(plan.problem);
  const root = s.volume.root;
  const from = folderName(plan.from);
  const to = folderName(plan.to);
  return writeGuard.during('tracks', async () => {
    // A marker until the catalog knows the new tracks: after a crash the next start says „Übertragung abgebrochen“ (sd.ts TRANSFER_PREFIX).
    const marker = transferMarker(plan.to);
    const marked = s.volume.access !== 'snapshot' && (await root.write(marker, new Uint8Array(0)).then(() => true, () => false));
    const watch = watchCard(key);
    try {
      const signal = eitherSignal(opts.signal, watch.signal);
      const titles = new Map((opts.rows ?? []).map((r) => [r.file.toLowerCase(), r]));
      await copyToTarget(root, plan, { signal, onProgress: opts.onProgress, stillHere: () => !watch.lost(), arrived: () => note(key, (c) => noteArrival(c, plan, { title: opts.title, titles })) });
    } catch (e) {
      await rescan(key).catch(() => undefined);
      throw watch.lost() ?? e;
    } finally {
      watch.stop();
      if (marked && !watch.lost()) await root.remove(marker).catch(() => undefined);
    }
    opts.onTidy?.();
    const out: MoveOutcome = { cards: 0 };
    const both = `Die Titel sind in Ordner ${to}, in Ordner ${from} liegen sie auch noch.`;
    const say = (why: string, e: unknown) => (out.error ??= `${why} ${e instanceof Error ? e.message : String(e)}`);
    let scan = await rescan(key).catch(() => undefined);
    // Read again before the originals go: still this card, the copies in the target, the old folder as planned.
    const size = (n: number, file: string) => scan?.folders.find((f) => f.number === n)?.tracks.find((t) => t.name.toLowerCase() === file.toLowerCase())?.size;
    if (!scan || plan.tracks.some((t) => size(plan.to, t.to) !== t.size || size(plan.from, t.from) !== t.size)) {
      return { ...out, error: `${both} Die SD-Karte hat sich inzwischen geändert.` };
    }
    await updateCatalog(() => undefined, { touchFolders: [plan.to], key }).catch(() => undefined);
    const order = async (n: number, list: string[], why: string, prepare?: (c: Catalog) => void, cards = false, commit?: (c: Catalog) => void): Promise<boolean> => {
      const folder = scan?.folders.find((f) => f.number === n);
      if (!folder) {
        say(why, 'Die SD-Karte ließ sich nicht neu einlesen.');
        return false;
      }
      const p = planReorder(folder, list, { pureNumbers: settings.value.pureNumbers, tempDirs: scan?.tempDirs });
      if (p.leftovers.length) {
        say(why, p.leftovers[0]);
        return false;
      }
      try {
        const run = await runRepair(p, { kind: 'order', prepare, commit, folders: () => [n], key, ...(cards ? { order: { folder: n, list } } : {}) });
        if (cards) out.cards += run.cards.length;
        scan = run.scan ?? scan;
        if (run.result.error) say(why, run.result.error.message);
        // From this step on the new numbers count, also when the run stopped later (planReorder).
        return run.done.some((x) => x.op === 'mkdir' && x.path[1] === REORDER_DONE_MARKER);
      } catch (e) {
        say(why, e);
        return false;
      }
    };
    // The originals go: the old folder in its order without them, numbered from 1.
    const kept = new Set(plan.rest.map((f) => f.toLowerCase()));
    const rows = (opts.rows ?? []).filter((r) => kept.has(r.file.toLowerCase()));
    // The cards go along in the same write as the new numbers: with the SD card pulled right after it they would play other songs.
    let along: number | undefined;
    const cards = (c: Catalog) => { along = cardsAfterMove(c, plan); };
    const through = await order(plan.from, plan.rest, both, (c) => applyShownRows(c, plan.from, rows, { fill: true }), false, cards);
    if (through && along !== undefined) {
      out.cards += along;
      // No card or another one in the slot by now: said, although the tracks are where they belong.
      try { needCard(key); } catch (e) { say('Die Titel sind verschoben.', e); }
    } else if (through) {
      await note(key, (c) => {
        out.cards += cardsAfterMove(c, plan);
      }).catch((e: unknown) => say('Die Karten für einzelne Titel ließen sich nicht anpassen.', e));
    }
    // The target like after adding: no gap, and the tracks in the order of their numbers on the card.
    const target = scan?.folders.find((f) => f.number === plan.to);
    const list = target && tidyList(target);
    if (list && !out.error) await order(plan.to, list, `Die Titel in Ordner ${to} liegen noch nicht in der richtigen Reihenfolge.`, undefined, true);
    return out;
  });
}
