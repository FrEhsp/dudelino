/**
 * The gate in front of a card in the browser (platform/web/cardgate.ts): another card behind the same folder handle
 * gets nothing, two tabs do not write at the same time, and a job does not read the card again for every file.
 */
import { describe, expect, it } from 'vitest';
import { CardGate, CardLock, OTHER_CARD, OTHER_TAB } from '../../src/platform/web/cardgate';

/** A card reader: `text` is the list of the box on the card in it, null for a card without one. */
function reader(text: string | null, folders: string[] = []) {
  const slot = { text, folders, at: 1, looks: 0, reads: 0 };
  const root = {
    getFileHandle: async () => {
      slot.looks++;
      if (slot.text === null) throw new DOMException('weg', 'NotFoundError');
      const t = slot.text;
      return { getFile: async () => ({ size: t.length, lastModified: slot.at, text: async () => (slot.reads++, t) }) };
    },
    async *keys() {
      yield* slot.folders;
    },
    getDirectoryHandle: async () => ({ async *keys() {} }),
  } as unknown as FileSystemDirectoryHandle;
  return { slot, root, put: (t: string | null, f: string[] = []) => Object.assign(slot, { text: t, folders: f, at: slot.at + 1 }) };
}
const list = (id: string, name = id) => JSON.stringify({ id, name });

function gate(r: ReturnType<typeof reader>) {
  const said: string[] = [];
  const clock = { t: 0 };
  const g = new CardGate(r.root, new CardLock('sd', undefined), { gone: () => said.push('gone'), changed: () => said.push('changed') }, () => clock.t);
  return { g, said, clock, write: (own: string[] = ['01']) => g.step(true, own, async () => 'da') };
}

/** Web Locks of one browser, for several tabs. */
function locks() {
  const queue = new Map<string, Promise<unknown>>();
  return {
    request: (name: string, o: { signal?: AbortSignal }, got: () => Promise<unknown>) =>
      new Promise((done, failed) => {
        const before = queue.get(name) ?? Promise.resolve();
        const mine = before.then(() => (o.signal?.aborted ? undefined : got()));
        queue.set(name, mine);
        o.signal?.addEventListener('abort', () => failed(new DOMException('zu lange', 'AbortError')));
        void mine.then(done, failed);
      }),
  } as unknown as LockManager;
}

describe('the gate in front of a card', () => {
  it('writes nothing onto another card in the same reader, and says so once', async () => {
    const r = reader(list('A'));
    const t = gate(r);
    await t.write();
    r.put(list('B'));
    t.clock.t = 5000;
    let ran = false;
    await expect(t.g.step(true, ['01'], async () => (ran = true))).rejects.toThrow(OTHER_CARD);
    // Also when the first card comes back: the job is over, the app opens it anew.
    r.put(list('A'));
    t.clock.t = 9000;
    await expect(t.write()).rejects.toMatchObject({ name: 'OtherCardError' });
    expect([ran, t.said]).toEqual([false, ['gone']]);
  });

  it('knows a card without a list by its folders', async () => {
    const r = reader(null, ['01', '02', 'mp3']);
    const t = gate(r);
    await t.write(['01']);
    r.put(null, ['01']);
    t.clock.t = 5000;
    await expect(t.write()).rejects.toThrow(OTHER_CARD);
  });

  it('goes on after its own changes and after those of another tab', async () => {
    const r = reader(list('A'));
    const t = gate(r);
    await t.g.step(true, ['tonuino-studio.json'], async () => r.put(list('A', 'Neu')));
    t.clock.t = 5000;
    await t.write();
    expect(t.said).toEqual([]);
    r.put(list('A', 'Anderer Tab'));
    t.clock.t = 9000;
    await t.write();
    expect(t.said).toEqual(['changed']);
  });

  it('looks once per job, not for every file, and reads the list only when it is another one', async () => {
    const r = reader(list('A'));
    const t = gate(r);
    for (let i = 0; i < 200; i++) {
      await t.write();
      t.clock.t += 900;
    }
    expect([r.slot.looks, r.slot.reads]).toEqual([1, 1]);
    t.clock.t += 5000;
    await t.write();
    expect([r.slot.looks, r.slot.reads]).toEqual([2, 1]);
  });
});

describe('a card without a list', () => {
  type Files = Record<string, Record<string, number>>;
  /** A card of folders with files and their sizes; `files` may be exchanged as a whole. */
  function plain(files: Files) {
    const slot = { files, folders: 0, sizes: 0, before: async () => undefined as void };
    const gone = () => new DOMException('weg', 'NotFoundError');
    const dir = (name: string) => ({
      async *keys() {
        yield* Object.keys(slot.files[name] ?? {});
      },
      getFileHandle: async (n: string) => {
        const size = slot.files[name]?.[n];
        if (size === undefined) throw gone();
        return { getFile: async () => (slot.sizes++, { size }) };
      },
    });
    const root = {
      getFileHandle: async () => {
        throw gone();
      },
      getDirectoryHandle: async (name: string) => {
        slot.folders++;
        await slot.before();
        if (!slot.files[name]) throw gone();
        return dir(name);
      },
      async *keys() {
        yield* Object.keys(slot.files);
      },
    } as unknown as FileSystemDirectoryHandle;
    const said: string[] = [];
    const clock = { t: 0 };
    const g = new CardGate(root, new CardLock('sd', undefined), { gone: () => said.push('gone'), changed: () => said.push('changed') }, () => clock.t);
    const pause = () => void (clock.t += 5000);
    /** The app changes files in a folder, as FsaDir says it: nothing of the root, only the folder it is inside. */
    const inside = (folder: string, change: () => void) => g.step(true, [], async () => change(), [folder]);
    return { slot, g, said, pause, inside, root: (own: string[], change: () => void = () => undefined) => g.step(true, own, async () => change()) };
  }
  const a = (): Files => ({ '01': { '001.mp3': 11, '002.mp3': 12 }, '02': { '001.mp3': 21 }, mp3: { '0001.mp3': 5 } });
  const b = (): Files => ({ '01': { '001.mp3': 71, '002.mp3': 72 }, '02': { '001.mp3': 81 }, mp3: { '0001.mp3': 5 } });

  it('is another one when its folders have the same numbers but other files, whatever the announcements', async () => {
    const t = plain(a());
    await t.root(['03']);
    t.slot.files = b();
    t.pause();
    let ran = false;
    await expect(t.inside('02', () => (ran = true))).rejects.toMatchObject({ name: 'OtherCardError' });
    expect([ran, t.said]).toEqual([false, ['gone']]);
  });

  it('gets its first list only after a look, also right after the last step', async () => {
    const t = plain(a());
    await t.root(['03']);
    await t.root(['tonuino-studio.json']);
    t.slot.files = b();
    let ran = false;
    await expect(t.root(['tonuino-studio.json'], () => (ran = true))).rejects.toMatchObject({ name: 'OtherCardError' });
    expect([ran, t.said]).toEqual([false, ['gone']]);
  });

  it('stays the same after everything the app itself changes on it', async () => {
    const t = plain({ '01': { '001.mp3': 11 } });
    await t.root([]);
    const steps: (() => Promise<unknown>)[] = [
      // The only folder: first file replaced, files taken away and added, folder renamed, deleted, a new one filled.
      () => t.inside('01', () => (t.slot.files['01'] = { '001.mp3': 99 })),
      () => t.inside('01', () => (t.slot.files['01'] = {})),
      () => t.inside('01', () => (t.slot.files['01'] = { '001.mp3': 50, '002.mp3': 51 })),
      () => t.root(['01', '05'], () => (t.slot.files = { '05': t.slot.files['01'] })),
      () => t.root(['05'], () => (t.slot.files = {})),
      () => t.root(['07'], () => (t.slot.files = { '07': {} })),
      () => t.inside('07', () => (t.slot.files['07'] = { '001.mp3': 1 })),
    ];
    for (const [i, step] of steps.entries()) {
      await step();
      // Looked at with and without the poll between two steps.
      t.pause();
      if (i % 2) expect(await t.g.look(true)).toBe('same');
      t.pause();
      await t.root([]);
    }
    expect(t.said).toEqual([]);
    // And is known by its new files at once.
    t.slot.files = { '07': { '001.mp3': 2 } };
    t.pause();
    await expect(t.root([])).rejects.toThrow(OTHER_CARD);
  });

  it('stays the same when another program changed one folder of it', async () => {
    const t = plain(a());
    await t.root([]);
    t.slot.files['01'] = { '001.mp3': 1 };
    t.pause();
    await t.root([]);
    expect(t.said).toEqual([]);
  });

  it('is told from another one also when the app wrote in one of its folders just before', async () => {
    const t = plain(a());
    await t.root([]);
    await t.inside('01', () => (t.slot.files['01'] = { '001.mp3': 71 }));
    t.slot.files = b();
    t.pause();
    await expect(t.inside('02', () => undefined)).rejects.toThrow(OTHER_CARD);
  });

  it('looks at one file, not at all of 99 folders', async () => {
    const t = plain(Object.fromEntries(Array.from({ length: 99 }, (_, i) => [String(i + 1).padStart(2, '0'), { '001.mp3': i + 1 }])));
    await t.root([]);
    expect(t.slot.sizes).toBe(99);
    for (let i = 0; i < 10; i++) {
      t.pause();
      await t.inside('50', () => undefined);
    }
    // One for the comparison, one for the folder the app wrote in.
    expect(t.slot.sizes - 99).toBeLessThanOrEqual(20);
  });

  it('is not another one because the app writes while the poll looks', async () => {
    const t = plain({ '01': { '001.mp3': 11 } });
    await t.root([]);
    t.pause();
    let go = () => {};
    const held = new Promise<void>((r) => (go = r));
    let first = true;
    t.slot.before = async () => {
      if (first) {
        first = false;
        await held;
      }
    };
    const poll = t.g.look(true);
    await new Promise((r) => setTimeout(r));
    await t.inside('01', () => (t.slot.files['01'] = { '001.mp3': 99 }));
    await t.root(['02'], () => (t.slot.files['02'] = {}));
    go();
    expect(await poll).toBe('same');
    t.pause();
    await t.root([]);
    expect(t.said).toEqual([]);
  });

  it('is pulled, not another one, when it goes during the look', async () => {
    const t = plain(a());
    await t.root([]);
    t.pause();
    const keys = (t.slot as { files: Files }).files;
    t.slot.before = async () => void Object.defineProperty(t.slot, 'files', { get: () => { throw new DOMException('weg', 'NotFoundError'); }, configurable: true });
    await expect(t.root([])).rejects.toMatchObject({ name: 'NotFoundError' });
    expect(t.said).toEqual([]);
    Object.defineProperty(t.slot, 'files', { value: keys, writable: true, configurable: true });
    t.slot.before = async () => undefined;
    await t.root([]);
  });
});

describe('two tabs on one card', () => {
  it('says so in the second one while the first one writes, and lets it write afterwards', async () => {
    const browser = locks();
    const one = new CardLock('sd', browser), two = new CardLock('sd', browser);
    let busy = true;
    one.busy = () => busy;
    await one.during(async () => undefined);
    await expect(two.during(async () => 'zu früh')).rejects.toThrow(OTHER_TAB);
    busy = false;
    expect(await two.during(async () => 'jetzt')).toBe('jetzt');
  }, 20_000);

  it('does not wait for a tab with another card', async () => {
    const browser = locks();
    const one = new CardLock('sd', browser), two = new CardLock('stick', browser);
    one.busy = () => true;
    await one.during(async () => undefined);
    expect(await two.during(async () => 'da')).toBe('da');
    one.busy = () => false;
  });
});
