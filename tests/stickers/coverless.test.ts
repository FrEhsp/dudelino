import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/platform/web/idb', () => ({
  kv: { get: async () => undefined, set: async () => undefined, delete: async () => undefined, keys: async () => [] },
}));
import { card } from '../../src/app/state';
import { newCatalog } from '../../src/core/tonuino/catalog';
import { scanSd } from '../../src/core/tonuino/sd';
import { coverlessOnCard } from '../../src/features/stickers/coverless';
import { memDir } from '../../src/platform/memory';

afterEach(() => (card.value = null));

describe('„Fehlende Cover suchen“ on a card with folders the app does not know (audit R3 Cover 3)', () => {
  it('lists folders without an entry, as too vague a name, next to known ones', async () => {
    const root = memDir({ '01': { '001.mp3': 100 }, '02': { '001.mp3': 100 }, '03': { '001.mp3': 100 }, '04': {} });
    const scan = await scanSd(root);
    const catalog = newCatalog('Box');
    catalog.folders['01'] = { title: 'Der Grüffelo', artist: 'Julia Donaldson', cover: '01.jpg', tracks: [{ file: '001.mp3' }], addedAt: 1, updatedAt: 1 };
    catalog.folders['02'] = { title: 'Hexen gibt es doch', artist: 'Bibi Blocksberg', tracks: [{ file: '001.mp3' }], addedAt: 1, updatedAt: 1 };
    card.value = { volume: { id: 'v', label: 'v', root, info: {} }, status: 'ready', scan, catalog, catalogOnCard: false, covers: new Map([['01.jpg', new Uint8Array(1)]]), coverUrls: new Map(), info: {} } as never;
    const list = coverlessOnCard();
    // 01 has its cover, 04 is empty; 03 is on the card without an entry.
    expect(list.map((t) => t.folder)).toEqual([2, 3]);
    expect(list[1]).toMatchObject({ folder: 3, title: 'Ordner 03', query: '' });
    // The catalog itself stays as it is.
    expect(catalog.folders['03']).toBeUndefined();
  });

  it('leaves them out while the tonuino-studio.json is unreadable (saving would lay a new list over the old one)', async () => {
    const root = memDir({ '01': { '001.mp3': 100 }, '03': { '001.mp3': 100 } });
    const scan = await scanSd(root);
    const catalog = newCatalog('Box');
    catalog.folders['01'] = { title: 'Hexen gibt es doch', artist: 'Bibi Blocksberg', tracks: [{ file: '001.mp3' }], addedAt: 1, updatedAt: 1 };
    card.value = { volume: { id: 'v', label: 'v', root, info: {} }, status: 'ready', scan, catalog, catalogOnCard: true, unreadable: ['tonuino-studio.json'], covers: new Map(), coverUrls: new Map(), info: {} } as never;
    expect(coverlessOnCard().map((t) => t.folder)).toEqual([1]);
  });
});
