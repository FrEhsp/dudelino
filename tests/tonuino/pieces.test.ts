import { afterEach, describe, expect, it, vi } from 'vitest';
import { boot, card, closeCard, openVolume, updateCatalog } from '../../src/app/state';
import { nameFromTags } from '../../src/features/box/discover';
import { tidyAfterRestore } from '../../src/features/box/rebuildFlow';
import { forgetFolder, loadCatalog, newCatalog, parseCatalog, saveCatalog, serializeCatalog, touchFolder, type Catalog, type CatalogFolder } from '../../src/core/tonuino/catalog';
import { cloneCatalog, planClone } from '../../src/core/tonuino/clone';
import { checkHealth } from '../../src/core/tonuino/health';
import { manyPieces } from '../../src/core/tonuino/pieces';
import { copyEntries } from '../../src/core/tonuino/rebuild';
import { isAutoFixable, planFix } from '../../src/core/tonuino/repair';
import { CATALOG_FILE, scanSd } from '../../src/core/tonuino/sd';
import { todoGroups } from '../../src/core/tonuino/todo';
import { wholeCard, withUnits } from '../../src/core/tonuino/workcopy';
import { memDir, type MemTree } from '../../src/platform/memory';
import type { Dir, Platform, Volume, VolumeInfo } from '../../src/platform/types';
import { kv } from '../../src/platform/web/idb';
import { FaultDir, fault } from '../helpers/faultfs';

const MB = 1_000_000;
const file = (n: number) => `${String(n).padStart(3, '0')}.mp3`;
let salt = 0;
/** An entry with `n` titles of about `size` bytes, no two files of the same size. */
const folder = (n: number, size = 5 * MB): CatalogFolder => ({ title: 'X', addedAt: 1, updatedAt: 1, tracks: Array.from({ length: n }, (_, i) => ({ file: file(i + 1), title: `T${i + 1}`, size: size + ++salt })) });
/** A card of ten folders with ten titles each, saved once. */
async function full(): Promise<{ root: Dir; c: Catalog }> {
  const root = memDir({});
  const c = newCatalog('Box');
  for (let n = 1; n <= 10; n++) c.folders[String(n).padStart(2, '0')] = folder(10);
  await saveCatalog(root, c);
  return { root, c: (await loadCatalog(root))! };
}
const onCard = (c: Catalog) => Object.values(c.folders).reduce((n, f) => n + f.tracks.reduce((m, t) => m + (t.size ?? 0), 0), 0);
const offers = (c: Catalog) => manyPieces(c.pieces, onCard(c));

describe('counting what went and what came after it', () => {
  it('filling a card, adding more and deleting alone count nothing to offer', async () => {
    const { root, c } = await full();
    expect(c.pieces).toBeUndefined();
    c.folders['11'] = folder(60);
    await saveCatalog(root, c);
    expect(c.pieces).toBeUndefined();
    for (const n of ['01', '02', '03', '04', '05', '06']) delete c.folders[n];
    await saveCatalog(root, c);
    expect(c.pieces).toMatchObject({ gone: 60, filled: 0 });
    expect(offers(c)).toBe(false);
  });

  it('offers once enough was added into the room of what went, over several changes', async () => {
    const { root, c } = await full();
    for (const n of ['01', '02', '03', '04']) {
      delete c.folders[n];
      await saveCatalog(root, c);
      c.folders[n] = folder(10);
      await saveCatalog(root, c);
      expect(offers(c)).toBe(Number(n) >= 3);
    }
    expect((await loadCatalog(root))!.pieces).toEqual(c.pieces);
    expect(c.pieces).toMatchObject({ gone: 40, filled: 40 });
  });

  it('needs titles and bytes: many short songs, or a few long audiobooks, are not enough', async () => {
    const { root, c } = await full();
    c.folders['11'] = folder(50, MB / 2);
    await saveCatalog(root, c);
    c.folders['11'] = folder(50, MB / 2);
    await saveCatalog(root, c);
    expect(c.pieces!.filled).toBe(50);
    expect(offers(c)).toBe(false);
    const few = await full();
    few.c.folders['01'] = folder(5, 200 * MB);
    await saveCatalog(few.root, few.c);
    few.c.folders['01'] = folder(5, 200 * MB);
    await saveCatalog(few.root, few.c);
    expect(few.c.pieces!.filledBytes).toBeGreaterThan(onCard(few.c) / 2);
    expect(offers(few.c)).toBe(false);
  });

  it('never counts more than went', async () => {
    const { root, c } = await full();
    c.folders['01'].tracks.pop();
    await saveCatalog(root, c);
    c.folders['12'] = folder(200);
    await saveCatalog(root, c);
    expect(c.pieces).toMatchObject({ gone: 1, filled: 1 });
    expect(c.pieces!.filledBytes).toBe(c.pieces!.goneBytes);
  });

  it('renaming, sorting and other folder numbers leave the files where they are', async () => {
    const { root, c } = await full();
    c.folders['77'] = c.folders['01'];
    delete c.folders['01'];
    c.folders['02'].tracks.reverse().forEach((t, i) => { t.file = file(i + 1); t.title = 'neu'; });
    c.folders['03'].tracks.push({ ...c.folders['04'].tracks.pop()!, file: '011.mp3' });
    await saveCatalog(root, c);
    expect(c.pieces).toBeUndefined();
  });

  it('files made smaller or written anew count, a card cleared whole begins afresh', async () => {
    const { root, c } = await full();
    for (const f of Object.values(c.folders).slice(0, 4)) {
      for (const t of f.tracks) t.size = Math.round(t.size! * 0.6);
      await saveCatalog(root, c);
    }
    expect(c.pieces).toMatchObject({ gone: 40, filled: 40 });
    c.folders = { '50': folder(80) };
    await saveCatalog(root, c);
    expect(c.pieces).toBeUndefined();
    expect('pieces' in JSON.parse(serializeCatalog(c))).toBe(false);
  });

  it('a folder deleted and brought back from the trash was written anew', async () => {
    const { root, c } = await full();
    const was = structuredClone(c.folders['05']);
    forgetFolder(c, 5);
    await saveCatalog(root, c);
    c.folders['05'] = was;
    await saveCatalog(root, c);
    expect(c.pieces).toMatchObject({ gone: 10, filled: 10 });
  });

  it('a list without sizes, and files the app only gets to know now, count nothing', async () => {
    const root = memDir({ '01': { '001.mp3': new Uint8Array(11), '002.mp3': new Uint8Array(12) } });
    const c = newCatalog('Box');
    c.pieces = { gone: 50, goneBytes: 500, filled: 0, filledBytes: 0 };
    c.folders['01'] = { title: 'Alt', addedAt: 1, updatedAt: 1, tracks: [{ file: '001.mp3' }] };
    await saveCatalog(root, c);
    c.folders['01'].tracks.push({ file: '002.mp3' });
    touchFolder(c, (await scanSd(root)).folders[0]);
    await saveCatalog(root, c);
    expect(c.folders['01'].tracks.map((t) => t.size)).toEqual([11, 12]);
    expect(c.pieces).toEqual({ gone: 50, goneBytes: 500, filled: 0, filledBytes: 0 });
  });

  it('a save that fails counts once, with the next one', async () => {
    const plain = await full();
    const f = fault('once', 0), root = new FaultDir(plain.root, f);
    const c = plain.c;
    delete c.folders['01'];
    await expect(saveCatalog(root, c)).rejects.toThrow();
    expect(c.pieces).toBeUndefined();
    await saveCatalog(root, c);
    await saveCatalog(root, c);
    expect(c.pieces!.gone).toBe(10);
  });

  it('an old list starts at zero, a broken count too, a newer one stays', () => {
    const c = newCatalog('Box');
    expect(parseCatalog(serializeCatalog(c))!.pieces).toBeUndefined();
    for (const bad of [5, 'x', {}, { gone: -1, goneBytes: 1, filled: 1, filledBytes: 1 }, { gone: 1, goneBytes: null, filled: 1, filledBytes: 1 }]) {
      expect(parseCatalog(JSON.stringify({ ...c, pieces: bad }))!.pieces).toBeUndefined();
    }
  });
});

const MANY = { gone: 60, goneBytes: 900, filled: 60, filledBytes: 900 };

describe('the count belongs to the card', () => {
  it('a clone keeps the count of its own card, or has none; replaced folders count there', async () => {
    const tree = (x: number): MemTree => ({ '01': { '001.mp3': new Uint8Array(x) }, '02': { '001.mp3': new Uint8Array(x + 1) } });
    const one = memDir(tree(20)), two = memDir(tree(40));
    const list = async (root: Dir) => { const c = newCatalog('B'); for (const f of (await scanSd(root)).folders) { c.folders[f.name] = { title: f.name, addedAt: 1, updatedAt: 1, tracks: f.tracks.map((t) => ({ file: t.name })) }; touchFolder(c, f); } return c; };
    const source = { ...(await list(one)), pieces: MANY }, target = await list(two);
    await saveCatalog(two, target);
    const plan = planClone({ source: await scanSd(one), sourceCatalog: source, folders: [1], sounds: false, target: await scanSd(two), targetCatalog: target, decisions: new Map([[1, 'replace']]) });
    expect(cloneCatalog(null, source, plan).pieces).toBeUndefined();
    expect(cloneCatalog(target, source, plan).pieces).toBeUndefined();
    const own = { gone: 1, goneBytes: 2, filled: 1, filledBytes: 2 };
    expect(cloneCatalog({ ...target, pieces: own }, source, plan).pieces).toEqual(own);
  });

  it('the working copy neither brings its count nor takes the one of the card', () => {
    const copy = { ...newCatalog('B'), pieces: MANY };
    copy.folders['01'] = folder(1);
    const from = { catalog: copy, covers: new Map(), sigs: {} };
    expect(withUnits({ catalog: null, covers: new Map() }, from, ['01']).catalog.pieces).toBeUndefined();
    const own = { ...newCatalog('B'), pieces: { ...MANY, gone: 99 } };
    expect(withUnits({ catalog: own, covers: new Map() }, from, ['01']).catalog.pieces!.gone).toBe(99);
  });

  it('a card written back from its backup starts afresh', async () => {
    const root = memDir({ '01': { '001.mp3': new Uint8Array(30) }, [CATALOG_FILE]: serializeCatalog({ ...newCatalog('B'), pieces: MANY }) });
    const fresh = memDir({}, 'NEU');
    await copyEntries(root, fresh, await wholeCard(root, [CATALOG_FILE]), { verify: true });
    expect((await loadCatalog(fresh))!.pieces).toEqual(MANY);
    const volume = { id: 'NEU', label: 'NEU', root: fresh, info: {}, canEject: true } as Volume;
    const report = await tidyAfterRestore(volume, (c) => ({ profile: 'tng', pieces: c?.pieces }), true);
    expect(report.issues.some((i) => i.id === 'pieces')).toBe(false);
    expect((await loadCatalog(fresh))!.pieces).toBeUndefined();
  });
});

describe('the finding in „SD-Karte prüfen“', () => {
  const scan = () => scanSd(memDir({ '01': { '001.mp3': new Uint8Array(1000) } }));
  it('shows as a hint that leaves the card fine, with the way to the rebuild', async () => {
    const r = checkHealth(await scan(), { profile: 'tng', pieces: MANY });
    const i = r.issues.find((x) => x.id === 'pieces')!;
    expect(i).toMatchObject({ severity: 'info', title: 'Viele Änderungen auf der SD-Karte', fix: { kind: 'rebuild-card' }, fixLabel: 'SD-Karte neu aufbauen …' });
    expect(isAutoFixable(i)).toBe(false);
    expect(todoGroups([], r).some((g) => g.kind === 'pieces')).toBe(false);
    await expect((async () => planFix(await scan(), i.fix!, {}))()).rejects.toThrow('neu aufbauen');
  });
  it('not below a quarter of the music, and not for a folder on the computer', async () => {
    const has = async (ctx: object) => checkHealth(await scan(), { profile: 'tng', ...ctx }).issues.some((x) => x.id === 'pieces');
    expect(await has({ pieces: { ...MANY, filledBytes: 249 } })).toBe(false);
    expect(await has({ pieces: { ...MANY, filled: 29 } })).toBe(false);
    expect(await has({})).toBe(false);
    expect(await has({ pieces: MANY, volume: { removable: false, fsType: 'ext4' } satisfies Partial<VolumeInfo> })).toBe(false);
  });
});

describe('on the open card', () => {
  afterEach(() => { closeCard(); vi.restoreAllMocks(); });
  const stub = () => {
    return { kind: 'web', os: 'linux', version: 'test', support: {}, volumes: { subscribe: () => () => undefined, info: async () => ({}) }, files: {}, serial: {}, kv: {}, http: {}, openExternal: async () => undefined } as unknown as Platform;
  };
  it('a card that lost its list gets the one from this computer without the count', async () => {
    const root = memDir({ '01': { '001.mp3': new Uint8Array(1000) } });
    const c = { ...newCatalog('B'), pieces: MANY };
    c.folders['01'] = { title: 'Gekannt', addedAt: 1, updatedAt: 1, tracks: [{ file: '001.mp3' }] };
    touchFolder(c, (await scanSd(root)).folders[0]);
    vi.spyOn(kv, 'keys').mockResolvedValue([`library:${c.id}`]);
    vi.spyOn(kv, 'get').mockResolvedValue(serializeCatalog(c));
    await boot(stub());
    await openVolume({ id: 'SD', label: 'SD', root, info: {}, canEject: true });
    expect(card.value!.error).toBeUndefined();
    expect(card.value!.catalog!.folders['01'].title).toBe('Gekannt');
    expect(card.value!.catalog!.pieces).toBeUndefined();
  });

  it('naming folders that were there counts nothing; hiding the hint lasts until as much changed again', async () => {
    const tree: MemTree = {};
    for (let n = 1; n <= 6; n++) tree[`0${n}`] = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [file(i + 1), new Uint8Array(1000 + n * 50 + i)]));
    const root = memDir(tree);
    const c0 = newCatalog('B');
    c0.pieces = { gone: 40, goneBytes: 40_000, filled: 20, filledBytes: 20_000 };
    await saveCatalog(root, c0);
    await boot(stub());
    await openVolume({ id: 'SD', label: 'SD', root, info: {}, canEject: true });
    const entry = (n: number): CatalogFolder => ({ title: `Album ${n}`, addedAt: 1, updatedAt: 1, tracks: Array.from({ length: 12 }, (_, i) => ({ file: file(i + 1), title: 'x' })) });
    await updateCatalog((c) => { for (let n = 1; n <= 6; n++) nameFromTags(c, `0${n}`, entry(n)); }, { touchFolders: [1, 2, 3, 4, 5, 6] });
    expect(card.value!.catalog!.pieces).toMatchObject({ gone: 40, filled: 20 });
    const swap = async (n: number) => {
      await updateCatalog((c) => { for (const t of c.folders[`0${n}`].tracks) t.size = t.size! + 300; });
    };
    await swap(1);
    const hint = () => card.value!.report!.issues.some((i) => i.id === 'pieces');
    expect(hint()).toBe(true);
    await updateCatalog((c) => { delete c.pieces; });
    expect(hint()).toBe(false);
    expect((await loadCatalog(root))!.pieces).toBeUndefined();
    await swap(2);
    await swap(3);
    expect(hint()).toBe(false);
    await swap(4);
    expect(hint()).toBe(true);
  });
});
