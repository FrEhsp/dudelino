/** "Ohne Karte" at the shelf: which folders of a box already have a card, remembered on this computer. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeCard } from '../../src/core/tonuino/card';

const db = new Map<string, unknown>();

vi.mock('../../src/platform/web/idb', () => ({
  kv: {
    get: async (key: string) => db.get(key),
    set: async (key: string, value: unknown) => void db.set(key, value),
  },
}));

/** A fresh start: new modules, the same store. */
async function load(read = true) {
  vi.resetModules();
  const store = await import('../../src/features/cards/writtenStore');
  if (read) await store.loadWritten();
  return store;
}
const saved = () => new Promise((r) => setTimeout(r, 0));

const folders = [
  { folder: 1, addedAt: 100, title: 'Konzert im Garten' },
  { folder: 2, addedAt: 200, title: 'Unter meinem Bett 7' },
  { folder: 45, addedAt: 300, title: 'Der Räuber Hotzenplotz' },
];

afterEach(() => db.clear());

describe('a card that was read', () => {
  const card = (folder: number, mode: number, special = 0, special2 = 0) => encodeCard({ folder, mode, special, special2 });
  const counts = new Map([[1, 12], [2, 0]]);

  it('counts for the folder it plays on this SD card, and for no other', async () => {
    const { folderOfReadCard } = await load(false);
    const of = (bytes: Uint8Array) => folderOfReadCard(bytes, (n) => counts.get(n));
    expect(of(card(1, 5))).toBe(1);
    expect(of(card(1, 4, 12))).toBe(1);
    expect(of(card(1, 7, 3, 9))).toBe(1);
    // Of another box: no such folder, an empty one, a title or range it does not have.
    expect(of(card(7, 5))).toBeUndefined();
    expect(of(card(2, 5))).toBeUndefined();
    expect(of(card(1, 4, 13))).toBeUndefined();
    expect(of(card(1, 7, 3, 20))).toBeUndefined();
    // Special cards, an empty card, other data, an unknown mode.
    expect(of(card(0, 255))).toBeUndefined();
    expect(of(card(0, 1, 30))).toBeUndefined();
    expect(of(card(1, 99))).toBeUndefined();
    expect(of(new Uint8Array(16))).toBeUndefined();
    expect(of(new Uint8Array(16).fill(7))).toBeUndefined();
  });

  it('takes the folder out of „Ohne Karte“', async () => {
    const s = await load();
    s.markWritten('box-a', [folders[0]]);
    const read = s.folderOfReadCard(card(2, 5), () => 3)!;
    s.markWritten('box-a', folders.filter((f) => f.folder === read));
    expect(s.withoutCard(s.writtenRecord.value, 'box-a', folders)).toEqual([folders[2]]);
    await saved();
  });
});

describe('folders without a card', () => {
  it('says nothing before a card of the box was written: older cards are not known', async () => {
    const s = await load();
    expect(s.withoutCard(s.writtenRecord.value, 'box-a', folders)).toBeNull();
    expect(s.withoutCard(s.writtenRecord.value, undefined, folders)).toBeNull();
    s.markWritten(undefined, folders);
    s.markWritten('box-a', []);
    expect(s.writtenRecord.value).toEqual({});
  });

  it('names the folders without a card, also after a restart', async () => {
    const first = await load();
    first.markWritten('box-a', folders.slice(0, 2));
    await saved();
    const again = await load();
    expect(again.withoutCard(again.writtenRecord.value, 'box-a', folders)).toEqual([folders[2]]);
    expect(again.withoutCard(again.writtenRecord.value, 'box-b', folders)).toBeNull();
  });

  it('keeps the cards of earlier starts when one is written before the record was read', async () => {
    const first = await load();
    first.markWritten('box-a', [folders[0]]);
    await saved();
    const again = await load(false);
    again.markWritten('box-a', [folders[1]]);
    await saved();
    expect(db.get('cards-written')).toEqual({ 'box-a': { '1': '100', '2': '200' } });
  });

  it('keeps the card when the folder gets another name, not when other content takes its number', async () => {
    const s = await load();
    s.markWritten('box-a', folders);
    expect(s.withoutCard(s.writtenRecord.value, 'box-a', [{ ...folders[0], title: 'Neuer Name' }])).toEqual([]);
    const other = { folder: 45, addedAt: 999, title: 'Die kleine Hexe' };
    expect(s.withoutCard(s.writtenRecord.value, 'box-a', [other])).toEqual([other]);
  });

  it('counts a folder without a known date by its number', async () => {
    const s = await load();
    s.markWritten('box-a', [{ folder: 7 }]);
    expect(s.withoutCard(s.writtenRecord.value, 'box-a', [{ folder: 7, addedAt: 5 }, { folder: 8 }])).toEqual([{ folder: 8 }]);
  });
});
