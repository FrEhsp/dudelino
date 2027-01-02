/**
 * Deleting with a way back: what comes back
 * and where, the limits, and that a run cut off at any point never loses a track.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalog, newCatalog, saveCatalog, type Catalog } from '../../src/core/tonuino/catalog';
import { loadCovers, saveCovers } from '../../src/core/tonuino/covers';
import { planRenumberFolder, planReorder } from '../../src/core/tonuino/repair';
import { isOutOfOrder, scanSd } from '../../src/core/tonuino/sd';
import { keepInTrash, listTrash, tidyTrash, TRASH_MAX_BYTES, TRASH_RESERVE, trashRoom, type TrashEntry } from '../../src/core/tonuino/trash';
import { memDir, type MemTree } from '../../src/platform/memory';
import type { Dir, Platform } from '../../src/platform/types';
import { exactCase, fault, FaultDir, type Fault } from '../helpers/faultfs';

const DAY = 86_400_000;
/** The content says which track it is: folder * 10 + number. Every size is its own. */
const bytes = (id: number) => new Uint8Array(40 + id).fill(id);
const TITLES: Record<number, string> = { 21: 'Zwei A', 22: 'Zwei B', 23: 'Zwei C', 24: 'Zwei D', 51: 'Fünf A', 52: 'Fünf B', 53: 'Fünf C', 71: 'Sieben A' };
const tracks = (...ids: number[]): MemTree => Object.fromEntries(ids.map((id, i) => [`${String(i + 1).padStart(3, '0')}.mp3`, bytes(id)]));
const TREE = (): MemTree => ({ '02': tracks(21, 22, 23, 24), '05': { ...tracks(51, 52, 53), 'cover.jpg': bytes(9), Bonus: { 'liesmich.txt': 'Hallo' } }, '07': tracks(71) });
const PIC = (n: number) => new Uint8Array([n, n, n]);

function catalogOf(t: MemTree): Catalog {
  const c = newCatalog('Box');
  c.id = 'box-1';
  for (const [name, files] of Object.entries(t)) {
    const list = Object.entries(files as MemTree).filter(([f]) => f.endsWith('.mp3')) as [string, Uint8Array][];
    c.folders[name] = {
      title: `Album ${name}`, artist: `Wer ${name}`, kind: 'musik', cover: `${name}.jpg`, addedAt: 1000 + Number(name), updatedAt: 1,
      tracks: list.map(([file, b]) => ({ file, title: TITLES[b[0]], durationSec: 60, size: b.length })),
    };
  }
  c.extraCards = [{ id: 'k5', label: 'Nur Fünf B', folder: 5, mode: 4, special: 2, special2: 0, cover: 'k5.jpg' }, { id: 'k2', label: 'Zwei', folder: 2, mode: 4, special: 1, special2: 0 }];
  return c;
}
async function makeCard(t = TREE()): Promise<Dir> {
  const root = memDir(t);
  await saveCatalog(root, catalogOf(t));
  await saveCovers(root, new Map([...Object.keys(t).map((n) => [`${n}.jpg`, PIC(Number(n))] as const), ['k5.jpg', PIC(55)]]));
  return root;
}

/** The app started anew on this card, with this trash. */
async function app(root: Dir, trash: Dir, more: { free?: number; info?: object } = {}) {
  vi.resetModules();
  const st = await import('../../src/app/state');
  const run = await import('../../src/features/box/trashRun');
  st.settings.value = { ...st.settings.value, pureNumbers: true };
  st.platform.value = { kind: 'web', os: 'linux', volumes: { info: async () => more.info ?? {} } } as unknown as Platform;
  const open = async (r: Dir, id = 'sd') => {
    const catalog = await loadCatalog(r);
    st.card.value = { volume: { id, label: 'SD', root: r, info: {}, canEject: false }, status: 'ready', scan: await scanSd(r), catalog: catalog ?? newCatalog('leer'), catalogOnCard: !!catalog, covers: await loadCovers(r).catch(() => new Map()), coverUrls: new Map(), info: {} } as never;
    await st.rescan();
    await run.refreshTrash();
  };
  const errors: unknown[] = [];
  run.startTrash({ dir: async () => trash, freeBytes: async () => more.free }, (e) => errors.push(e));
  await open(root);
  const reorder = async (n: number, list: string[]) => st.runRepair(planReorder(st.card.value!.scan!.folders.find((f) => f.number === n)!, list, { pureNumbers: true }), { kind: 'order', folders: () => [n], order: { folder: n, list } });
  /** Deletes tracks as the folder page does when saving. */
  const deleteTracks = async (n: number, files: string[], order?: string[]) => {
    const k = await run.keepTracks(n, files);
    const all = st.card.value!.scan!.folders.find((f) => f.number === n)!.tracks.map((t) => t.name);
    const list = order ?? all.filter((f) => !files.includes(f));
    const r = await reorder(n, list);
    return { r, kept: await k.removed() };
  };
  return { st, run, open, reorder, deleteTracks, errors };
}

/** Everything on a card: contents, names, covers and special cards. */
async function look(root: Dir) {
  const c = await loadCatalog(root);
  const covers = await loadCovers(root);
  const files = async (d: Dir): Promise<Record<string, unknown>> => {
    const o: Record<string, unknown> = {};
    for (const e of [...(await d.list())].sort((a, b) => (a.name < b.name ? -1 : 1))) o[e.name] = e.kind === 'directory' ? await files(await d.dir(e.name)) : [...(await d.read(e.name))].join();
    return o;
  };
  const tree = await files(root);
  delete tree['tonuino-studio.json'];
  delete tree['tonuino-studio-covers.zip'];
  const names = Object.fromEntries(Object.entries(c?.folders ?? {}).map(([n, f]) => [n, { title: f.title, artist: f.artist, addedAt: f.addedAt, cover: f.cover && [...(covers.get(f.cover) ?? [])].join(), tracks: f.tracks.map((t) => [t.file, t.title, t.durationSec]) }]));
  return { tree, names, cards: (c?.extraCards ?? []).map((x) => ({ ...x, cover: x.cover && [...(covers.get(x.cover) ?? [])].join() })).sort((a, b) => a.id.localeCompare(b.id)) };
}
/** Contents (first byte) and titles of a folder's tracks, in the order the box plays them. */
async function album(root: Dir, name: string) {
  const c = await loadCatalog(root);
  const f = (await scanSd(root)).folders.find((x) => x.name === name);
  const d = await root.dir(name);
  const out = [];
  for (const t of f?.tracks ?? []) out.push([(await d.read(t.name))[0], c?.folders[name]?.tracks.find((x) => x.file === t.name)?.title]);
  return out;
}
const named = (...l: number[]) => l.map((n) => [n, TITLES[n]]);
/** The first bytes of all music below a folder, helper folders too. */
async function music(d: Dir): Promise<number[]> {
  const out: number[] = [];
  for (const e of await d.list()) {
    if (e.kind === 'directory') out.push(...(await music(await d.dir(e.name))));
    else if (/\.mp3$/.test(e.name)) {
      const b = await d.read(e.name);
      if (b.length === 40 + b[0]) out.push(b[0]);
    }
  }
  return out;
}
async function inTrash(trash: Dir): Promise<number[]> {
  const out: number[] = [];
  for (const e of await listTrash(trash, 'box-1')) out.push(...(await music(await (await trash.dir('box-1')).dir(e.id))));
  return out;
}

beforeEach(() => { vi.restoreAllMocks(); });

describe('a deleted folder', () => {
  it('comes back as it was: files, sub-folder, names, order, cover, special cards', async () => {
    const root = await makeCard(), trash = memDir({}, 'pk');
    const before = await look(root);
    const a = await app(root, trash);
    const r = await a.run.deleteFolders([5], { keep: true });
    expect(r).toMatchObject({ gone: [5], kept: [{ kind: 'folder', folder: 5, title: 'Album 05', trackCount: 3 }] });
    const gone = await look(root);
    expect(gone.tree['05']).toBeUndefined();
    expect(gone.names['05']).toBeUndefined();
    expect(gone.cards.map((x) => x.id)).toEqual(['k2']);
    expect([...(await loadCovers(root)).keys()].sort()).toEqual(['02.jpg', '07.jpg']);
    expect(a.run.deletedHere.value.map((e) => e.title)).toEqual(['Album 05']);

    expect(await a.run.putBackOnCard(r.kept[0])).toEqual({ folder: 5, same: true });
    expect(await look(root)).toEqual(before);
    expect(a.st.card.value!.catalog!.folders['05'].title).toBe('Album 05');
    expect(a.run.deletedHere.value).toEqual([]);
    expect(await trash.list()).toHaveLength(1);
    await tidyTrash(trash);
    expect(await trash.list()).toEqual([]);
  });

  it('later, after a new start of the app and on a disk that tells upper from lower case', async () => {
    const root = await makeCard(), trash = exactCase(memDir({}, 'pk'));
    const before = await look(root);
    await (await app(root, trash)).run.deleteFolders([5, 2], { keep: true });
    const a = await app(root, trash);
    expect(a.run.deletedHere.value.map((e) => e.folder).sort()).toEqual([2, 5]);
    for (const e of a.run.deletedHere.value) await a.run.putBackOnCard(e);
    expect(await look(root)).toEqual(before);
    expect(a.errors).toEqual([]);
  });

  it('its number is taken: it goes into the first free one, the others stay as they are', async () => {
    const root = await makeCard(), trash = memDir();
    let a = await app(root, trash);
    const { kept } = await a.run.deleteFolders([5], { keep: true });
    const d = await root.dir('05', { create: true });
    await d.write('001.mp3', bytes(88));
    await a.st.rescan();
    await a.st.updateCatalog((c) => { c.folders['05'] = { title: 'Neu', tracks: [{ file: '001.mp3', title: 'Neu 1' }], addedAt: 77, updatedAt: 1 }; }, { touchFolders: [5] });
    await a.st.setCover(5, PIC(99));
    const before = await look(root);
    a = await app(root, trash);
    expect(await a.run.putBackOnCard(kept[0])).toEqual({ folder: 1, same: false });
    const now = await look(root);
    expect(now.names['01']).toMatchObject({ title: 'Album 05', cover: '5,5,5', tracks: [['001.mp3', 'Fünf A', 60], ['002.mp3', 'Fünf B', 60], ['003.mp3', 'Fünf C', 60]] });
    expect(now.cards.find((x) => x.id === 'k5')).toMatchObject({ folder: 1, cover: '55,55,55' });
    expect((await loadCatalog(root))!.folders['01'].cover).toBe('01.jpg');
    for (const n of ['02', '05', '07']) {
      expect(now.tree[n]).toEqual(before.tree[n]);
      expect(now.names[n]).toEqual(before.names[n]);
    }
  });

  it('the free one is not where another deleted folder came from: cards still point there', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const { kept } = await a.run.deleteFolders([2, 5], { keep: true });
    for (const n of ['01', '05']) await (await root.dir(n, { create: true })).write('001.mp3', bytes(88));
    await a.st.rescan();
    const [two, five] = [2, 5].map((n) => kept.find((k) => k.folder === n)!);
    expect(await a.run.putBackOnCard(five)).toEqual({ folder: 3, same: false });
    expect(await a.run.putBackOnCard(two)).toEqual({ folder: 2, same: true });
  });

  it('a file of the same name and size with other sound is never written over', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const { kept } = await a.run.deleteFolders([7], { keep: true });
    const strange = bytes(71).fill(3);
    await (await root.dir('07', { create: true })).write('001.mp3', strange);
    await a.st.rescan();
    expect(await a.run.putBackOnCard(kept[0])).toEqual({ folder: 1, same: false });
    expect(await (await root.dir('07')).read('001.mp3')).toEqual(strange);
    expect(await album(root, '01')).toEqual(named(71));
  });

  it('half deleted (the card failed in between): the rest comes back into it, in the right order on the card', async () => {
    const root = await makeCard(), trash = memDir();
    const before = await look(root);
    const a = await app(root, trash);
    const inner = await root.dir('05');
    vi.spyOn(root, 'remove').mockImplementationOnce(async () => { await inner.remove('001.mp3'); await inner.remove('cover.jpg'); throw new Error('Ein-/Ausgabefehler'); });
    const r = await a.run.deleteFolders([5], { keep: true });
    expect(r.gone).toEqual([]);
    expect(r.error).toBeTruthy();
    expect(r.kept).toHaveLength(1);
    expect(await a.run.putBackOnCard(r.kept[0])).toEqual({ folder: 5, same: true });
    const now = await look(root);
    expect(now.tree['05']).toEqual(before.tree['05']);
    expect(now.names).toEqual(before.names);
  });

  it('a card that takes no changes: nothing is gone, and nothing is offered', async () => {
    const inner = await makeCard(), trash = memDir();
    const before = await look(inner);
    const a = await app(new FaultDir(inner, fault('cut', 0)), trash);
    const r = await a.run.deleteFolders([5], { keep: true });
    expect(r).toMatchObject({ gone: [], kept: [] });
    expect(String(r.error)).toContain('nicht bereit');
    expect(await look(inner)).toEqual(before);
    expect(await inTrash(trash)).toEqual([]);
  });

  it('the names cannot be written afterwards: the files are gone, so the way back stays', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const write = root.write.bind(root);
    vi.spyOn(root, 'write').mockImplementation((n, d, o) => (n === 'tonuino-studio.json' ? Promise.reject(new Error('Ein-/Ausgabefehler')) : write(n, d, o)));
    const r = await a.run.deleteFolders([5], { keep: true });
    expect(r).toMatchObject({ gone: [5], kept: [{ folder: 5 }] });
    expect(r.error).toBeTruthy();
    vi.restoreAllMocks();
    expect(await a.run.putBackOnCard(r.kept[0])).toEqual({ folder: 5, same: true });
    expect(await album(root, '05')).toEqual(named(51, 52, 53));
  });

  it('a folder the catalog does not know, and one that is only in the catalog', async () => {
    const root = await makeCard(), trash = memDir();
    await (await root.dir('09', { create: true })).write('001 Lied.mp3', bytes(90));
    const a = await app(root, trash);
    await a.st.updateCatalog((c) => { c.folders['11'] = { title: 'Nur Name', tracks: [], addedAt: 5, updatedAt: 5 }; });
    const before = await look(root);
    const { kept } = await a.run.deleteFolders([9, 11], { keep: true });
    expect(kept.map((e) => [e.title, e.trackCount])).toEqual([['Ordner 09', 1], ['Nur Name', 0]]);
    expect(a.run.deletedHere.value).toHaveLength(2);
    for (const e of kept) expect(await a.run.putBackOnCard(e)).toMatchObject({ folder: e.folder, same: true });
    expect(await look(root)).toEqual(before);
  });

  it('a folder without a file comes back as a folder, its number is not free for the next album under its name', async () => {
    const root = await makeCard(), trash = memDir();
    await root.dir('09', { create: true });
    const a = await app(root, trash);
    await a.st.updateCatalog((c) => { c.folders['09'] = { title: 'Leer', tracks: [], addedAt: 5, updatedAt: 5 }; });
    const { kept } = await a.run.deleteFolders([9], { keep: true });
    expect(await root.exists('09')).toBe(false);
    expect(await a.run.putBackOnCard(kept[0])).toMatchObject({ folder: 9, same: true });
    expect(await root.exists('09')).toBe(true);
  });

  it('without the trash it is gone for good, as before', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    expect(await a.run.deleteFolders([5], { keep: false })).toEqual({ gone: [5], kept: [] });
    expect(a.run.deletedHere.value).toEqual([]);
    expect((await look(root)).names['05']).toBeUndefined();
  });

  it('no folder for the trash on this computer, no AbortSignal.any: gone for good, and that is no failure', async () => {
    const root = memDir(TREE());
    await saveCatalog(root, newCatalog('A'));
    const { st, run } = await app(root, memDir({}));
    run.startTrash({ dir: async () => { throw new Error('Der Ordner lässt sich nicht anlegen.'); } }, () => undefined);
    expect(await run.trashRoom(1)).toBe('none');
    const r = await run.deleteFolders([5], { keep: false });
    expect([r.gone, r.error, r.kept]).toEqual([[5], undefined, []]);
    expect(await root.exists('05')).toBe(false);
    const trash = memDir({});
    run.startTrash({ dir: async () => trash }, () => undefined);
    const any = AbortSignal.any;
    (AbortSignal as { any?: unknown }).any = undefined;
    try {
      expect((await run.deleteFolders([7], { keep: true, key: st.openCardKey(), signal: new AbortController().signal })).kept).toHaveLength(1);
    } finally {
      AbortSignal.any = any;
    }
  });
});

describe('deleted tracks', () => {
  it('come back to their old place, with titles and lengths', async () => {
    const root = await makeCard(), trash = memDir();
    const before = await look(root);
    const a = await app(root, trash);
    const { kept } = await a.deleteTracks(2, ['001.mp3', '003.mp3']);
    expect(await album(root, '02')).toEqual(named(22, 24));
    expect(kept).toMatchObject([{ kind: 'tracks', title: 'Album 02', titles: ['Zwei A', 'Zwei C'], trackCount: 2 }]);
    expect(a.run.deletedHere.value).toHaveLength(1);
    expect(await a.run.putBackOnCard(kept[0])).toEqual({ folder: 2, same: true });
    expect(await album(root, '02')).toEqual(named(21, 22, 23, 24));
    expect(await look(root)).toEqual(before);
    const scan = await scanSd(root);
    expect(scan.folders.some((f) => isOutOfOrder(f.tracks))).toBe(false);
    expect(scan.tempDirs).toEqual([]);
    expect(scan.rootJunk).toEqual([]);
    expect(a.run.deletedHere.value).toEqual([]);
  });

  it('two deletions one after the other come back; the last one first, everything is in its old place', async () => {
    for (const turn of [false, true]) {
      const root = await makeCard(), trash = memDir();
      const a = await app(root, trash);
      const first = (await a.deleteTracks(2, ['002.mp3'])).kept[0];
      const second = (await a.deleteTracks(2, ['002.mp3'])).kept[0];
      expect(second.titles).toEqual(['Zwei C']);
      for (const e of turn ? [first, second] : [second, first]) expect(await a.run.putBackOnCard(e)).toEqual({ folder: 2, same: true });
      // The other way round nothing says which of the two stood first; both are between their neighbours.
      expect((await album(root, '02')).map((x) => x[0])).toEqual(turn ? [21, 23, 22, 24] : [21, 22, 23, 24]);
    }
  });

  it('the folder changed since: other order, new track, another number', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const { kept } = await a.deleteTracks(2, ['003.mp3'], ['004.mp3', '001.mp3', '002.mp3']);
    await (await root.dir('02')).write('004.mp3', bytes(29));
    await a.st.rescan();
    await a.st.updateCatalog((c) => { c.folders['02'].tracks.push({ file: '004.mp3', title: 'Dazu' }); }, { touchFolders: [2] });
    await a.st.runRepair(planRenumberFolder(a.st.card.value!.scan!, 2, 12, a.st.card.value!.catalog), { kind: 'repair' });
    expect(await a.run.putBackOnCard(kept[0])).toEqual({ folder: 12, same: true });
    expect(await album(root, '12')).toEqual([...named(24, 21, 22, 23), [29, 'Dazu']]);
  });

  it('another album has the number by now: they go into a folder of their own', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const { kept } = await a.deleteTracks(2, ['002.mp3', '004.mp3']);
    await a.run.deleteFolders([2], { keep: false });
    await (await root.dir('02', { create: true })).write('001.mp3', bytes(88));
    await a.st.rescan();
    await a.st.updateCatalog((c) => { c.folders['02'] = { title: 'Neu', tracks: [], addedAt: 4711, updatedAt: 1 }; }, { touchFolders: [2] });
    expect(await a.run.putBackOnCard(kept[0])).toEqual({ folder: 1, same: false });
    expect(await album(root, '01')).toEqual(named(22, 24));
    expect((await look(root)).names['01']).toMatchObject({ title: 'Album 02', cover: '2,2,2' });
    expect((await album(root, '02')).map((x) => x[0])).toEqual([88]);
  });

  it('the folder went too: tracks and folder come back in either order', async () => {
    for (const turn of [false, true]) {
      const root = await makeCard(), trash = memDir();
      const a = await app(root, trash);
      const t = (await a.deleteTracks(2, ['002.mp3'])).kept[0];
      const f = (await a.run.deleteFolders([2], { keep: true })).kept[0];
      const got = [];
      for (const e of turn ? [t, f] : [f, t]) got.push((await a.run.putBackOnCard(e)).folder);
      if (!turn) expect(await album(root, '02')).toEqual(named(21, 22, 23, 24));
      // The tracks took their old number first: the folder does not mix with them.
      else expect([await album(root, '02'), await album(root, '01'), got]).toEqual([named(22), named(21, 23, 24), [2, 1]]);
    }
  });

  it('all tracks of a folder', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const { kept } = await a.deleteTracks(2, ['001.mp3', '002.mp3', '003.mp3', '004.mp3']);
    expect(await a.run.putBackOnCard(kept[0])).toEqual({ folder: 2, same: true });
    expect(await album(root, '02')).toEqual(named(21, 22, 23, 24));
  });

  it('titles only the app showed (from the file) are kept', async () => {
    const root = memDir({ '03': { '001 Eins.mp3': bytes(31), '002 Zwei.mp3': bytes(32) } }), trash = memDir();
    const a = await app(root, trash);
    const k = await a.run.keepTracks(3, ['001 Eins.mp3'], { rows: [{ file: '001 Eins.mp3', title: 'Aus der Datei' }] });
    await a.reorder(3, ['002 Zwei.mp3']);
    const [e] = await k.removed();
    expect(e.titles).toEqual(['Aus der Datei']);
    await a.run.putBackOnCard(e);
    expect((await album(root, '03'))[0]).toEqual([31, 'Aus der Datei']);
  });
});

describe('the copy comes first', () => {
  it('"Anhalten" while copying: nothing deleted, nothing left on the computer', async () => {
    const root = await makeCard(), trash = memDir();
    const before = await look(root);
    const a = await app(root, trash);
    for (const at of [0, 60, 200, 400]) {
      const stop = new AbortController();
      const run = a.run.deleteFolders([2, 5], { keep: true, signal: stop.signal, onProgress: (n) => { if (n >= at) stop.abort(); } });
      await expect(run).rejects.toMatchObject({ name: 'AbortError' });
      expect(await look(root)).toEqual(before);
      expect(await inTrash(trash)).toEqual([]);
      expect(a.st.card.value!.catalog!.folders['05']).toBeTruthy();
    }
  });

  it('a copy that does not match, or a track that cannot be read: nothing is deleted, and deleting for good can be offered', async () => {
    const root = await makeCard();
    const before = await look(root);
    const bad: Dir = (() => {
      const wrap = (d: Dir): Dir => new Proxy(d, { get: (t, p) => (p === 'write' ? (n: string, b: Uint8Array) => t.write(n, /mp3/.test(n) ? b.slice().fill(1) : b) : p === 'dir' ? async (n: string, o?: object) => wrap(await t.dir(n, o)) : typeof Reflect.get(t, p) === 'function' ? (Reflect.get(t, p) as (...x: unknown[]) => unknown).bind(t) : Reflect.get(t, p)) });
      return wrap(memDir());
    })();
    let a = await app(root, bad);
    const e = await a.run.deleteFolders([2], { keep: true }).catch((x: unknown) => x);
    expect(a.run.onlyTrashFailed(e)).toBe(true);
    expect(await look(root)).toEqual(before);
    a = await app(root, new FaultDir(memDir(), fault('cut', 0)));
    await expect(a.run.keepTracks(2, ['001.mp3'])).rejects.toThrow('nicht bereit');
    expect(await look(root)).toEqual(before);
  });

  it('another card is open before the copy is done: nothing is deleted on it, and deleting for good is not offered', async () => {
    const root = await makeCard(), other = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const before = await look(other);
    let turned = false;
    const e = await a.run.deleteFolders([2], { keep: true, onProgress: () => { if (!turned) { turned = true; a.st.card.value = { ...a.st.card.value!, volume: { ...a.st.card.value!.volume, id: 'sd2', root: other }, catalog: { ...a.st.card.value!.catalog!, id: 'box-2' } }; } } }).catch((x: unknown) => x);
    expect(String(e)).toContain('andere SD-Karte');
    expect(a.run.onlyTrashFailed(e)).toBe(false);
    expect(await look(other)).toEqual(before);
    expect((await look(root)).tree['02']).toBeTruthy();
  });

  it('an entry goes only onto its own card', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const { kept } = await a.run.deleteFolders([2], { keep: true });
    const c = (await loadCatalog(root))!;
    const other = memDir({});
    await saveCatalog(other, { ...c, id: 'box-2' });
    await a.open(other);
    expect(a.run.deletedHere.value).toEqual([]);
    await expect(a.run.putBackOnCard(kept[0])).rejects.toMatchObject({ name: 'OtherCardError' });
    expect((await other.list()).map((e) => e.name)).toEqual(['tonuino-studio.json']);
  });

  it('the working copy has the same trash; what is still on the card is not offered there', async () => {
    const root = await makeCard(), copy = await makeCard(), trash = memDir();
    const a = await app(copy, trash);
    await a.run.deleteFolders([5], { keep: true });
    expect(a.run.deletedHere.value).toHaveLength(1);
    await a.open(root);
    expect(a.run.deletedHere.value).toEqual([]);
    await a.open(copy);
    expect(a.run.deletedHere.value).toHaveLength(1);
  });
});

describe('putting back', () => {
  it('a damaged copy on the computer: nothing comes onto the card, the entry stays', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const { kept } = await a.run.deleteFolders([5], { keep: true });
    const before = await look(root);
    const d = await (await (await trash.dir('box-1')).dir(kept[0].id)).dir('dateien');
    await d.write('002.mp3', bytes(52).fill(1));
    await expect(a.run.putBackOnCard(kept[0])).rejects.toThrow('beschädigt');
    expect(await look(root)).toEqual(before);
    expect(a.run.deletedHere.value).toHaveLength(1);
  });

  it('"Anhalten", no room, all numbers taken: the card stays as it is', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const { kept } = await a.run.deleteFolders([5], { keep: true });
    const t = (await a.deleteTracks(2, ['002.mp3'])).kept[0];
    const before = await look(root);
    for (const e of [kept[0], t]) {
      const stop = new AbortController();
      await expect(a.run.putBackOnCard(e, { signal: stop.signal, onProgress: () => stop.abort() })).rejects.toMatchObject({ name: 'AbortError' });
      expect(await look(root)).toEqual(before);
    }
    const full = await app(root, trash, { info: { freeBytes: 90_000, clusterSize: 32_768 } });
    await expect(full.run.putBackOnCard(kept[0])).rejects.toThrow('nicht genug Platz');
    expect(await look(root)).toEqual(before);
    const b = await app(root, trash);
    await b.st.updateCatalog((c) => { for (let n = 1; n <= 99; n++) c.folders[String(n).padStart(2, '0')] ??= { title: 'x', tracks: [], addedAt: 3, updatedAt: 1 }; });
    await expect(b.run.putBackOnCard(kept[0])).rejects.toThrow('Alle 99 Ordner sind belegt.');
  });

  it('a helper folder of an interrupted change comes first', async () => {
    const root = await makeCard(), trash = memDir();
    const a = await app(root, trash);
    const t = (await a.deleteTracks(2, ['002.mp3'])).kept[0];
    await (await root.dir('_tonuino-studio-temp-02', { create: true })).write('001.mp3', bytes(5));
    await expect(a.run.putBackOnCard(t)).rejects.toThrow('unterbrochen');
  });
});

describe('limits', () => {
  const what = (catalog: Catalog, scan: Awaited<ReturnType<typeof scanSd>>, folder: number) => ({ catalogId: 'box-1', catalog, covers: new Map(), scan, folder });
  it('30 days, then the oldest beyond the limit, and copies that never finished', async () => {
    const root = await makeCard(), trash = memDir();
    const c = (await loadCatalog(root))!, scan = await scanSd(root), now = 1_800_000_000_000;
    const at = (days: number, n: number) => keepInTrash(trash, root, what(c, scan, n), { now: now - days * DAY });
    await at(31, 2);
    const b = await at(29, 5), d = await at(3, 2), e = await at(1, 7);
    expect((await listTrash(trash, 'box-1', now)).map((x) => x.id)).toEqual([e.id, d.id, b.id]);
    const home = await trash.dir('box-1');
    await (await home.dir(`${now - 7_200_000}-05-abc`, { create: true })).write('x', bytes(1));
    await (await home.dir(`${now - 60_000}-05-abc`, { create: true })).write('x', bytes(1));
    await tidyTrash(trash, { now });
    expect((await home.list()).map((x) => x.name)).toEqual([b.id, d.id, e.id, `${now - 60_000}-05-abc`]);
    const size = (x: TrashEntry) => x.files.reduce((n, f) => n + f.size, 0);
    await tidyTrash(trash, { now, maxBytes: size(d) + size(e) });
    expect((await listTrash(trash, 'box-1', now)).map((x) => x.id)).toEqual([e.id, d.id]);
  });

  it('too big, or no room on the computer: said before', async () => {
    expect(trashRoom(TRASH_MAX_BYTES)).toBe('ok');
    expect(trashRoom(TRASH_MAX_BYTES + 1)).toBe('size');
    expect(trashRoom(1000, TRASH_RESERVE + 999)).toBe('space');
    expect(trashRoom(1000, TRASH_RESERVE + 1000)).toBe('ok');
    const root = await makeCard();
    const a = await app(root, memDir(), { free: 5 });
    expect(await a.run.trashRoom(10)).toBe('space');
  });

  it('a card id that is a path stays inside the trash', async () => {
    const root = await makeCard(), pc = memDir({ privat: { 'a.txt': 'x' }, pk: {} });
    const c = { ...(await loadCatalog(root))!, id: '../privat' };
    const e = await keepInTrash(await pc.dir('pk'), root, { ...what(c, await scanSd(root), 2), catalogId: c.id });
    expect((await (await pc.dir('pk')).list()).map((x) => x.name)).toEqual(['___privat']);
    expect(await listTrash(await pc.dir('pk'), c.id)).toMatchObject([{ id: e.id }]);
  });
});

/** Runs `work`; a frozen one never ends, so the app is given time and then counts as killed. */
async function until(f: Fault, work: Promise<unknown>) {
  let ended = false;
  const done = work.then(() => { ended = true; }, () => { ended = true; });
  for (let i = 0; i < 400 && !ended; i++) await new Promise((r) => setTimeout(r, 0));
  if (f.mode !== 'freeze') await done;
}

describe('cut off after every change', { timeout: 240_000 }, () => {
  const ALL = [21, 22, 23, 24, 51, 52, 53, 71];
  const jobs: Record<string, (a: Awaited<ReturnType<typeof app>>) => Promise<unknown>> = {
    'deleting folders': (a) => a.run.deleteFolders([2, 5], { keep: true }),
    'deleting tracks': (a) => a.deleteTracks(2, ['001.mp3', '003.mp3']),
    'putting a folder back': (a) => a.run.putBackOnCard(a.run.deletedHere.value.find((e) => e.kind === 'folder')!),
    'putting tracks back': (a) => a.run.putBackOnCard(a.run.deletedHere.value.find((e) => e.kind === 'tracks')!),
  };
  for (const [what, job] of Object.entries(jobs)) {
    for (const mode of ['freeze', 'cut', 'once'] as const) {
      it(`${what} (${mode}): every track is on the card or can come back, and does`, async () => {
        let steps = 1;
        for (let n = 0; n < steps; n++) {
          const root = await makeCard(), trash = memDir();
          if (what.startsWith('putting')) {
            const p = await app(root, trash);
            await p.run.deleteFolders([5], { keep: true });
            await p.deleteTracks(2, ['001.mp3', '003.mp3']);
          }
          const f = fault('none', n);
          const a = await app(new FaultDir(root, f), new FaultDir(trash, f, 'pc/'));
          // Only the job counts, not the tidying at the start.
          f.count = 0;
          f.mode = mode;
          if (n === 0) {
            f.mode = 'none';
            await job(a);
            steps = f.count;
            expect(steps).toBeGreaterThan(8);
            continue;
          }
          f.n = n - 1;
          await until(f, job(a));
          const have = new Set([...(await music(root)), ...(await inTrash(trash))]);
          expect(ALL.filter((x) => !have.has(x)), `${mode} ${n}: ${f.log.at(-1)}`).toEqual([]);

          // The next start: what waits in a helper folder is put back as "Dateien zurücklegen" does, then the entries.
          const b = await app(root, trash);
          const { planFix } = await import('../../src/core/tonuino/repair');
          if (b.st.card.value!.scan!.tempDirs.length) await b.st.runRepair(planFix(b.st.card.value!.scan!, { kind: 'recover-temp' }, { pureNumbers: true, catalog: b.st.card.value!.catalog }), { kind: 'repair' });
          for (const e of [...b.run.deletedHere.value]) await b.run.putBackOnCard(e);
          expect(b.run.deletedHere.value).toEqual([]);
          const back = new Set(await music(root));
          expect(ALL.filter((x) => !back.has(x)), `${mode} ${n} zurück: ${f.log.at(-1)}`).toEqual([]);
          expect(await album(root, '07')).toEqual(named(71));
          expect((await loadCatalog(root))!.folders['05'].title).toBe('Album 05');
        }
      });
    }
  }
});
