/** Jobs on the open card, crossing "Neu einlesen" and writes from elsewhere at the worst moment. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCatalog, newCatalog, saveCatalog } from '../../src/core/tonuino/catalog';
import { loadCovers } from '../../src/core/tonuino/covers';
import { planRenumberFolder, planSwapFolders, type RepairPlan } from '../../src/core/tonuino/repair';
import { memDir, type MemDir, type MemTree } from '../../src/platform/memory';
import type { Dir, Platform, Volume } from '../../src/platform/types';

vi.mock('../../src/platform/web/idb', () => {
  const m = new Map<string, unknown>();
  return { kv: { get: async (k: string) => m.get(k), set: async (k: string, v: unknown) => void m.set(k, v), delete: async (k: string) => void m.delete(k), keys: async (p = '') => [...m.keys()].filter((k) => k.startsWith(p)) } };
});
afterEach(() => vi.resetModules());

const LIST = 'tonuino-studio.json';
const COVERS = 'tonuino-studio-covers.zip';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A promise that is kept by calling `go`. */
function gate() {
  let go!: () => void;
  const open = new Promise<void>((r) => (go = r));
  return { open, go };
}

/** `id` null: a card without a list. */
async function makeCard(id: string | null): Promise<MemDir> {
  const tree: MemTree = { '01': { '001.mp3': 11, '002.mp3': 12, '003.mp3': 13 }, '02': { '001.mp3': 21 }, '03': { '001.mp3': 31 } };
  const root = memDir(tree);
  if (id === null) return root;
  const c = newCatalog(id);
  c.id = id;
  for (const [name, files] of Object.entries(tree)) c.folders[name] = { title: `${id} ${name}`, addedAt: 1, updatedAt: 1, tracks: Object.keys(files as MemTree).map((file) => ({ file, title: `${name}/${file}` })) };
  await saveCatalog(root, c);
  return root;
}

/** The card with a pause before and after everything asked of it. */
function slow(inner: Dir, delay: () => Promise<unknown>): Dir {
  return new Proxy(inner, {
    get: (t, p) => {
      const v = Reflect.get(t, p, t) as unknown;
      if (typeof v !== 'function') return v;
      return async (...a: unknown[]) => {
        await delay();
        const r = await v.apply(t, a);
        await delay();
        return p === 'dir' ? slow(r as Dir, delay) : r;
      };
    },
  });
}

type App = typeof import('../../src/app/state');
async function app(root: Dir) {
  vi.resetModules();
  const st = await import('../../src/app/state');
  st.settings.value = { ...st.settings.value, findCovers: false, pureNumbers: true };
  st.platform.value = { kind: 'web', os: 'linux', audio: {}, volumes: { info: async () => ({}) } } as unknown as Platform;
  const volume: Volume = { id: 'sd', label: 'SD', root, info: {}, canEject: false };
  await st.openVolume(volume);
  return { st, volume, key: st.openCardKey()! };
}

const said = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);

describe('„Neu einlesen“ begins in the middle of a change', () => {
  it('while the change compares the list on the card: it waits and goes through', async () => {
    const inner = await makeCard('A');
    const t = await app(inner);
    const read = inner.read.bind(inner), halt = gate();
    let first = true;
    inner.read = async (n) => {
      if (first && n === LIST) { first = false; await halt.open; }
      return read(n);
    };
    const change = said(t.st.updateCatalog((c) => { c.name = 'Neu'; }, { key: t.key }));
    await wait(5);
    const reading = t.st.openVolume(t.volume);
    halt.go();
    await reading;
    expect(await change).toBe('ok');
    expect((await loadCatalog(inner))?.name).toBe('Neu');
  });

  it('while a cover is written: the cover is noted all the same', async () => {
    const inner = await makeCard('A');
    const t = await app(inner);
    const write = inner.write.bind(inner), begun = gate(), halt = gate();
    inner.write = async (n, ...more) => {
      if (n === COVERS) { begun.go(); await halt.open; }
      return write(n, ...more);
    };
    const change = t.st.setCovers([{ folder: 1, data: new Uint8Array([1, 2, 3]) }], { key: t.key });
    await begun.open;
    const reading = t.st.openVolume(t.volume);
    halt.go();
    await reading;
    expect(await change).toEqual([1]);
    const cover = (await loadCatalog(inner))?.folders['01'].cover;
    expect(cover && (await loadCovers(inner)).has(cover)).toBe(true);
    expect(cover && t.st.card.value?.coverUrls.has(cover)).toBe(true);
  });

  it('while the very first list is written: the card stays the same one, and shows the change', async () => {
    const inner = await makeCard(null);
    const t = await app(inner);
    const write = inner.write.bind(inner), exists = inner.exists.bind(inner), halt = gate(), done = gate();
    inner.write = async (n, ...more) => {
      if (n !== LIST) return write(n, ...more);
      await halt.open;
      await write(n, ...more);
      done.go();
    };
    const first = said(t.st.updateCatalog((c) => { c.name = 'Neu'; }, { key: t.key }));
    await wait(5);
    // The reading is past the list (none there yet) when it gets written.
    inner.exists = async (n) => {
      if (n === COVERS) { halt.go(); await done.open; await wait(5); }
      return exists(n);
    };
    await t.st.openVolume(t.volume);
    expect(await first).toBe('ok');
    expect(t.st.card.value?.catalog?.name).toBe('Neu');
    expect(await said(t.st.updateCatalog((c) => { c.folders['01'] = { title: 'Eins', addedAt: 1, updatedAt: 1, tracks: [] }; }))).toBe('ok');
    const c = await loadCatalog(inner);
    expect([c?.name, c?.folders['01'].title]).toEqual(['Neu', 'Eins']);
  });

  /** A card without a list; its first look at its three folders waits until `go`. */
  async function halted() {
    const inner = await makeCard(null);
    const t = await app(inner);
    const dir = inner.dir.bind(inner), halt = gate();
    let looks = 0;
    inner.dir = async (n) => {
      if (looks++ < 3) await halt.open;
      return dir(n);
    };
    return { t, halt };
  }

  it('while the titles of a card without a list are compared: it waits and goes through', async () => {
    const { t, halt } = await halted();
    const job = said(t.st.workOnCard(t.key, async (root) => { await root.exists('01'); }));
    await wait(5);
    const reading = t.st.openVolume(t.volume);
    halt.go();
    await reading;
    expect(await job).toBe('ok');
  });

  it('the app itself deletes the titles meanwhile: the card is no other one', async () => {
    const { t, halt } = await halted();
    const compared = said(t.st.upToDate(t.key));
    await wait(5);
    await t.st.workOnCard(t.key, async (root) => { for (const n of ['01', '02', '03']) await root.remove(n, { recursive: true }); });
    halt.go();
    expect(await compared).toBe('ok');
    expect(t.st.card.value?.scan?.folders).toEqual([]);
  });

  for (const id of ['A', null]) it(`many jobs in a jumble: none hangs, none is lost, none names another card (list on the card: ${id !== null})`, { timeout: 30_000 }, async () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      let x = seed * 7919;
      const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      const inner = await makeCard(id);
      const t = await app(slow(inner, () => (rnd() < 0.3 ? wait(rnd() * 3) : Promise.resolve())));
      const jobs: Promise<unknown>[] = [], stored: string[] = [];
      const run = (name: string, p: Promise<unknown>) => jobs.push(p.catch((e: Error) => { if (e.name === 'OtherCardError') wrong.push(`${seed} ${name}: ${e.message}`); }));
      for (let i = 0; i < 14; i++) {
        const r = rnd(), n = 1 + Math.floor(rnd() * 3);
        if (r < 0.4) run(`change ${i}`, t.st.updateCatalog((c) => { c.extraCards.push({ id: `T${i}`, label: `T${i}`, folder: n, mode: 2, special: 0, special2: 0 }); }, { key: t.key }).then(() => stored.push(`T${i}`)));
        else if (r < 0.6) run(`cover ${i}`, t.st.setCovers([{ folder: n, data: new Uint8Array([i, i, i]) }], { key: t.key }).then((done) => { if (!done.includes(n)) wrong.push(`${seed} cover ${i} not noted`); }));
        else if (r < 0.75) run(`rescan ${i}`, t.st.rescan(rnd() < 0.5 ? t.key : undefined));
        else if (r < 0.85) run(`reread ${i}`, t.st.openVolume(t.volume));
        else run(`job ${i}`, t.st.workOnCard(t.key, async (root) => { await root.exists('01'); }));
        if (rnd() < 0.6) await wait(rnd() * 6);
      }
      if (await Promise.race([Promise.all(jobs).then(() => false), wait(8000).then(() => true)])) { wrong.push(`${seed} hangs`); break; }
      const c = await loadCatalog(inner);
      for (const s of stored) if (!c?.extraCards.some((e) => e.id === s)) wrong.push(`${seed} ${s} is missing on the card`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('another program writes the list while folders get new numbers', () => {
  /** Runs the plan; during its first step the list on the card gets another name for folder 02. */
  async function meanwhile(plan: (st: App) => RepairPlan) {
    const inner = await makeCard('A');
    const t = await app(inner);
    let other: Promise<void> | undefined;
    const run = await t.st.runRepair(plan(t.st), {
      kind: 'repair',
      key: t.key,
      onProgress: () => void (other ??= loadCatalog(inner).then(async (c) => {
        c!.folders['02'].title = 'From elsewhere';
        await saveCatalog(inner, c!);
      })),
    });
    await other;
    expect(run.result.error).toBeUndefined();
    const c = (await loadCatalog(inner))!;
    expect(t.st.card.value?.catalog?.folders).toEqual(c.folders);
    return c;
  }
  const FIRST = ['01/001.mp3', '01/002.mp3', '01/003.mp3'];

  it('one folder: its titles go along, the other name stays', async () => {
    const c = await meanwhile((st) => planRenumberFolder(st.card.value!.scan!, 1, 7));
    expect(c.folders['07']?.tracks.map((x) => x.title)).toEqual(FIRST);
    expect(c.folders['01']).toBeUndefined();
    expect(c.folders['02'].title).toBe('From elsewhere');
  });
  it('two folders swapped: the same', async () => {
    const c = await meanwhile((st) => planSwapFolders(st.card.value!.scan!, 1, 3));
    expect(c.folders['03']?.tracks.map((x) => x.title)).toEqual(FIRST);
    expect(c.folders['01']?.tracks.map((x) => x.title)).toEqual(['03/001.mp3']);
    expect(c.folders['02'].title).toBe('From elsewhere');
  });
});
