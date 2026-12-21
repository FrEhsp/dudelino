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

async function load() {
  db.clear();
  vi.resetModules();
  const design = await import('../../src/features/stickers/design');
  const placement = await import('../../src/features/stickers/placement');
  const content = await import('../../src/features/stickers/content');
  const store = await import('../../src/features/stickers/sheetStore');
  await store.restoreSheet();
  await new Promise((r) => setTimeout(r, 0));
  return { design, placement, content };
}

const lose = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `S${i}.png`, blob: new Blob([new Uint8Array(10 + i)]) }));
const slots = (spots: { sheet: number; slot: number }[]) => spots.map((s) => `${s.sheet}:${s.slot}`);

describe('marking labels as already gone (GTK 0.4.38)', () => {
  it('leaves the other stickers on their labels', async () => {
    const a = await load();
    a.content.addLooseStickers(lose(4));
    const vorher = slots(a.placement.placement.value.spots);
    expect(vorher).toEqual(['0:0', '0:1', '0:2', '0:3']);
    a.placement.setUsedSlots([1]);
    expect(a.design.usedSlots.value).toEqual([1]);
    const nachher = slots(a.placement.placement.value.spots);
    // Only the sticker on label 1 moves, to the next free label; the rest stay put.
    expect(nachher).toEqual(['0:0', '0:4', '0:2', '0:3']);
  });

  it('a label given back stays empty, nobody slides into it', async () => {
    const a = await load();
    a.content.addLooseStickers(lose(3));
    a.placement.setUsedSlots([0]);
    expect(slots(a.placement.placement.value.spots)).toEqual(['0:3', '0:1', '0:2']);
    a.placement.setUsedSlots([]);
    expect(a.design.usedSlots.value).toEqual([]);
    expect(slots(a.placement.placement.value.spots)).toEqual(['0:3', '0:1', '0:2']);
  });
});
