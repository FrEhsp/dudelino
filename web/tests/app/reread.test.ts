/**
 * The open card is read again („Neu einlesen“) while something else goes on
 * (Gegenprüfung 23.12.2026, Befunde 1 bis 4): nothing changed meanwhile may
 * get lost without a word, and the same card stays the same.
 */
import { describe, expect, it, vi } from 'vitest';
import { loadCatalog, newCatalog, saveCatalog } from '../../src/core/tonuino/catalog';
import { loadCovers } from '../../src/core/tonuino/covers';
import { planMove } from '../../src/core/tonuino/movetracks';
import { memDir, type MemDir, type MemTree } from '../../src/platform/memory';
import type { Dir, Platform, Volume } from '../../src/platform/types';

const store = new Map<string, unknown>();
vi.mock('../../src/platform/web/idb', () => ({ kv: { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v), delete: async (k: string) => void store.delete(k), keys: async () => [...store.keys()], entries: async () => [...store.entries()] } }));

const TREE = (): MemTree => ({ '03': { '001.mp3': 31, '002.mp3': 32, '003.mp3': 33 }, '05': { '001.mp3': 51, '002.mp3': 52 } });
const PIC = new Uint8Array([1, 2]);

/** Reading files on it waits while `gate.hold` is set; listing does not, as with a slow catalog or cover file. */
function gated(root: Dir, gate: { hold?: Promise<void> }): Dir {
  return new Proxy(root, {
    get(t, p, r) {
      const v = Reflect.get(t, p, r) as unknown;
      if (typeof v !== 'function') return v;
      if (p !== 'read' && p !== 'source' && p !== 'readRange') return v.bind(t);
      return async (...a: unknown[]) => {
        await gate.hold;
        return v.apply(t, a);
      };
    },
  }) as Dir;
}

async function app(known = true) {
  vi.resetModules();
  store.clear();
  const st = await import('../../src/app/state');
  let tell: (v: Volume[]) => void = () => undefined;
  const root: MemDir = memDir(TREE());
  if (known) {
    const c = newCatalog('A');
    c.id = 'A';
    c.folders['05'] = { title: 'Fünf', addedAt: 1, updatedAt: 1, tracks: [] };
    await saveCatalog(root, c);
  }
  const gate: { hold?: Promise<void> } = {};
  const vol: Volume = { id: '/media/BOX', label: 'BOX', root: gated(root, gate), info: { removable: true }, canEject: true };
  st.boot({ kind: 'web', os: 'linux', audio: {}, volumes: { subscribe: (cb: (v: Volume[]) => void) => ((tell = cb), cb([]), () => undefined), info: async (v: Volume) => v.info } } as unknown as Platform);
  await st.openVolume(vol);
  expect(st.card.value?.status).toBe('ready');
  /** „Neu einlesen“ that goes on until `finish()`. */
  const again = () => {
    let open!: () => void;
    gate.hold = new Promise<void>((r) => (open = r));
    const read = st.openVolume(vol);
    return async () => {
      gate.hold = undefined;
      open();
      await read;
    };
  };
  return { st, root, vol, again, pull: () => tell([]) };
}

describe('the open card is read again', () => {
  it('is not ready before its names are there when the window got the focus just before (Befund 1)', async () => {
    const t = await app();
    const seen: string[] = [];
    // The look at the card on focus has begun; the new reading starts before it is done.
    const focus = t.st.rescan();
    const finish = t.again();
    const stop = t.st.card.subscribe((x) => void seen.push(`${x?.status} ${x?.catalog ? 'mit' : 'ohne'}`));
    const focus2 = t.st.rescan();
    await new Promise((r) => setTimeout(r, 20));
    const upd = t.st.updateCatalog((c) => void (c.folders['05'].title = 'Neu'), { key: { volumeId: '/media/BOX', catalogId: 'A' } });
    await finish();
    await upd;
    expect((await focus)?.folders.length).toBe(2);
    expect((await focus2)?.folders.length).toBe(2);
    stop();
    expect(seen).not.toContain('ready ohne');
    expect((await loadCatalog(t.root))?.folders['05'].title).toBe('Neu');
    expect(t.st.card.value?.catalog?.folders['05'].title).toBe('Neu');
  });

  it('keeps names, covers and the firmware chosen meanwhile, also without a key (Befund 2)', async () => {
    const t = await app();
    const finish = t.again();
    const all = [
      t.st.updateCatalog((c) => void (c.folders['05'].title = 'Getippt')),
      t.st.setCovers([{ folder: 5, data: PIC }]),
      t.st.changeCovers((c) => void c.set('extra.jpg', PIC)),
      t.st.setProfile('classic21'),
    ];
    await finish();
    expect((await Promise.all(all))[1]).toEqual([5]);
    const c = (await loadCatalog(t.root))!;
    expect([c.folders['05'].title, c.profile, c.profileFrom]).toEqual(['Getippt', 'classic21', 'manual']);
    expect([...(await loadCovers(t.root)).keys()].sort()).toEqual([c.folders['05'].cover, 'extra.jpg'].sort());
  });

  it('says so when the card is pulled before the change could be written (Befund 2)', async () => {
    const t = await app();
    const finish = t.again();
    const upd = t.st.updateCatalog((c) => void (c.folders['05'].title = 'Getippt')).then(() => 'still', (e: Error) => e.message);
    const cov = t.st.setCovers([{ folder: 5, data: PIC }]).then(() => 'still', (e: Error) => e.message);
    t.pull();
    await finish();
    expect([await upd, await cov]).toEqual(['Die SD-Karte wurde herausgezogen.', 'Die SD-Karte wurde herausgezogen.']);
  });

  it('refuses a change while a card is read for the first time (Befund 2)', async () => {
    const t = await app();
    t.pull();
    const finish = t.again();
    await expect(t.st.updateCatalog(() => undefined)).rejects.toThrow('wird gerade eingelesen');
    await expect(t.st.setCovers([{ folder: 5, data: PIC }])).rejects.toThrow('wird gerade eingelesen');
    await finish();
  });

  it('removes a further card of the list meanwhile (Befund 2)', async () => {
    const t = await app();
    const items = await import('../../src/features/cards/items');
    await t.st.updateCatalog((c) => void c.extraCards.push({ id: 'x', label: 'X', folder: 5, mode: 1, special: 0, special2: 0 }));
    const finish = t.again();
    const gone = items.removeExtraCard('x');
    await finish();
    await gone;
    expect((await loadCatalog(t.root))?.extraCards).toEqual([]);
  });

  it('stays closed when the card is pulled meanwhile', async () => {
    const t = await app();
    const finish = t.again();
    t.pull();
    expect(t.st.card.value).toBeNull();
    await finish();
    expect(t.st.card.value).toBeNull();
  });
});

describe('a card without tonuino-studio.json (Befund 4)', () => {
  it('is the same card after it was read again', async () => {
    const t = await app(false);
    const key = t.st.openCardKey()!;
    await t.again()();
    expect(t.st.openCardKey()).toEqual(key);
    const r = await t.st.workOnCard(key, async (root) => {
      await t.again()();
      await root.write('x.txt', new Uint8Array(1));
      return 'geschrieben';
    });
    expect(r).toBe('geschrieben');
    await t.st.updateCatalog((c) => void (c.name = 'X'), { key });
    expect((await loadCatalog(t.root))?.name).toBe('X');
  });

  it('is another one with other files, or after it was pulled', async () => {
    const t = await app(false);
    const key = t.st.openCardKey()!;
    for (const n of ['03', '05']) await t.root.remove(n, { recursive: true });
    await (await t.root.dir('07', { create: true })).write('001.mp3', new Uint8Array(9));
    await t.again()();
    const other = t.st.openCardKey()!;
    expect(other.catalogId).not.toBe(key.catalogId);
    t.pull();
    await t.again()();
    expect(t.st.openCardKey()!.catalogId).not.toBe(other.catalogId);
  });
});

describe('a WebView without AbortSignal.any (Befund 3)', () => {
  it('moves tracks and packs, and leaves no mark behind', async () => {
    const t = await app();
    const { moveOnCard } = await import('../../src/features/box/moveRun');
    const s = t.st.card.value!;
    const plan = planMove({ scan: s.scan!, catalog: s.catalog!, from: 3, files: ['001.mp3'], to: 5, pureNumbers: true });
    const any = AbortSignal.any;
    (AbortSignal as { any?: unknown }).any = undefined;
    try {
      const r = await moveOnCard(plan, { signal: new AbortController().signal });
      expect(r.error).toBeUndefined();
      const stop = new AbortController();
      stop.abort();
      const now = t.st.card.value!;
      const next = planMove({ scan: now.scan!, catalog: now.catalog!, from: 3, files: ['001.mp3'], to: 5, pureNumbers: true });
      await expect(moveOnCard(next, { signal: stop.signal })).rejects.toThrow();
    } finally {
      AbortSignal.any = any;
    }
    expect((await t.root.list()).map((e) => e.name).filter((n) => n.startsWith('tonuino-studio-'))).toEqual([]);
    expect((await (await t.root.dir('05')).list()).length).toBe(3);
  });
});
