/** Karten und Dateien nach Löschen, Rückgängig, Verschieben und Reparieren. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalog, newCatalog, saveCatalog, type Catalog } from '../../src/core/tonuino/catalog';
import { checkHealth } from '../../src/core/tonuino/health';
import { cardsAfterRenames } from '../../src/core/tonuino/movetracks';
import { executePlan, planFix, planReorder, repairAll } from '../../src/core/tonuino/repair';
import { scanSd } from '../../src/core/tonuino/sd';
import { memDir, type MemTree } from '../../src/platform/memory';
import type { Platform } from '../../src/platform/types';

const nnn = (n: number) => `${String(n).padStart(3, '0')}.mp3`;
const tracks = (nums: number[], base: number): MemTree => Object.fromEntries(nums.map((n) => [nnn(n), new Uint8Array(40 + base + n).fill(base + n)]));
const own = (mode: number, special: number, special2 = 0) => ({ mode, special, special2 });

async function setup(tree: MemTree, change: (c: Catalog) => void) {
  vi.resetModules();
  const st = await import('../../src/app/state');
  const trashRun = await import('../../src/features/box/trashRun');
  const mt = await import('../../src/core/tonuino/movetracks');
  st.settings.value = { ...st.settings.value, pureNumbers: true };
  st.platform.value = { kind: 'web', os: 'linux', volumes: { info: async () => ({}) } } as unknown as Platform;
  const root = memDir(tree);
  const c = newCatalog('Box');
  for (const n of Object.keys(tree)) c.folders[n] = { title: `Album ${n}`, addedAt: 1, updatedAt: 1 } as never;
  change(c);
  await saveCatalog(root, c);
  st.card.value = { volume: { id: 'sd', label: 'SD', root, info: {}, canEject: false }, status: 'ready', scan: await scanSd(root), catalog: await loadCatalog(root), catalogOnCard: true, covers: new Map(), coverUrls: new Map(), info: {} } as never;
  await st.rescan();
  const trash = memDir({});
  trashRun.startTrash({ dir: async () => trash, freeBytes: async () => undefined }, () => undefined);
  await trashRun.refreshTrash();
  const cat = () => st.card.value!.catalog!;
  const folder = (n: number) => st.card.value!.scan!.folders.find((f) => f.number === n)!;
  /** Löschen und „Rückgängig“ wie in fach.ts und fach.tsx. */
  const removeAndUndo = async (n: number, files: string[]) => {
    const count = folder(n).tracks.length;
    const kept = await trashRun.keepTracks(n, files);
    const list = folder(n).tracks.map((t) => t.name).filter((f) => !files.includes(f));
    const run = await st.runRepair(planReorder(folder(n), list, { pureNumbers: true }), { kind: 'order', folders: () => [n], order: { folder: n, list } });
    expect(run.result.error).toBeUndefined();
    const back = await kept!.removed();
    const still = mt.cardsStillSo(cat(), run.cards);
    for (const e of back ?? []) await trashRun.putBackOnCard(e);
    expect(folder(n).tracks.length).toBe(count);
    await st.updateCatalog((x) => mt.undoCardChanges(x, still, true));
  };
  const move = async (from: number, files: string[], to: number) =>
    (await import('../../src/features/box/moveRun')).moveOnCard(mt.planMove({ scan: st.card.value!.scan!, catalog: cat(), from, files, to, pureNumbers: true }), {});
  return { st, root, cat, folder, removeAndUndo, move };
}
beforeEach(() => vi.restoreAllMocks());

describe('Rückgängig nach dem Löschen', () => {
  for (const files of [[3], [4], [5], [3, 4], [3, 4, 5], [1]]) {
    it(`von 3 bis 5, gelöscht: ${files.join(', ')}`, async () => {
      const a = await setup({ '02': tracks([1, 2, 3, 4, 5, 6], 20) }, (c) => {
        c.extraCards = [{ id: 'r', label: 'Folge 2', folder: 2, ...own(8, 3, 5) }] as never;
        c.folders['02'].card = own(8, 3, 5) as never;
      });
      await a.removeAndUndo(2, files.map(nnn));
      expect(a.cat().extraCards[0]).toMatchObject({ special: 3, special2: 5 });
      expect(a.cat().folders['02'].card).toMatchObject({ special: 3, special2: 5 });
    });
  }
  it('eigene Karte für einen Titel', async () => {
    const a = await setup({ '02': tracks([1, 2, 3, 4, 5], 20) }, (c) => { c.folders['02'].card = own(4, 3) as never; });
    await a.removeAndUndo(2, [nnn(3)]);
    expect(a.cat().folders['02'].card).toMatchObject({ special: 3 });
  });
});

it('Lücke geschlossen: die Karte für den fehlenden Titel spielt nicht still den nächsten', () => {
  const c = { folders: {}, extraCards: [{ id: 't', label: 'Lied C', folder: 2, ...own(4, 3) }, { id: 'u', label: 'Lied D', folder: 2, ...own(4, 4) }] } as never as Catalog;
  const changes = cardsAfterRenames(c, [{ op: 'rename', dir: ['02'], from: '004.mp3', to: '003.mp3' }] as never);
  expect(changes.map((x) => [x.id, x.how])).toEqual([['t', 'gone'], ['u', 'moved']]);
  expect(c.extraCards).toMatchObject([{ id: 'u', special: 3 }]);
});

describe('halb kopierter Titel', () => {
  const ctx = { profile: 'tng', trustsDirectoryOrder: true } as never;
  it('bleibt beim Sortieren als halb erkannt', async () => {
    const root = memDir({ '05': { '001.mp3': 1111, '002.mp3': 33, '002.mp3.tonuino-open': 0, '003.mp3': 4444 } } as never);
    await executePlan(root, planReorder((await scanSd(root)).folders[0], ['002.mp3', '003.mp3'], { pureNumbers: true }));
    expect((await scanSd(root)).folders[0]).toMatchObject({ unfinished: ['001.mp3'], tracks: [{ size: 33 }, { size: 4444 }] });
  });
  it('„Halben Titel löschen“ nach „Alles reparieren“ trifft den halben, nicht den heilen', async () => {
    const root = memDir({ '05': { '001.mp3': 1111, '003.mp3': 33, '003.mp3.tonuino-open': 0, '004.mp3': 4444, '005.mp3': 5555 } } as never);
    await repairAll(root, (s) => checkHealth(s, ctx));
    const scan = await scanSd(root);
    const fix = checkHealth(scan, ctx).issues.find((i) => i.fix?.kind === 'remove-empty-tracks')?.fix;
    if (fix) await executePlan(root, planFix(scan, fix));
    const sizes = (await scanSd(root)).folders[0].tracks.map((t) => t.size);
    expect(sizes).toEqual(expect.arrayContaining([1111, 4444, 5555]));
    expect(sizes).not.toContain(33);
  });
});

it('draußen umbenannte Dateien: nichts löschen, sondern neu einlesen', async () => {
  const a = await setup({ '02': tracks([1, 2, 3], 20) }, () => undefined);
  const plan = planReorder(a.folder(2), ['001.mp3', '003.mp3'], { pureNumbers: true });
  const dir = await a.root.dir('02');
  await dir.rename('002.mp3', 'x'); await dir.rename('003.mp3', '002.mp3'); await dir.rename('x', '003.mp3');
  const run = await a.st.runRepair(plan, { kind: 'order', folders: () => [2], order: { folder: 2, list: ['001.mp3', '003.mp3'] } });
  expect(run.result.error).toBeTruthy();
  expect((await dir.list()).filter((e) => e.kind === 'file').length).toBe(3);
});

describe('In anderen Ordner', () => {
  it('Ziel mit Lücke: die eigene Karte folgt ihrem Titel', async () => {
    const a = await setup({ '02': tracks([1, 2, 3], 20), '05': tracks([1, 2, 4, 5], 50) }, (c) => {
      c.folders['05'].card = own(4, 4) as never;
      c.extraCards = [{ id: 'k', label: 'K', folder: 5, ...own(4, 5) }] as never;
    });
    await a.move(2, ['001.mp3'], 5);
    expect(a.cat().folders['05'].card).toMatchObject({ special: 3 });
    expect(a.cat().extraCards[0]).toMatchObject({ special: 4 });
  });
  it('Quelle: spielte die eigene Karte genau den verschobenen Titel, wird es gesagt', async () => {
    const a = await setup({ '02': tracks([1, 2, 3, 4], 20), '05': tracks([1], 50) }, (c) => { c.folders['02'].card = own(8, 3, 4) as never; });
    expect((await a.move(2, ['003.mp3', '004.mp3'], 5)).cards).toBe(1);
    expect(a.cat().folders['02'].card!.special2).toBeLessThanOrEqual(2);
  });
});
