import { describe, expect, it, vi } from 'vitest';

const db = new Map<string, unknown>();

vi.mock('../../src/platform/web/idb', () => ({
  kv: {
    get: async (key: string) => structuredClone(db.get(key)),
    set: async (key: string, value: unknown) => void db.set(key, structuredClone(value)),
    delete: async (key: string) => void db.delete(key),
    keys: async (prefix = '') => [...db.keys()].filter((k) => k.startsWith(prefix)),
  },
}));

/** A fresh start of the app: new modules, the same store. */
async function load() {
  vi.resetModules();
  const state = await import('../../src/app/state');
  const items = await import('../../src/features/cards/items');
  const design = await import('../../src/features/stickers/design');
  const placement = await import('../../src/features/stickers/placement');
  const store = await import('../../src/features/stickers/sheetStore');
  await store.restoreSheet();
  // The stored sheet of the box comes a moment later.
  await new Promise((r) => setTimeout(r, 0));
  return { state, items, design, placement, store };
}

describe('the half-done sticker sheet', () => {
  it('is still there after a restart: special cards, selection, labels gone', async () => {
    const a = await load();
    await a.items.addExtraCard({ folder: 0, mode: 1, special: 0, special2: 0 }, 'Schlummerkarte');
    const id = a.items.looseExtras.value[0].id;
    a.state.selection.value = new Set([3, 1]);
    a.design.usedSlots.value = [0, 4];
    await a.store.sheetSaved();

    const b = await load();
    expect(b.items.looseExtras.value.map((x) => x.label)).toEqual(['Schlummerkarte']);
    expect([...b.items.extraSelection.value]).toEqual([id]);
    expect([...b.state.selection.value]).toEqual([1, 3]);
    expect(b.design.usedSlots.value).toEqual([0, 4]);
  });

  it('keeps the labels gone for each paper: another paper starts free, back again they are there (audit R3 Sticker 3)', async () => {
    const a = await load();
    const first = a.design.printSetup.value.templateId;
    a.design.usedSlots.value = [2];
    const other = first === 'herma-5028' ? 'labelident-85x55' : 'herma-5028';
    a.design.updatePrint({ templateId: other });
    expect(a.design.usedSlots.value).toEqual([]);
    a.design.usedSlots.value = [0];
    await a.store.sheetSaved();
    // After a restart (on whichever paper this environment keeps): each paper has its own labels.
    const b = await load();
    const want: Record<string, number[]> = { [first]: [2], [other]: [0] };
    expect(b.design.usedSlots.value).toEqual(want[b.design.printSetup.value.templateId]);
    b.design.updatePrint({ templateId: first });
    expect(b.design.usedSlots.value).toEqual([2]);
    b.design.updatePrint({ templateId: other });
    expect(b.design.usedSlots.value).toEqual([0]);
  });

  it('keeps the stickers moved by hand when another paper is looked at and left again', async () => {
    const a = await load();
    const first = a.design.printSetup.value.templateId;
    const content = await import('../../src/features/stickers/content');
    content.addLooseStickers([{ name: 'Eins.png', blob: new Blob([new Uint8Array(10)]) }, { name: 'Zwei.png', blob: new Blob([new Uint8Array(11)]) }]);
    const spots = a.placement.placement.value.spots;
    expect(a.placement.placeSticker(spots[0], { ...spots[0], slot: 5 })).toBe(true);
    const moved = a.placement.stickerPins.value;
    expect(moved).not.toBeNull();
    const other = first === 'herma-5028' ? 'labelident-85x55' : 'herma-5028';
    a.design.updatePrint({ templateId: other });
    expect(a.placement.stickerPins.value).toBeNull();
    a.design.updatePrint({ templateId: first });
    expect(a.placement.stickerPins.value).toBe(moved);
    expect(a.placement.placement.value.moved).toBe(true);
  });
});
