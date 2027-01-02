/** „SD-Karte testen“ on the open card: out and in again, another card, a pulled one, and what the rest of the app sees meanwhile. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boot, card, closeCard, volumes } from '../../src/app/state';
import { writeGuard } from '../../src/app/writeguard';
import { newCatalog } from '../../src/core/tonuino/catalog';
import { canTestCard, CardTest, cardTestLimits, offerOf } from '../../src/features/box/cardtestRun';
import { resultText, stepText } from '../../src/features/box/cardtestTexts';
import type { Dir, Platform, Volume } from '../../src/platform/types';
import { BadCard } from '../helpers/badcard';

const MB = 1024 * 1024;
cardTestLimits.quick = 8 * MB;
cardTestLimits.fileBytes = 4 * MB;

let say: (list: Volume[]) => void = () => undefined;
let now: Volume[] = [];
const tell = (...list: Volume[]) => say((now = list));
const drive = (c: BadCard, id = '/media/SD', canEject = true): Volume => ({ id, label: id, root: c.root(), canEject, info: { removable: true, fsType: 'vfat', totalBytes: c.opts.says, freeBytes: c.free } });
const platform = (eject: (v: Volume) => Promise<void>): Platform => ({
  kind: 'desktop', os: 'linux',
  volumes: {
    subscribe: (cb: (v: Volume[]) => void) => { say = cb; cb(now); return () => undefined; },
    info: async (v: Volume) => v.info,
    eject,
  },
}) as unknown as Platform;

async function music(c: BadCard, id = 'box-1'): Promise<Dir> {
  const root = c.root();
  await (await root.dir('01', { create: true })).write('001.mp3', new Uint8Array(1000).fill(7));
  if (id) await root.write('tonuino-studio.json', new TextEncoder().encode(JSON.stringify({ ...newCatalog('Box', 'tng'), id })));
  c.settle();
  return root;
}
const until = (f: () => boolean) => vi.waitFor(() => { if (!f()) throw new Error(`noch nicht ${card.value?.status} ${card.value?.error}`); }, { timeout: 4000, interval: 5 });

async function open(c: BadCard, eject = async (_v: Volume) => { c.takeOut(); tell(); }) {
  now = [drive(c)];
  boot(platform(eject));
  await until(() => card.value?.status === 'ready');
  return new CardTest({ lookMs: 10 });
}
const step = (t: CardTest) => t.state.value.step;
const names = async (c: BadCard) => (await c.root().list()).map((e) => e.name);

describe('the run of a card test', () => {
  afterEach(() => { closeCard(); now = []; });

  it('writes, ejects, waits for the card, compares and tidies up', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    const t = await open(c);
    expect(t.start('quick')).toBe(true);
    expect(t.start('quick')).toBe(false);
    expect(writeGuard.running.value).toEqual(['test']);
    await until(() => step(t) === 'in');
    expect(card.value).toBeNull();
    // Another drive that was not there is another card; another card job still cannot begin.
    expect(writeGuard.running.value).toEqual(['test']);
    c.putIn();
    tell(drive(c, '/media/SD1'));
    await until(() => step(t) === 'done');
    expect(t.state.value).toMatchObject({ verdict: { kind: 'fine', bytes: 8 * MB }, leftover: false });
    expect(await names(c)).toEqual(['01', 'tonuino-studio.json']);
    await until(() => card.value?.status === 'ready' && !card.value.scan!.testDirs);
    await until(() => !writeGuard.running.value.length);
  });

  it('another card is said, not read and not written; the right one goes on', async () => {
    const c = new BadCard({ says: 100 * MB }), other = new BadCard({ says: 100 * MB });
    await music(c);
    await music(other, 'box-2');
    const t = await open(c);
    t.start('quick');
    await until(() => step(t) === 'in');
    tell(drive(other));
    await until(() => step(t) === 'other');
    expect(stepText(t.state.value).title).toBe('Ist das die richtige SD-Karte?');
    tell();
    await until(() => step(t) === 'in');
    c.putIn();
    tell(drive(c));
    await until(() => step(t) === 'done');
    expect(other.removed).toEqual([]);
    expect(await names(other)).toEqual(['01', 'tonuino-studio.json']);
  });

  it('a card that forgot everything has the same list, and is asked for: a copy of it has that, too', async () => {
    const c = new BadCard({ says: 100 * MB, forgets: true });
    await music(c);
    const t = await open(c);
    t.start('quick');
    await until(() => step(t) === 'in');
    c.putIn();
    tell(drive(c));
    await until(() => step(t) === 'other');
    expect(t.state.value).toEqual({ step: 'other', missing: true });
    expect(stepText(t.state.value).text).toContain('fehlen die Testdateien');
    t.itIsTheSame();
    await until(() => step(t) === 'done');
    const s = t.state.value as Extract<typeof t.state.value, { step: 'done' }>;
    expect(s).toMatchObject({ verdict: { kind: 'forgets', kept: 0, missing: true }, leftover: false });
    expect(resultText(s)).toMatchObject({ tone: 'error', title: 'Die SD-Karte behält nicht, was darauf geschrieben wird', move: true });
  });

  it('a copy of the tested card is not taken for it', async () => {
    const c = new BadCard({ says: 100 * MB }), copy = new BadCard({ says: 100 * MB });
    await music(c); await music(copy);
    const t = await open(c);
    t.start('quick');
    await until(() => step(t) === 'in');
    tell(drive(copy));
    await until(() => step(t) === 'other');
    tell();
    await until(() => step(t) === 'in');
    c.putIn(); tell(drive(c));
    await until(() => step(t) === 'done');
    expect(t.state.value).toMatchObject({ verdict: { kind: 'fine' }, leftover: false });
    expect(copy.removed).toEqual([]);
  });

  it('„Anhalten“ while checking, the card already pulled or changed: the test files are not said to be gone', async () => {
    for (const swap of [false, true]) {
      const c = new BadCard({ says: 100 * MB }), other = new BadCard({ says: 100 * MB });
      await music(c); await music(other, 'box-2');
      const t = await open(c);
      t.start('quick');
      await until(() => step(t) === 'in');
      let pulled = false;
      const stop = t.state.subscribe((s) => { if (s.step === 'check' && s.done > 0 && !pulled) { pulled = true; c.takeOut(); tell(...(swap ? [drive(other)] : [])); t.stop(); } });
      c.putIn(); tell(drive(c));
      await until(() => step(t) === 'stopped');
      stop();
      expect(t.state.value).toEqual({ step: 'stopped', leftover: true });
      expect(other.removed).toEqual([]);
      closeCard();
    }
  });

  it('broken off before the first file: the empty folder goes, too', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    const t = await open(c);
    const root = card.value!.volume.root, dir = root.dir.bind(root);
    vi.spyOn(root, 'dir').mockImplementation(async (name, o) => { const d = await dir(name, o); if (o?.create && name === 'dudelino-test') t.stop(); return d; });
    t.start('quick');
    await until(() => step(t) === 'stopped');
    expect(t.state.value).toEqual({ step: 'stopped', leftover: false });
    expect(await names(c)).toEqual(['01', 'tonuino-studio.json']);
  });

  it('an empty card that forgot everything needs a word from the user', async () => {
    const c = new BadCard({ says: 100 * MB, forgets: true });
    c.settle();
    const t = await open(c);
    t.start('quick');
    await until(() => step(t) === 'in');
    c.putIn();
    tell(drive(c));
    await until(() => step(t) === 'other');
    t.itIsTheSame();
    await until(() => step(t) === 'done');
    expect(t.state.value).toMatchObject({ verdict: { kind: 'forgets', kept: 0 } });
  });

  it('a card that cannot be ejected by the app has to be taken out by hand', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    const t = await open(c, async () => { throw new Error('belegt'); });
    t.start('quick');
    await until(() => step(t) === 'out');
    expect(t.state.value).toEqual({ step: 'out', ejected: false });
    await new Promise((r) => setTimeout(r, 60));
    // Nothing is read while it never was out.
    expect(step(t)).toBe('out');
    c.takeOut(); tell();
    await until(() => step(t) === 'in');
    c.putIn(); tell(drive(c));
    await until(() => step(t) === 'done');
  });

  it('a card pulled while it is read has to come back, then the reading begins anew', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    const t = await open(c);
    t.start('quick');
    await until(() => step(t) === 'in');
    const stop = t.state.subscribe((s) => { if (s.step === 'check' && s.done > 0 && c.present && !pulled) { pulled = true; c.takeOut(); tell(); } });
    let pulled = false;
    c.putIn(); tell(drive(c));
    await until(() => pulled && step(t) === 'in');
    expect(t.state.value).toEqual({ step: 'in', again: true });
    c.putIn(); tell(drive(c));
    await until(() => step(t) === 'done');
    stop();
    expect(t.state.value).toMatchObject({ verdict: { kind: 'fine' }, leftover: false });
  });

  it('pulled while writing: says so, and the leftovers are found next time', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    const t = await open(c);
    const stop = t.state.subscribe((s) => { if (s.step === 'write' && s.done > 0) { c.present = false; tell(); } });
    t.start('quick');
    await until(() => step(t) === 'failed');
    stop();
    expect(t.state.value).toMatchObject({ why: 'gone', leftover: true });
    expect(writeGuard.running.value).toEqual([]);
    c.putIn(); tell(drive(c));
    await until(() => card.value?.status === 'ready');
    expect(card.value!.scan!.testDirs).toHaveLength(1);
    expect(card.value!.report!.issues.some((i) => i.id === 'test-files')).toBe(true);
  });

  it('„Anhalten“ deletes the test files when the card is in, and says so when it is out', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    const t = await open(c);
    const stop = t.state.subscribe((s) => { if (s.step === 'write' && s.done > 0) t.stop(); });
    t.start('quick');
    await until(() => step(t) === 'stopped');
    stop();
    expect(t.state.value).toEqual({ step: 'stopped', leftover: false });
    expect(await names(c)).toEqual(['01', 'tonuino-studio.json']);
    t.start('quick');
    await until(() => step(t) === 'in');
    t.stop();
    await until(() => step(t) === 'stopped');
    expect(t.state.value).toEqual({ step: 'stopped', leftover: true });
  });

  it('„Anhalten“ while the card still waits to be pulled leaves nothing behind', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    const t = await open(c, async () => { throw new Error('belegt'); });
    t.start('quick');
    await until(() => step(t) === 'out');
    expect(await names(c)).toContain('dudelino-test');
    t.stop();
    await until(() => step(t) === 'stopped');
    expect(t.state.value).toMatchObject({ leftover: false });
    expect(await names(c)).toEqual(['01', 'tonuino-studio.json']);
  });

  it('does not begin while something else writes on the card', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    const t = await open(c);
    const free = writeGuard.hold('tracks');
    expect(t.start('quick')).toBe(false);
    expect(step(t)).toBe('ask');
    free();
    // A selection that only waits is no reason.
    const waits = writeGuard.hold('selection');
    expect(t.start('quick')).toBe(true);
    t.stop();
    await until(() => step(t) === 'stopped');
    waits();
  });

  it('a locked card says that', async () => {
    const c = new BadCard({ says: 100 * MB });
    await music(c);
    now = [drive(c)];
    const root = now[0].root;
    now[0].root = { ...root, dir: async (n, o) => { if (o?.create) throw Object.assign(new Error('Die SD-Karte ist schreibgeschützt.'), { code: 'read-only' }); return root.dir(n, o); } };
    boot(platform(async () => undefined));
    await until(() => card.value?.status === 'ready');
    const t = new CardTest({ lookMs: 10 });
    t.start('quick');
    await until(() => step(t) === 'failed');
    expect(t.state.value).toMatchObject({ why: 'protected', leftover: false });
  });
});

describe('what is offered', () => {
  it('both tests only when they differ, none without room', () => {
    cardTestLimits.quick = 1024 * MB;
    expect(offerOf(60_000 * MB)).toMatchObject({ quick: 1024 * MB, full: 59_950 * MB, tooFull: false });
    expect(offerOf(60_000 * MB).only).toBeUndefined();
    expect(offerOf(1100 * MB)).toMatchObject({ only: 'full', tooFull: false });
    expect(offerOf(52 * MB).tooFull).toBe(true);
    expect(offerOf(undefined)).toEqual({ quick: 1024 * MB, full: undefined, tooFull: false });
    cardTestLimits.quick = 8 * MB;
  });

  it('not for a folder of the computer, nor for a card read once in Firefox', () => {
    const c = new BadCard({ says: MB });
    const s = (v: Partial<Volume>, removable: boolean | undefined = true) => ({ status: 'ready', volume: { ...drive(c), ...v }, info: { removable } }) as never;
    expect(canTestCard(s({}))).toBe(true);
    expect(canTestCard(s({}, false))).toBe(false);
    expect(canTestCard(s({ access: 'snapshot' }))).toBe(false);
    expect(canTestCard(null)).toBe(false);
    void volumes;
  });
});

describe('the result in words', () => {
  const done = (verdict: object, more = {}) => resultText({ step: 'done', verdict, mode: 'full', bytes: 0, totalBytes: 62.5e9, leftover: false, ...more } as never);
  it('says no more than was seen', () => {
    expect(done({ kind: 'small', holds: 7.94e9, over: true }).title).toBe('Die SD-Karte speichert nur etwa 7,9 GB, obwohl sie 64 GB angibt');
    expect(done({ kind: 'small', holds: 7.94e9, over: true }, { totalBytes: undefined }).title).toBe('Die SD-Karte speichert nur etwa 7,9 GB, gibt aber mehr an');
    expect(done({ kind: 'small', holds: 7.94e9, over: false }).lines[0]).toBe('Wahrscheinlich ist sie gefälscht. Was mehr darauf kommt, geht verloren.');
    expect(done({ kind: 'errors', wrong: 1, unread: 2 }).lines[0]).toBe('An 1 Stelle stand etwas anderes als geschrieben. 2 Stellen ließen sich nicht lesen.');
    expect(done({ kind: 'fine', bytes: 1024 ** 3 }, { mode: 'quick' }).lines[0]).toContain('zeigt nur der Test „Ganz“');
    expect(done({ kind: 'fine', bytes: 1024 ** 3 }).lines[0]).toBe('1 GB geschrieben und nach dem Einstecken richtig zurückgelesen.');
    expect(done({ kind: 'forgets', kept: 300 * MB, bytes: 1024 * MB, missing: false }).lines[0]).toBe('Von 1 GB waren nach dem Einstecken nur 300 MB richtig da.');
    expect(done({ kind: 'fine', bytes: MB }, { leftover: true }).lines.at(-1)).toContain('liegen noch Testdateien');
  });
});
