/**
 * Packs a series on the open card (core/tonuino/pack.ts): the covers of the
 * episodes first, then folder by folder with the catalog written after
 * each one, at the end the old folders' covers go and the card is read
 * again. A card written directly gets copies that are checked; a snapshot
 * of the web app (Paket) moves its files, they reach the card with the
 * next Paket like every other change. When the target's own episode is not
 * the first, the folder is put into the order of the episodes afterwards,
 * the way the folder page saves a new order (planReorder, runRepair), and
 * the cards follow their tracks.
 */
import { signal } from '@preact/signals';
import type { Catalog } from '../../core/tonuino/catalog';
import { applyArrival, applyRemoval, coversToDrop, reorderList, runPack, type PackPlan, type PackProgress, type PackRunResult } from '../../core/tonuino/pack';
import { planReorder } from '../../core/tonuino/repair';
import type { CardKey } from '../../app/cardkey';
import { card, changeCovers, needCard, openCardKey, rescan, runRepair, settings, updateCatalog, watchCard } from '../../app/state';
import { writeGuard } from '../../app/writeguard';
import { eitherSignal } from '../../core/covers/net';

/** What a run did, for the dialog and the line under "Platz auf der Karte". */
export interface PackOutcome extends PackRunResult {
  /** Ids of the cards to write anew: the episodes' and the ones that went along with their tracks. */
  cards: string[];
  /** Target folders whose own card plays a single track or a part, under other numbers now: to be written anew too. */
  folders: number[];
}

/** The last packing in this visit: "Meine Box" offers its cards until they were opened. */
export const packedSeries = signal<{ catalogId: string; title: string; target: number; cards: string[] } | null>(null);

/** A catalog change that has to reach the card: the old folder may only go once its tracks are noted. */
async function note(key: CardKey, mutate: (c: Catalog) => void): Promise<void> {
  await updateCatalog(mutate, { key });
}

/** Runs the plan. `key`: the card it was made for (openCardKey); the run stops when that card goes. */
export async function packOnCard(plan: PackPlan, opts: { signal?: AbortSignal; onProgress?: (p: PackProgress) => void; onOrder?: () => void; key?: CardKey } = {}): Promise<PackOutcome> {
  if (opts.key) needCard(opts.key);
  const s = card.value;
  const key = opts.key ?? openCardKey();
  if (!s?.scan || !key) throw new Error('Es ist keine SD-Karte geöffnet.');
  const members = plan.groups.flatMap((g) => g.members);
  // The episodes' covers under names of their own first: a card never points at a picture that is not there yet.
  const coverReady = await changeCovers((covers) => {
    for (const m of members) {
      const bytes = m.cover && covers.get(m.cover.from);
      if (m.cover && bytes) covers.set(m.cover.to, bytes);
    }
  }, key).catch(() => false);
  const cards: string[] = [];
  const folders: number[] = [];
  const watch = watchCard(key);
  const result = await writeGuard.during('tracks', () =>
    runPack(s.volume.root, plan, {
      how: s.volume.access === 'snapshot' ? 'move' : 'copy',
      signal: eitherSignal(opts.signal, watch.signal),
      stillHere: () => !watch.lost(),
      onProgress: opts.onProgress,
      arrived: async (group, member, first) => {
        let ids: string[] = [];
        await note(key, (c) => {
          const own = c.folders[group.name]?.card;
          ids = applyArrival(c, group, member, { first, coverReady });
          if (own && c.folders[group.name]?.card !== own) folders.push(group.target);
        });
        cards.push(...ids);
      },
      removed: async (_group, member) => note(key, (c) => applyRemoval(c, member)),
    }),
  );
  watch.stop();
  const lost = watch.lost();
  if (lost) {
    // Nothing more to do without the card; what arrived is noted on it.
    result.cancelled = false;
    result.error = lost.message;
    return { ...result, cards: [...new Set(cards)], folders: [...new Set(folders)] };
  }
  const packed = result.packed.map((x) => x.member);
  const gone = new Set(packed.filter((m) => !result.stuck.includes(m.number)).map((m) => m.number));
  // The old folders' pictures went to their episodes; copies no card took (a run that stopped early) go again.
  const used = new Set(card.value?.catalog?.extraCards.map((x) => x.cover));
  const unused = members.flatMap((m) => (m.cover && !used.has(m.cover.to) ? [m.cover.to] : []));
  await changeCovers((covers) => {
    for (const e of coversToDrop(packed.filter((m) => gone.has(m.number)))) covers.delete(e);
    for (const e of unused) covers.delete(e);
  }, key).catch(() => undefined);
  let scan = await rescan(key).catch(() => undefined);
  const targets = [...new Set(result.packed.map((x) => x.group.target))];
  if (scan && targets.length) await updateCatalog(() => undefined, { touchFolders: targets, key }).catch(() => undefined);
  // The episodes into their order, also after a run that stopped: what arrived is in the right place then.
  for (const group of plan.groups) {
    if (!group.reorder || !result.packed.some((x) => x.group === group)) continue;
    const folder = scan?.folders.find((f) => f.number === group.target);
    const list = folder && reorderList(group, folder);
    if (!folder || !list) continue;
    opts.onOrder?.();
    const why = 'Die Folgen stehen noch nicht in der richtigen Reihenfolge.';
    const reorder = planReorder(folder, list, { pureNumbers: settings.value.pureNumbers, tempDirs: scan?.tempDirs });
    if (reorder.leftovers.length) {
      result.error ??= `${why} ${reorder.leftovers[0]}`;
      continue;
    }
    try {
      // The cards follow their tracks with the files, also the folder's own one.
      const run = await runRepair(reorder, { kind: 'order', folders: () => [group.target], key, order: { folder: group.target, list } });
      scan = run.scan ?? scan;
      for (const x of run.cards) {
        if (x.how !== 'moved') continue;
        if (x.id === undefined) folders.push(x.folder);
        else cards.push(x.id);
      }
      if (run.result.error) result.error ??= `${why} ${run.result.error.message}`;
    } catch (e) {
      result.error ??= `${why} ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  const catalogId = card.value?.catalog?.id;
  if (catalogId && cards.length) packedSeries.value = { catalogId, title: plan.groups[0]?.title ?? plan.name, target: plan.groups[0]?.target ?? 0, cards: [...new Set(cards)] };
  return { ...result, cards: [...new Set(cards)], folders: [...new Set(folders)] };
}
