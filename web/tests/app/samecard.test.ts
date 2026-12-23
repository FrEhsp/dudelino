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
async function app() {
  vi.resetModules();
  const st = await import('../../src/app/state');
  st.settings.value = { ...st.settings.value, findCovers: false, pureNumbers: true };
  const slot = { inside: await makeCard('A') };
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
