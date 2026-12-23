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
