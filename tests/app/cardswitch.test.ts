/**
 * Another card in the reader while a job runs or a dialog is open (Prüfung
 * 22.12.2026, R4, R5, D1, D8, N2). On Linux two cards with the same name are
 * mounted under the same path, so the second one answers to the paths of the
 * first: a job that goes on would write into its folders.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DraftTrack } from '../../src/core/library/grouping';
import { loadCatalog, newCatalog, saveCatalog, type Catalog } from '../../src/core/tonuino/catalog';
import { loadCovers, saveCovers } from '../../src/core/tonuino/covers';
import { planMove } from '../../src/core/tonuino/movetracks';
import { planFix, planRenumberFolder, planReorder, planSwapFolders } from '../../src/core/tonuino/repair';
import type { PreparedAlbum, TrackJob } from '../../src/features/add/process';
import type { ImportAlbum } from '../../src/features/add/session';
import { memDir, memTreeNames, type MemDir, type MemTree } from '../../src/platform/memory';
import type { ByteSource, Dir, DirEntry, Platform, Volume, WriteOptions } from '../../src/platform/types';

const fake = vi.hoisted(() => ({ on: '', hook: undefined as undefined | (() => Promise<void>) }));
vi.mock('../../src/features/add/process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/add/process')>()),
  prepareAlbum: async (album: ImportAlbum): Promise<PreparedAlbum> => {
    const jobs: TrackJob[] = album.tracks.map((t) => ({
      track: t, source: t.source, part: 0, parts: 1, title: t.title, estimateBytes: 100, work: 'copy', changes: [], worked: () => 0,
      produce: async () => {
        if (fake.on === t.title) await fake.hook?.();
        return new Blob([t.title]);
      },
    }));
    return { jobs, gain: { steps: 0, convertDb: 0 }, skipped: [], rebuilt: [], close: () => undefined };
  },
}));

/** The slot of the reader: the paths stay, the card in it changes. `before(n)` runs ahead of change number n. */
class Slot {
  changes = 0;
  before?: (n: number) => void | Promise<void>;
  constructor(public inside: MemDir) {}
}
class SlotDir implements Dir {
  constructor(
    readonly slot: Slot,
    readonly at: string[] = [],
  ) {}
  get name() {
    return this.at.at(-1) ?? 'sd';
  }
  private async here(): Promise<Dir> {
    let d: Dir = this.slot.inside;
    for (const seg of this.at) d = await d.dir(seg);
    return d;
  }
  private async change<T>(op: (d: Dir) => Promise<T>): Promise<T> {
    const card = this.slot.inside;
    await this.slot.before?.(this.slot.changes++);
    // The change under way when the card goes fails; only later ones find the other card.
    if (this.slot.inside !== card) throw new Error('Das Gerät ist nicht mehr da.');
    return op(await this.here());
  }
  async list(): Promise<DirEntry[]> {
    return (await this.here()).list();
  }
  async dir(name: string, opts?: { create?: boolean }): Promise<Dir> {
    const d = await this.here();
    if (opts?.create && !(await d.exists(name))) await this.change((x) => x.dir(name, opts));
    else await d.dir(name);
    return new SlotDir(this.slot, [...this.at, name]);
  }
  exists = async (n: string) => (await this.here().catch(() => null))?.exists(n) ?? false;
  read = async (n: string) => (await this.here()).read(n);
  readRange = async (n: string, a: number, b: number) => (await this.here()).readRange(n, a, b);
  source = async (n: string): Promise<ByteSource> => (await this.here()).source(n);
  write = (n: string, d: Uint8Array | Blob, o?: WriteOptions) => this.change((x) => x.write(n, d, o));
  remove = (n: string, o?: { recursive?: boolean }) => this.change((x) => x.remove(n, o));
  rename = (a: string, b: string) => this.change((x) => x.rename(a, b));
  move = (n: string, t: Dir, m?: string) => this.change(async (x) => x.move(n, await (t as SlotDir).here(), m));
}

const settle = async (n = 60) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const TREE = (): MemTree => ({ '03': { '001.mp3': 31, '002.mp3': 32, '003.mp3': 33 }, '05': { '001.mp3': 51, '002.mp3': 52 } });
const PIC = (n: number) => new Uint8Array([n, n]);

async function makeCard(id: string, tree: MemTree = TREE()): Promise<MemDir> {
  const root = memDir(tree);
  const c = newCatalog(id);
  c.id = id;
  for (const [name, files] of Object.entries(tree)) c.folders[name] = { title: `${id} ${name}`, cover: `${name}.jpg`, addedAt: 1, updatedAt: 1, tracks: Object.keys(files as MemTree).map((file) => ({ file, title: `${id} ${name}/${file}` })) };
  await saveCatalog(root, c);
  await saveCovers(root, new Map(Object.keys(tree).map((name) => [`${name}.jpg`, PIC(Number(name))])));
  return root;
}

/** The app with card A open; `change()` pulls it and puts B into the same slot. */
async function app(samePath = true) {
  vi.resetModules();
  const st = await import('../../src/app/state');
  let tell: (v: Volume[]) => void = () => undefined;
  st.settings.value = { ...st.settings.value, findCovers: false, pureNumbers: true };
  const a = await makeCard('A');
  const b = await makeCard('B');
  const slot = new Slot(a);
  const volA: Volume = { id: '/media/BOX', label: 'BOX', root: new SlotDir(slot), info: { removable: true }, canEject: true };
  const volB: Volume = { ...volA, id: samePath ? '/media/BOX' : '/media/BOX1', root: samePath ? new SlotDir(slot) : b };
  st.boot({
    kind: 'web',
    os: 'linux',
    audio: {},
    volumes: {
      subscribe: (cb: (v: Volume[]) => void) => {
        tell = cb;
        cb([]);
        return () => undefined;
      },
      info: async (v: Volume) => v.info,
    },
  } as unknown as Platform);
  await st.openVolume(volA);
  const before = { tree: memTreeNames(b), catalog: await loadCatalog(b), covers: [...(await loadCovers(b))] };
  return {
    st, a, b, slot,
    pull: () => tell([]),
    change: async () => {
      tell([]);
      if (samePath) slot.inside = b;
      tell([volB]);
      await st.openVolume(volB);
    },
    /** Card B is as it was. */
    untouched: async () => {
      expect(memTreeNames(b)).toEqual(before.tree);
      expect(await loadCatalog(b)).toEqual(before.catalog);
      expect([...(await loadCovers(b))]).toEqual(before.covers);
    },
  };
}

afterEach(() => {
  fake.on = '';
  fake.hook = undefined;
});

describe('a dialog opened for a card that is out by now', () => {
  it('writes neither names nor covers onto the card that is there now', async () => {
    const t = await app();
    const key = t.st.openCardKey()!;
    const { setCoversAnywhere } = await import('../../src/app/waiting');
    await t.change();
    expect(t.st.card.value?.catalog?.id).toBe('B');
    await expect(t.st.updateCatalog((c) => void (c.folders['05'].title = 'falsch'), { key })).rejects.toThrow('andere SD-Karte');
    await expect(setCoversAnywhere([{ folder: 5, data: PIC(99) }], { key })).rejects.toThrow('andere SD-Karte');
    await expect(t.st.runRepair(planReorder(t.st.card.value!.scan!.folders[1], ['002.mp3', '001.mp3']), { kind: 'order', key })).rejects.toThrow('andere SD-Karte');
    await expect(t.st.setCover(5, null, undefined, undefined, undefined, key)).rejects.toThrow('andere SD-Karte');
    await t.untouched();
  });

  it('says the card is out when there is none', async () => {
    const t = await app();
    const key = t.st.openCardKey()!;
    const { setCoversAnywhere } = await import('../../src/app/waiting');
    t.pull();
    await expect(t.st.updateCatalog(() => undefined, { key })).rejects.toThrow('Die SD-Karte wurde herausgezogen.');
    await expect(setCoversAnywhere([{ folder: 5, data: PIC(99) }], { key })).rejects.toThrow('Die SD-Karte wurde herausgezogen.');
  });

  it('names the other card when the gate saw it before it was read', async () => {
    const t = await app();
    const e = Object.assign(new Error('Jetzt steckt eine andere SD-Karte.'), { name: 'OtherCardError' });
    t.pull();
    const root = { list: () => Promise.reject(e) } as unknown as Dir;
    expect(await t.st.cardError(root, { lost: () => undefined }, e)).toBe(e);
  });

  it('waits while its own card is being read again', async () => {
    const t = await app();
    const key = t.st.openCardKey()!;
    const again = t.st.openVolume(t.st.card.value!.volume);
    expect(t.st.card.value?.status).toBe('scanning');
    await t.st.updateCatalog((c) => void (c.folders['05'].title = 'Neu'), { key });
    await again;
    expect((await loadCatalog(t.a))!.folders['05'].title).toBe('Neu');
  });
});

describe('the card is changed while a job runs', () => {
  it('stops a new order at every step, and leaves the other card alone', { timeout: 60_000 }, async () => {
    for (let n = 1; ; n++) {
      const t = await app();
      const plan = planReorder(t.st.card.value!.scan!.folders[0], ['003.mp3', '001.mp3', '002.mp3'], { pureNumbers: true });
      let swapped = false;
      const run = await t.st.runRepair(plan, {
        kind: 'order',
        onProgress: (p) => {
          if (p.done === n && !swapped) {
            swapped = true;
            void t.change();
          }
        },
      });
      await settle();
      expect(swapped).toBe(true);
      if (n === plan.steps.length) break;
      expect(run.result.error?.message, `nach Schritt ${n}`).toMatch(/herausgezogen|andere SD-Karte/);
      await t.untouched();
    }
  });

  it('says the card is out, not what the first failed step says', async () => {
    const root = memDir(TREE());
    const c = newCatalog('A');
    await saveCatalog(root, c);
    let out = false;
    const pulled = new Proxy(root, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver);
        if (typeof v !== 'function') return v;
        return async (...a: unknown[]) => {
          if (out) throw new Error('Auf diesen Ort darf Dudelino nicht zugreifen.');
          return (v as (...x: unknown[]) => unknown).apply(target, a);
        };
      },
    }) as Dir;
    vi.resetModules();
    const st = await import('../../src/app/state');
    st.platform.value = { kind: 'web', os: 'linux', volumes: { info: async () => ({}) } } as unknown as Platform;
    await st.openVolume({ id: 'sd', label: 'SD', root: pulled, info: {}, canEject: false });
    const plan = planReorder(st.card.value!.scan!.folders[0], ['003.mp3', '001.mp3', '002.mp3'], { pureNumbers: true });
    out = true;
    expect((await st.runRepair(plan, { kind: 'order' })).result.error?.message).toBe('Die SD-Karte wurde herausgezogen.');
    await expect(st.workOnCard(st.openCardKey(), (dir) => dir.read('x'))).rejects.toThrow('Die SD-Karte wurde herausgezogen.');
  });

  it('stops writing track infos and announcements file by file', async () => {
    for (const gone of ['change', 'pull'] as const) {
      const t = await app();
      const { writeTagChanges } = await import('../../src/features/box/tagWrite');
      const { afterRewrite } = await import('../../src/features/box/trackEdit');
      const key = t.st.openCardKey()!;
      const before = t.st.card.value!.scan!.folders.find((f) => f.number === 3)!;
      let written: { file: string }[] = [], failed: unknown[] = [], skipped: string[] = [];
      const run = t.st.workOnCard(key, async (root) => {
        const dir = await root.dir('03');
        const r = await writeTagChanges(dir, before.tracks.map((x) => ({ file: x.name, tags: { title: 'neu' } })), { onProgress: (done) => (done === 1 ? void t[gone]() : undefined) });
        written = r.written;
        failed = r.failed;
        skipped = r.skipped;
        await afterRewrite(dir, 3, before, r.written.map((w) => ({ ...w })), key);
      });
      await expect(run).rejects.toThrow(/herausgezogen|andere SD-Karte/);
      await settle();
      // Not one file after the other of the next card: it ends with the first one that is refused.
      expect([written.length + failed.length, skipped.length]).toEqual([2, before.tracks.length - 2]);
      await t.untouched();
    }
  });

  it('stops moving tracks into another folder', { timeout: 60_000 }, async () => {
    for (let n = 0; ; n++) {
      const t = await app();
      const { moveOnCard } = await import('../../src/features/box/moveRun');
      const s = t.st.card.value!;
      const plan = planMove({ scan: s.scan!, catalog: s.catalog!, from: 3, files: ['001.mp3', '002.mp3'], to: 5, pureNumbers: true });
      let hit = false;
      t.slot.before = async (i) => {
        if (i !== n + 1 || hit) return;
        hit = true;
        await t.change();
      };
      const out = await moveOnCard(plan).catch((e: Error) => ({ cards: 0, error: e.message }));
      await settle();
      if (!hit) break;
      expect(out.error, `Änderung ${n}`).toBeTruthy();
      await t.untouched();
    }
  });

  it('stops a transfer: nothing on the other card, and the titles without names are named', async () => {
    const t = await app();
    const ses = await import('../../src/features/add/session');
    const MP3 = new Uint8Array(readFileSync(new URL('../fixtures/library/short.mp3', import.meta.url)));
    const draft = (title: string): DraftTrack => ({ source: { name: `${title}.mp3`, size: MP3.length, read: async (s, l) => MP3.subarray(s, s + l) }, title, info: { codec: 'mp3', durationSec: 60 } });
    ses.resetImport();
    ses.session.value = { phase: 'review', albums: [{ id: 'x', title: 'Gross', kind: 'musik', tracks: ['Eins', 'Zwei', 'Drei', 'Vier'].map(draft), split: 'pauses', splitMinutes: 5, target: 41, append: false } as ImportAlbum], rejected: [] };
    fake.on = 'Drei';
    fake.hook = () => t.change();
    await ses.runImport();
    const r = ses.session.value.result!;
    expect(r.error).toMatch(/herausgezogen|andere SD-Karte/);
    expect(r.partial).toEqual({ folder: 41, written: 2 });
    const note = ses.doneNotes(r).find((x) => x.folder === 41)!;
    expect(note.text).toContain('Gross');
    expect(note.files).toEqual(['001.mp3: Eins', '002.mp3: Zwei']);
    // Why is said once, by the error.
    expect(note.text).not.toMatch(/herausgezogen|andere SD-Karte/);
    expect(ses.session.value.result!.rest[0].tracks.map((x) => x.title)).toEqual(['Drei', 'Vier']);
    // The folder of the card that is out, not the one with that number on the card that is in.
    const missing = ses.resultNotes({ ...r, partial: undefined, rest: [{ ...r.rest[0], target: 5, append: true }] }).join(' ');
    expect(missing).toContain('die Titel für Ordner 05');
    expect(missing).not.toContain('B 05');
    await t.untouched();
  });
});

describe('covers after a swap of two folders', () => {
  const catalogFor = (): Catalog => {
    const c = newCatalog();
    c.folders['05'] = { title: 'Bibi', cover: '05.png', addedAt: 0, updatedAt: 0, tracks: [{ file: '001.mp3', title: 'B1' }] };
    c.folders['12'] = { title: 'Paw', cover: '12.png', addedAt: 0, updatedAt: 0, tracks: [{ file: '001.mp3', title: 'P1' }] };
    return c;
  };
  async function start(root: Dir) {
    vi.resetModules();
    const st = await import('../../src/app/state');
    st.platform.value = { kind: 'web', os: 'linux', volumes: { info: async () => ({}) } } as unknown as Platform;
    await st.openVolume({ id: 'sd', label: 'SD', root, info: {}, canEject: false });
    return st;
  }
  const shown = async (root: Dir, title: string) => {
    const c = (await loadCatalog(root))!;
    const e = Object.values(c.folders).find((f) => f.title === title)!;
    return e.cover ? (await loadCovers(root)).get(e.cover)?.[0] : undefined;
  };

  it.each(['swap', 'renumber'])('go with their folder wherever a %s stops, also after a new cover', { timeout: 60_000 }, async (kind) => {
    for (let n = 0; n < 40; n++) {
      const root = memDir({ '05': { '001.mp3': 11 }, '12': { '001.mp3': 21 } });
      await saveCatalog(root, catalogFor());
      await saveCovers(root, new Map([['05.png', PIC(1)], ['12.png', PIC(2)]]));
      const slot = new Slot(root);
      slot.before = (i) => (i >= n ? new Promise<void>(() => undefined) : undefined);
      let st = await start(new SlotDir(slot));
      const scan = st.card.value!.scan!;
      const plan = kind === 'swap' ? planSwapFolders(scan, 5, 12) : planRenumberFolder(scan, 5, 7, st.card.value!.catalog!);
      let finished = false;
      void st.runRepair(plan, { kind: 'repair', folders: (d) => (d.length ? (kind === 'swap' ? [5, 12] : [7]) : []) }).then(() => (finished = true));
      await settle();
      st = await start(root);
      const now = st.card.value!;
      if (now.scan!.tempDirs.length) expect((await st.runRepair(planFix(now.scan!, { kind: 'recover-temp' }, { pureNumbers: true, catalog: now.catalog }), { kind: 'repair' })).result.error).toBeUndefined();
      // A folder renamed right before the stop: its name is not in the catalog yet, nothing about covers to see here.
      const c = (await loadCatalog(root))!;
      if (kind === 'renumber' && !c.folders['07'] === (await root.exists('07'))) continue;
      expect([await shown(root, 'Bibi'), await shown(root, 'Paw')], `nach ${n} Änderungen`).toEqual([1, 2]);
      const bibi = Number(Object.keys(c.folders).find((k) => c.folders[k].title === 'Bibi'));
      await st.setCover(bibi, PIC(9), 'image/png', 'Datei');
      expect([await shown(root, 'Bibi'), await shown(root, 'Paw')], `neues Cover, nach ${n} Änderungen`).toEqual([9, 2]);
      if (finished) {
        // Nothing left in the cover file that nobody shows.
        const after = (await loadCatalog(root))!;
        expect([...(await loadCovers(root)).keys()].sort()).toEqual(Object.values(after.folders).map((f) => f.cover).sort());
        return;
      }
    }
    throw new Error('never finished');
  });

  it('says so when the cover file cannot be written, and every folder keeps its picture', async () => {
    const root = memDir({ '05': { '001.mp3': 11 }, '12': { '001.mp3': 21 } });
    await saveCatalog(root, catalogFor());
    await saveCovers(root, new Map([['05.png', PIC(1)], ['12.png', PIC(2)]]));
    const full = new Proxy(root, {
      get(target, prop, receiver) {
        if (prop === 'write') return async (name: string, data: Uint8Array) => (name.endsWith('.zip') ? Promise.reject(new Error('Auf der SD-Karte ist kein Platz mehr.')) : target.write(name, data));
        const v = Reflect.get(target, prop, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    }) as Dir;
    const st = await start(full);
    const run = await st.runRepair(planSwapFolders(st.card.value!.scan!, 5, 12), { kind: 'repair', folders: () => [5, 12] });
    expect(run.result.error).toBeUndefined();
    expect(run.coverError).toBe('Auf der SD-Karte ist kein Platz mehr.');
    expect([await shown(root, 'Bibi'), await shown(root, 'Paw')]).toEqual([1, 2]);
    // With room again a new cover for one of them leaves the other one alone.
    const later = await start(root);
    await later.setCover(5, PIC(9), 'image/png', 'Datei');
    expect([await shown(root, 'Bibi'), await shown(root, 'Paw')]).toEqual([1, 9]);
  });
});
