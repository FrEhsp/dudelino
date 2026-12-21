import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const db = new Map<string, unknown>();
vi.mock('../../src/platform/web/idb', () => ({
  kv: {
    get: async (key: string) => db.get(key),
    set: async (key: string, value: unknown) => void db.set(key, value),
    delete: async (key: string) => void db.delete(key),
    keys: async (prefix = '') => [...db.keys()].filter((k) => k.startsWith(prefix)),
  },
}));
import { boot, card, closeCard, openVolume, setCover, startOverUnreadable, updateCatalog } from '../../src/app/state';
import { parseCatalog } from '../../src/core/tonuino/catalog';
import { loadCovers } from '../../src/core/tonuino/covers';
import { CATALOG_FILE, COVERS_FILE } from '../../src/core/tonuino/sd';
import { asideName } from '../../src/core/tonuino/unreadable';
import { memDir } from '../../src/platform/memory';
import type { Platform, Volume } from '../../src/platform/types';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const HALF = '{"app":"tonuino-studio","folders":{"01":';

beforeAll(() => {
  boot({
    volumes: {
      subscribe: (cb: (v: Volume[]) => void) => {
        cb([]);
        return () => undefined;
      },
      info: async (v: Volume) => v.info,
    },
  } as unknown as Platform);
});

afterEach(() => closeCard());

describe('a card whose names stay unreadable', () => {
  it('keeps the broken file under a new name and lets names be saved again', async () => {
    const mem = memDir({ '01': { '001.mp3': 1000 }, [CATALOG_FILE]: HALF, [COVERS_FILE]: new Uint8Array([80, 75, 3, 4, 0, 0]) });
    await openVolume({ id: 'K', label: 'K', root: mem, info: { removable: true }, canEject: true });
    expect(card.value?.status, card.value?.error).toBe('ready');
    expect(card.value?.unreadable?.sort()).toEqual([COVERS_FILE, CATALOG_FILE].sort());
    await expect(updateCatalog((c) => void (c.name = 'Neu'))).rejects.toThrow(/nicht lesbar/);
    const kept = await startOverUnreadable();
    expect(kept.length).toBe(2);
    expect(kept.every((k) => /-kaputt-\d{4}-\d\d-\d\d\./.test(k))).toBe(true);
    // The broken files stay as they were, only under the new name.
    const names = kept.find((k) => k.endsWith('.json'))!;
    expect(new TextDecoder().decode(await mem.read(names))).toBe(HALF);
    expect(card.value?.unreadable).toBeUndefined();
    expect(card.value?.catalogOnCard).toBe(true);
    expect(parseCatalog(new TextDecoder().decode(await mem.read(CATALOG_FILE)))).not.toBeNull();
    // Names and covers can be saved again.
    expect(await setCover(1, JPEG)).toBe(true);
    await updateCatalog((c) => void (c.folders['01'].title = 'Bibi'));
    expect(parseCatalog(new TextDecoder().decode(await mem.read(CATALOG_FILE)))!.folders['01']).toMatchObject({ title: 'Bibi', cover: '01.jpg' });
    expect([...(await loadCovers(mem)).keys()]).toEqual(['01.jpg']);
    // Nothing more to do the second time.
    expect(await startOverUnreadable()).toEqual([]);
  });

  it('never takes a name already on the card', () => {
    const at = new Date(2026, 10, 13);
    expect(asideName(CATALOG_FILE, [], at)).toBe('tonuino-studio-kaputt-2026-11-13.json');
    expect(asideName(CATALOG_FILE, ['tonuino-studio-kaputt-2026-11-13.json'], at)).toBe('tonuino-studio-kaputt-2026-11-13-2.json');
    expect(asideName(COVERS_FILE, [], at)).toBe('tonuino-studio-covers-kaputt-2026-11-13.zip');
  });
});

describe('starting the names over (audit R3 Titel 1)', () => {
  it('notes every folder on the card, keeps the whole cover file and the box name', async () => {
    const { buildSmallId3 } = await import('../../src/core/audio/id3');
    const { saveCovers } = await import('../../src/core/tonuino/covers');
    const { buildShelf, folderFingerprint } = await import('../../src/core/tonuino/catalog');
    const { scanSd } = await import('../../src/core/tonuino/sd');
    const tagged = (title: string) => {
      const tag = buildSmallId3({ title, artist: 'Chor', album: 'Loses Album' });
      const out = new Uint8Array(tag.length + 2000);
      out.set(tag);
      return out;
    };
    const mem = memDir({ '01': { '001.mp3': 1000, '002.mp3': 1000 }, '02': { '001.mp3': 1500 }, '03': { '001.mp3': tagged('Erstes'), '002.mp3': tagged('Zweites') } });
    await saveCovers(mem, new Map([['01.jpg', JPEG], ['03.jpg', JPEG]]) as never);
    const scan = await scanSd(mem);
    const fp = (n: string) => folderFingerprint(scan.folders.find((f) => f.name === n)!);
    // Folder 01 whole in the broken file, folder 02 cut off in the middle.
    const entry01 = { title: 'Bibi', artist: 'Kiddinx', cover: '01.jpg', fingerprint: fp('01'), addedAt: 1, updatedAt: 1, tracks: [{ file: '001.mp3', title: 'Eins', durationSec: 61 }, { file: '002.mp3', title: 'Zwei', durationSec: 62 }] };
    const broken = `{\n "app": "tonuino-studio",\n "format": 1,\n "id": "card-1",\n "name": "Messkarte",\n "profile": "tng",\n "folders": {\n  "01": ${JSON.stringify(entry01)},\n  "02": {\n   "title": "Con`;
    await mem.write(CATALOG_FILE, new TextEncoder().encode(broken));
    // The copy on this computer knows folder 02.
    db.set('library:card-1', JSON.stringify({ app: 'tonuino-studio', format: 1, id: 'card-1', name: 'Lenas Box', profile: 'tng', folders: { '02': { title: 'Conni', fingerprint: fp('02'), addedAt: 1, updatedAt: 1, tracks: [{ file: '001.mp3', title: 'Conni eins', durationSec: 90 }] } } }));
    await openVolume({ id: 'L', label: 'L', root: mem, info: { removable: true }, canEject: true });
    expect(card.value?.unreadable).toEqual([CATALOG_FILE]);
    expect(await startOverUnreadable()).toHaveLength(1);
    const c = parseCatalog(new TextDecoder().decode(await mem.read(CATALOG_FILE)))!;
    expect(c.id).toBe('card-1');
    expect(c.name).toBe('Lenas Box');
    expect(c.folders['01']).toMatchObject({ title: 'Bibi', artist: 'Kiddinx', cover: '01.jpg' });
    expect(c.folders['01'].tracks.map((t) => t.durationSec)).toEqual([61, 62]);
    expect(c.folders['02']).toMatchObject({ title: 'Conni' });
    expect(c.folders['02'].tracks[0].durationSec).toBe(90);
    expect(c.folders['03']).toMatchObject({ title: 'Loses Album', artist: 'Chor', cover: '03.jpg' });
    expect(c.folders['03'].tracks.map((t) => t.title)).toEqual(['Erstes', 'Zweites']);
    // No folder shows as copied by another program, and the covers are still there.
    expect(buildShelf(scan, card.value!.catalog!).filter((s) => s.state !== 'ok')).toEqual([]);
    expect([...(await loadCovers(mem)).keys()].sort()).toEqual(['01.jpg', '03.jpg']);
    db.clear();
  });

  it('takes the box name from the broken file when this computer has no copy', async () => {
    const { salvageCatalog } = await import('../../src/core/tonuino/catalog');
    const s = salvageCatalog('{"app":"tonuino-studio","id":"x1","name":"Messkarte","folders":{"01":{"title":"A","tracks":[]},"02":{"title":"B","tra');
    expect(s).toMatchObject({ id: 'x1', name: 'Messkarte' });
    expect(Object.keys(s.folders)).toEqual(['01']);
    expect(salvageCatalog('\u0000\u0001garbage').folders).toEqual({});
  });
});
