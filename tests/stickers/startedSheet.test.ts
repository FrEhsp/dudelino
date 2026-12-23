/** The started sheet: labels gone (findings 1 and 2), what a print leaves behind (3), stickers taken off and back. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = new Map<string, unknown>();
vi.mock('../../src/platform/web/idb', () => ({
  kv: {
    get: async (key: string) => structuredClone(db.get(key)),
    set: async (key: string, value: unknown) => void db.set(key, structuredClone(value)),
    delete: async (key: string) => void db.delete(key),
    keys: async (prefix = '') => [...db.keys()].filter((k) => k.startsWith(prefix)),
  },
}));

import { goneAfterPrint, startsNewSheet, type PrintedSheet, type Spot } from '../../src/core/stickers/placement';
import { usedUpTo, withFirstField } from '../../src/features/stickers/summary';

async function load(n = 0) {
  vi.resetModules();
  const design = await import('../../src/features/stickers/design');
  const placement = await import('../../src/features/stickers/placement');
  const content = await import('../../src/features/stickers/content');
  const printed = await import('../../src/features/stickers/printedStore');
  const store = await import('../../src/features/stickers/sheetStore');
  await store.restoreSheet();
  await new Promise((r) => setTimeout(r, 0));
  const add = (from: number, count: number) => content.addLooseStickers(Array.from({ length: count }, (_, i) => ({ name: `S${String(from + i).padStart(2, '0')}.png`, blob: new Blob([new Uint8Array(10 + from + i)]) })));
  if (n) add(1, n);
  const page = (nr = 0) => (placement.placement.value.pages[nr] ?? []).map((x) => (x ? Number(x.title.replace(/\D/g, '')) : 0));
  return { design, placement, content, store, add, page, print: () => printed.markPrinted(undefined, []) };
}

beforeEach(() => db.clear());

describe('labels gone on the started sheet', () => {
  it('in their plain order all stickers move on, first free label or „Bis hier abgezogen“', async () => {
    const a = await load(12);
    a.placement.setUsedSlots(withFirstField([], 3));
    expect(a.page(0)).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(a.page(1).slice(0, 5)).toEqual([9, 10, 11, 12, 0]);
    a.placement.setUsedSlots(usedUpTo(a.design.usedSlots.value, 3));
    expect(a.page(0)).toEqual([0, 0, 0, 0, 1, 2, 3, 4, 5, 6]);
    expect(a.placement.placement.value.moved).toBe(false);
  });

  it('a single label gone, and all of them free again', async () => {
    const a = await load(10);
    a.placement.setUsedSlots([4]);
    expect(a.page(0)).toEqual([1, 2, 3, 4, 0, 5, 6, 7, 8, 9]);
    a.placement.setUsedSlots([]);
    expect(a.page(0)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(a.placement.placement.value.pages).toHaveLength(1);
  });

  it('moved by hand, only the sticker on it goes to the next free label', async () => {
    const a = await load(4);
    expect(a.placement.placeSticker({ sheet: 0, slot: 0 }, { sheet: 0, slot: 2 })).toBe(true);
    a.placement.setUsedSlots([1]);
    expect(a.page(0)).toEqual([3, 0, 1, 4, 2, 0, 0, 0, 0, 0]);
    a.placement.setUsedSlots([]);
    expect(a.page(0)).toEqual([3, 0, 1, 4, 2, 0, 0, 0, 0, 0]);
  });
});

describe('after printing', () => {
  const at = (...slots: number[]): Spot[] => slots.map((i) => ({ sheet: Math.floor(i / 10), slot: i % 10 }));

  it('goneAfterPrint: the labels of the last sheet', () => {
    expect(goneAfterPrint(at(4, 5, 6), 10, [0, 1, 2, 3])).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(goneAfterPrint(at(4, 5, 6, 7, 8, 9, 10, 11), 10, [0, 1, 2, 3])).toEqual([0, 1]);
    expect(goneAfterPrint(at(0, 1, 2, 3, 4, 5, 6, 7, 8, 9), 10)).toBeNull();
    expect(goneAfterPrint(at(0, 5), 10)).toEqual([0, 5]);
    expect(goneAfterPrint([], 10, [1])).toBeNull();
    expect(goneAfterPrint(at(0), 1)).toBeNull();
  });

  it('startsNewSheet: another choice, not none and not the printed one again', () => {
    const p: PrintedSheet = { templateId: 't', card: 'a', keys: ['f1', 'f2'], gone: [0, 1], spent: true };
    expect(startsNewSheet(p, 'a', ['f2', 'f1'])).toBe(false);
    expect(startsNewSheet(p, 'a', [])).toBe(false);
    expect(startsNewSheet(p, '', ['f1', 'f2'])).toBe(false);
    expect(startsNewSheet(p, 'a', ['f1'])).toBe(true);
    expect(startsNewSheet(p, 'a', ['f1', 'f2', 'f2#2'])).toBe(true);
    expect(startsNewSheet(p, 'b', ['f1', 'f2'])).toBe(true);
    expect(startsNewSheet({ ...p, spent: false }, 'a', ['f3'])).toBe(false);
    expect(startsNewSheet(null, 'a', ['f3'])).toBe(false);
  });

  it('the sheet stays as printed, the next choice starts on label 1, the rest is one step away', async () => {
    const a = await load(3);
    a.placement.setUsedSlots([0, 1, 2, 3]);
    a.print();
    expect(a.page(0)).toEqual([0, 0, 0, 0, 1, 2, 3, 0, 0, 0]);
    expect(a.placement.restOfSheet.value?.field).toBe(8);
    a.content.setLooseSelected(false);
    expect(a.design.usedSlots.value).toEqual([0, 1, 2, 3]);
    a.add(4, 2);
    expect(a.design.usedSlots.value).toEqual([]);
    expect(a.page(0).slice(0, 3)).toEqual([4, 5, 0]);
    a.placement.continueSheet();
    expect(a.page(0)).toEqual([0, 0, 0, 0, 0, 0, 0, 4, 5, 0]);
    expect(a.placement.restOfSheet.value).toBeNull();
    // Chosen on purpose: it stays with the next change.
    a.add(6, 1);
    expect(a.page(0)).toEqual([0, 0, 0, 0, 0, 0, 0, 4, 5, 6]);
  });

  it('labels marked after the print stay with the next choice', async () => {
    const a = await load(3);
    a.print();
    a.placement.setUsedSlots([0, 1]);
    a.add(4, 1);
    expect(a.page(0).slice(0, 7)).toEqual([0, 0, 1, 2, 3, 4, 0]);
  });

  it('starts on label 1 after a restart, the rest is still offered', async () => {
    const a = await load(3);
    a.placement.setUsedSlots([0, 1, 2, 3]);
    a.print();
    await a.store.sheetSaved();
    const b = await load(1);
    expect(b.design.usedSlots.value).toEqual([]);
    expect(b.placement.restOfSheet.value).toEqual({ field: 8, gone: [0, 1, 2, 3, 4, 5, 6] });
  });

  it('without a print the labels gone are still there after a restart', async () => {
    const a = await load(3);
    a.placement.setUsedSlots([0, 1]);
    await a.store.sheetSaved();
    expect((await load()).design.usedSlots.value).toEqual([0, 1]);
  });

  it('another paper in between: only the paper printed on starts anew', async () => {
    const a = await load(3);
    const first = a.design.printSetup.value.templateId;
    a.placement.setUsedSlots([0]);
    a.print();
    a.design.updatePrint({ templateId: first === 'herma-5028' ? 'labelident-85x55' : 'herma-5028' });
    expect(a.placement.restOfSheet.value).toBeNull();
    a.add(4, 1);
    a.design.updatePrint({ templateId: first });
    expect(a.design.usedSlots.value).toEqual([]);
    expect(a.placement.restOfSheet.value?.field).toBe(5);
  });
});

describe('takeOff', () => {
  it('comes back in the plain order, with all its copies', async () => {
    const a = await load(4);
    const second = a.content.stickerItems.value[1];
    a.placement.setCopies(second.key, 2);
    const back = a.placement.takeOff(second, true);
    expect(a.page(0).slice(0, 4)).toEqual([1, 3, 4, 0]);
    back();
    expect(a.page(0).slice(0, 6)).toEqual([1, 2, 2, 3, 4, 0]);
    const one = a.placement.takeOff(second);
    expect(a.page(0).slice(0, 5)).toEqual([1, 2, 3, 4, 0]);
    one();
    expect(a.page(0).slice(0, 5)).toEqual([1, 2, 2, 3, 4]);
  });

  it('comes back to its label once stickers were moved, also after another change', async () => {
    const a = await load(4);
    a.placement.placeSticker({ sheet: 0, slot: 1 }, { sheet: 0, slot: 7 });
    const item = a.placement.placement.value.pages[0][7]!;
    a.placement.takeOff(item)();
    expect(a.page(0)).toEqual([1, 0, 3, 4, 0, 0, 0, 2, 0, 0]);
    const back = a.placement.takeOff(item);
    expect(a.page(0)[7]).toBe(0);
    a.placement.placeSticker({ sheet: 0, slot: 0 }, { sheet: 0, slot: 9 });
    back();
    expect(a.page(0)).toEqual([0, 0, 3, 4, 0, 0, 0, 2, 0, 1]);
  });
});

describe('watchSheet', () => {
  it('takes back „Anzahl“, several clicks as one step', async () => {
    const a = await load(3);
    const key = a.content.stickerItems.value[0].key;
    const step = a.placement.watchSheet();
    expect(step()).toBeNull();
    a.placement.setCopies(key, 2);
    a.placement.setCopies(key, 3);
    const one = step()!;
    expect(a.page(0).slice(0, 5)).toEqual([1, 1, 1, 2, 3]);
    expect(one.left()).toBe(true);
    one.undo();
    expect(a.page(0).slice(0, 4)).toEqual([1, 2, 3, 0]);
    expect(one.left()).toBe(false);
  });

  it('takes back labels gone and freed, step by step, also with stickers moved', async () => {
    const a = await load(4);
    a.placement.placeSticker({ sheet: 0, slot: 0 }, { sheet: 0, slot: 2 });
    const before = a.page(0);
    const first = a.placement.watchSheet();
    a.placement.setUsedSlots([0, 1, 2]);
    const one = first()!, after = a.page(0);
    const second = a.placement.watchSheet();
    a.placement.startNewSheet();
    const two = second()!;
    two.undo();
    expect(a.design.usedSlots.value).toEqual([0, 1, 2]);
    expect(a.page(0)).toEqual(after);
    one.undo();
    expect(a.design.usedSlots.value).toEqual([]);
    expect(a.page(0)).toEqual(before);
  });

  it('labels come back while a sticker moved since stays where it is', async () => {
    const a = await load(3);
    const watch = a.placement.watchSheet();
    a.placement.setUsedSlots([0, 1]);
    const step = watch()!;
    a.placement.placeSticker({ sheet: 0, slot: 2 }, { sheet: 0, slot: 9 });
    step.undo();
    expect(a.design.usedSlots.value).toEqual([]);
    expect(a.page(0)[9]).toBe(1);
  });

  it('nothing is left after the print has started a new sheet, or on another paper', async () => {
    const a = await load(3);
    const watch = a.placement.watchSheet();
    a.placement.setUsedSlots([0, 1]);
    const step = watch()!;
    a.print();
    a.add(4, 1);
    expect(a.design.usedSlots.value).toEqual([]);
    expect(step.left()).toBe(false);
    const again = a.placement.watchSheet();
    a.placement.setUsedSlots([3]);
    const other = again()!;
    a.design.updatePrint({ templateId: a.design.printSetup.value.templateId === 'herma-5028' ? 'labelident-85x55' : 'herma-5028' });
    expect(other.left()).toBe(false);
  });

  it('taken back after a print, the sheet is as printed again', async () => {
    const a = await load(3);
    a.placement.setUsedSlots([0, 1]);
    a.print();
    const watch = a.placement.watchSheet();
    a.placement.startNewSheet();
    watch()!.undo();
    expect(a.design.usedSlots.value).toEqual([0, 1]);
    a.add(4, 1);
    expect(a.design.usedSlots.value).toEqual([]);
  });
});
