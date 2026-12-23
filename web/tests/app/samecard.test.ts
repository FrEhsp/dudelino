/**
 * Another card, or another tab, that the app did not notice (Prüfung 22.12.2026, X2, X3): the list of the box on the
 * card says before every job which card it is and what is on it. tests/app/cardswitch.test.ts has the changes the app
 * is told about.
 */
import { describe, expect, it, vi } from 'vitest';
import { loadCatalog, newCatalog, saveCatalog } from '../../src/core/tonuino/catalog';
import { planReorder } from '../../src/core/tonuino/repair';
import { memDir, memTreeNames, type MemDir, type MemTree } from '../../src/platform/memory';
import type { Dir, Platform, Volume } from '../../src/platform/types';

const store = new Map<string, unknown>();
vi.mock('../../src/platform/web/idb', () => ({ kv: { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v), delete: async (k: string) => void store.delete(k), keys: async () => [...store.keys()] } }));

async function makeCard(id: string): Promise<MemDir> {
  const tree: MemTree = { '01': { '001.mp3': 11, '002.mp3': 12, '003.mp3': 13 }, '02': { '001.mp3': 21 } };
  const root = memDir(tree);
  const c = newCatalog(id);
  c.id = id;
  for (const [name, files] of Object.entries(tree)) c.folders[name] = { title: `${id} ${name}`, addedAt: 1, updatedAt: 1, tracks: Object.keys(files as MemTree).map((file) => ({ file, title: `${id} ${name}/${file}` })) };
  await saveCatalog(root, c);
  return root;
}

/** The app with card A open; what is `inside` the reader changes without a word to the app. */
async function app(a?: MemDir) {
  vi.resetModules();
  const st = await import('../../src/app/state');
  st.settings.value = { ...st.settings.value, findCovers: false, pureNumbers: true };
  const slot = { inside: a ?? await makeCard('A') };
  const reads: string[] = [];
  const root = new Proxy({} as Dir, {
    get: (_, prop) => {
      const v = Reflect.get(slot.inside, prop, slot.inside);
      if (typeof v !== 'function') return v;
      return (...a: unknown[]) => {
        if (prop === 'read') reads.push(String(a[0]));
        return (Reflect.get(slot.inside, prop, slot.inside) as (...x: unknown[]) => unknown).apply(slot.inside, a);
      };
    },
  });
  st.platform.value = { kind: 'web', os: 'linux', audio: {}, volumes: { info: async () => ({}) } } as unknown as Platform;
  const volume: Volume = { id: 'sd', label: 'SD', root, info: {}, canEject: false };
  await st.openVolume(volume);
  return { st, slot, reads, key: st.openCardKey()! };
}
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 0)); };

describe('another card is in the reader, and nobody told the app', () => {
  it('writes no names onto it, and opens it', async () => {
    const t = await app();
    const a = t.slot.inside, b = await makeCard('B');
    const before = [memTreeNames(b), await loadCatalog(b)];
    t.slot.inside = b;
    await expect(t.st.updateCatalog((c) => void (c.folders['01'].title = 'FALSCH'), { key: t.key })).rejects.toMatchObject({ name: 'OtherCardError' });
    await settle();
    expect([memTreeNames(b), await loadCatalog(b)]).toEqual(before);
    expect((await loadCatalog(a))!.folders['01'].title).toBe('A 01');
    expect(t.st.card.value?.catalog?.id).toBe('B');
  });

  it('moves and deletes nothing on it', async () => {
    const t = await app();
    const plan = planReorder(t.st.card.value!.scan!.folders[0], ['003.mp3', '001.mp3', '002.mp3'], { pureNumbers: true });
    const b = await makeCard('B');
    const before = memTreeNames(b);
    t.slot.inside = b;
    const run = await t.st.runRepair(plan, { kind: 'order', key: t.key });
    expect([run.result.completed, run.done, !!run.result.error]).toEqual([0, [], true]);
    await expect(t.st.workOnCard(t.key, (root) => root.remove('01', { recursive: true }))).rejects.toThrow();
    expect(memTreeNames(b)).toEqual(before);
  });
});

describe('another tab changed the same card', () => {
  /** What the other tab does: names the folders in the list that is on the card now. */
  const otherTab = async (root: Dir, names: Record<string, string | null>) => {
    const c = (await loadCatalog(root))!;
    for (const [nr, name] of Object.entries(names)) {
      if (name === null) delete c.folders[nr];
      else c.folders[nr].title = name;
    }
    await saveCatalog(root, c);
  };

  it('keeps the names of both', async () => {
    const t = await app();
    await otherTab(t.slot.inside, { '02': 'TAB ZWEI' });
    await t.st.updateCatalog((c) => void (c.folders['01'].title = 'TAB EINS'), { key: t.key });
    const c = (await loadCatalog(t.slot.inside))!;
    expect([c.folders['01'].title, c.folders['02'].title]).toEqual(['TAB EINS', 'TAB ZWEI']);
    expect(t.st.card.value?.catalog?.folders['02'].title).toBe('TAB ZWEI');
  });

  it('renames nothing by a plan made for other files, and shows what is there', async () => {
    const t = await app();
    const plan = planReorder(t.st.card.value!.scan!.folders[0], ['003.mp3', '001.mp3', '002.mp3'], { pureNumbers: true });
    await (await t.slot.inside.dir('01')).remove('002.mp3');
    await otherTab(t.slot.inside, { '01': 'Gekürzt' });
    const run = await t.st.runRepair(plan, { kind: 'order', key: t.key });
    expect(run.result.error?.message).toBe('Die Ordner auf der SD-Karte haben sich inzwischen geändert und sind neu eingelesen. Abgebrochen.');
    expect((await (await t.slot.inside.dir('01')).list()).map((e) => e.name).sort()).toEqual(['001.mp3', '003.mp3']);
    expect(t.st.card.value?.scan?.folders[0].tracks).toHaveLength(2);
  });

  it('asks the card once per job, not once per file', async () => {
    const t = await app();
    t.reads.length = 0;
    await t.st.workOnCard(t.key, async (root) => {
      const d = await root.dir('01');
      for (let i = 0; i < 50; i++) await d.write(`${100 + i}.mp3`, new Uint8Array(4));
    });
    expect(t.reads.filter((n) => n === 'tonuino-studio.json')).toHaveLength(1);
  });
});

describe('a card without a list', () => {
  /** Files of these sizes, no tonuino-studio.json. */
  const bare = (folders: Record<string, number[]>) => memDir(Object.fromEntries(Object.entries(folders).map(([nr, sizes]) => [nr, Object.fromEntries(sizes.map((n, i) => [`00${i + 1}.mp3`, n]))])));
  const A = { '01': [11, 12, 13], '02': [21, 22] };
  const CHANGED = 'Die Ordner auf der SD-Karte haben sich inzwischen geändert und sind neu eingelesen. Abgebrochen.';
  const remove = (nr: string) => (root: Dir) => root.remove(nr, { recursive: true });

  it('is told from another one with the same folder numbers: nothing is deleted there, and it is opened', async () => {
    const t = await app(bare(A));
    const b = bare({ '01': [71, 72, 73], '02': [81, 82] });
    t.slot.inside = b;
    await expect(t.st.workOnCard(t.key, remove('02'))).rejects.toMatchObject({ name: 'OtherCardError' });
    await settle();
    expect([await b.exists('01'), await b.exists('02')]).toEqual([true, true]);
    expect(t.st.openCardKey()).not.toEqual(t.key);
    expect(t.st.card.value?.scan?.folders[0].tracks[0].size).toBe(71);
  });

  it('deletes nothing on another one that has one folder in common, and shows what is there', async () => {
    const t = await app(bare(A));
    const b = bare({ ...A, '02': [81, 82] });
    t.slot.inside = b;
    await expect(t.st.workOnCard(t.key, remove('02'))).rejects.toThrow(CHANGED);
    expect(await b.exists('02')).toBe(true);
    expect(t.st.card.value?.scan?.folders[1].tracks[0].size).toBe(81);
    // What is shown now may be deleted.
    await t.st.workOnCard(t.key, remove('02'));
    expect(await b.exists('02')).toBe(false);
  });

  it('is also asked between the copy for the trash and the deleting', async () => {
    const t = await app(bare(A));
    await t.st.workOnCard(t.key, async (root) => void (await (await root.dir('02')).read('001.mp3')));
    const b = bare({ '01': [71], '02': [81] });
    t.slot.inside = b;
    await expect(t.st.workOnCard(t.key, remove('02'))).rejects.toMatchObject({ name: 'OtherCardError' });
    expect(await b.exists('02')).toBe(true);
  });

  it('stays the same card after what the app itself did on it, job after job, without a new reading', async () => {
    const t = await app(bare({ '01': [11, 12] }));
    const job = (work: (d: Dir, root: Dir) => Promise<unknown>) => t.st.workOnCard(t.key, async (root) => work(await root.dir('01', { create: true }), root));
    await job((d) => d.write('001.mp3', new Uint8Array(99)));
    await job((d) => d.remove('002.mp3'));
    await job((d) => d.rename('001.mp3', '003.mp3'));
    await job((_, root) => root.rename('01', '05'));
    await job((_, root) => remove('05')(root));
    await t.st.updateCatalog((c) => void (c.name = 'Meine'), { key: t.key });
    expect(t.st.openCardKey()).toEqual(t.key);
    expect((await loadCatalog(t.slot.inside))!.id).toBe(t.key.catalogId);
  });

  it('stays the same card after a repair and a new reading', async () => {
    const t = await app(bare(A));
    const run = await t.st.runRepair(planReorder(t.st.card.value!.scan!.folders[0], ['003.mp3', '001.mp3', '002.mp3'], { pureNumbers: true }), { kind: 'order', key: t.key });
    expect(run.result.error).toBeUndefined();
    await t.st.workOnCard(t.key, remove('02'));
    expect(t.st.openCardKey()).toEqual(t.key);
  });

  it('takes titles of another program in, and adds to them', async () => {
    const t = await app(bare(A));
    await (await t.slot.inside.dir('03', { create: true })).write('001.mp3', new Uint8Array(31));
    await t.st.upToDate(t.key);
    expect(t.st.card.value?.scan?.folders.map((f) => f.name)).toEqual(['01', '02', '03']);
  });

  it('gets no new titles meant for another one', async () => {
    const t = await app(bare(A));
    t.slot.inside = bare({ '01': [71], '02': [81] });
    await expect(t.st.upToDate(t.key)).rejects.toMatchObject({ name: 'OtherCardError' });
  });

  it('gets neither names nor covers meant for another one, and does not pass for it afterwards', async () => {
    const name = (c: { folders: Record<string, unknown> }) => void (c.folders['01'] = { title: 'A 01', tracks: [], addedAt: 1, updatedAt: 1 });
    type App = Awaited<ReturnType<typeof app>>;
    for (const write of [
      (t: App) => t.st.updateCatalog(name, { key: t.key }),
      (t: App) => t.st.changeCovers((c) => void c.set('01.jpg', new Uint8Array(5)), t.key),
      (t: App) => t.st.setCover(1, new Uint8Array(5), 'image/jpeg', 'Datei', undefined, t.key),
    ]) {
      const t = await app(bare(A));
      const b = bare({ '01': [71], '02': [81] });
      const before = memTreeNames(b);
      t.slot.inside = b;
      await expect(write(t)).rejects.toMatchObject({ name: 'OtherCardError' });
      await settle();
      await expect(t.st.workOnCard(t.key, remove('02'))).rejects.toMatchObject({ name: 'OtherCardError' });
      expect(memTreeNames(b)).toEqual(before);
    }
  });

  it('that was pulled is no other one', async () => {
    const t = await app(bare(A));
    t.slot.inside = new Proxy(t.slot.inside, { get: (d, p) => (typeof Reflect.get(d, p, d) === 'function' && p !== 'exists' ? async () => { throw new Error('weg'); } : Reflect.get(d, p, d)) });
    await expect(t.st.workOnCard(t.key, remove('02'))).rejects.toThrow('Die SD-Karte wurde herausgezogen.');
  });
});
