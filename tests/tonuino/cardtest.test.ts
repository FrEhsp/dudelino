import { describe, expect, it } from 'vitest';
import { todoGroups } from '../../src/core/tonuino/todo';
import { checkTest, fillBlock, isCardFull, judgeTest, lookAtCard, printedSize, removeTestFiles, TEST_RESERVE, testBytes, TestCardGone, testFileName, whichCard, writeTest, writtenBytes, type TestPiece } from '../../src/core/tonuino/cardtest';
import { checkHealth } from '../../src/core/tonuino/health';
import { belongsInFullPackage } from '../../src/core/tonuino/package';
import { leftOut, planBackup, planRestore } from '../../src/core/tonuino/rebuild';
import { executePlan, isAutoFixable, planFix } from '../../src/core/tonuino/repair';
import { scanSd } from '../../src/core/tonuino/sd';
import { wholeCard } from '../../src/core/tonuino/workcopy';
import { memDir, memTreeNames } from '../../src/platform/memory';
import { BadCard } from '../helpers/badcard';

const MB = 1024 * 1024;
const text = (s: string) => new TextEncoder().encode(s);
/** A card with one title on it, as a box has it. */
async function withMusic(c: BadCard) {
  const root = c.root();
  await (await root.dir('01', { create: true })).write('001.mp3', new Uint8Array(2 * MB).fill(7));
  await root.write('tonuino-studio.json', text(JSON.stringify({ id: 'box-1' })));
  c.settle();
  return root;
}

describe('the test data', () => {
  it('differs from block to block and from test to test, and says in every sector where it belongs', () => {
    const a = new Uint32Array(MB / 4), b = new Uint32Array(MB / 4), c = new Uint32Array(MB / 4);
    fillBlock(a, 5, 0); fillBlock(b, 5, 1); fillBlock(c, 6, 0);
    expect(a[100]).not.toBe(b[100]);
    expect(a[100]).not.toBe(c[100]);
    expect([a[1], a[2], a[128 + 2], b[2]]).toEqual([5, 0, 1, 2048]);
    fillBlock(b, 5, 0);
    expect(b).toEqual(a);
  });

  it('takes the free space less a reserve, or a fixed part of it', () => {
    expect(testBytes('full', 2000 * MB)).toBe(2000 * MB - TEST_RESERVE);
    expect(testBytes('quick', 2000 * MB)).toBe(1024 * MB);
    expect(testBytes('quick', 300 * MB)).toBe(300 * MB - TEST_RESERVE);
    expect(testBytes('full', 10 * MB)).toBe(0);
    expect(testBytes('full', undefined)).toBeUndefined();
    expect(testBytes('quick', undefined)).toBe(1024 * MB);
  });
});

describe('a good card', () => {
  it('keeps everything, and only the test files are ever written and deleted', async () => {
    const c = new BadCard({ says: 40 * MB });
    const root = await withMusic(c);
    const before = await memTreeNames(root);
    const run = await writeTest(root, { mode: 'quick', bytes: 9 * MB, fileBytes: 4 * MB });
    expect(run.sizes).toEqual([4 * MB, 4 * MB, 1 * MB]);
    c.takeOut(); c.putIn();
    expect(await whichCard(c.root(), run)).toBe('test');
    const seen: number[] = [];
    const pieces = await checkTest(c.root(), run, { onProgress: (n) => seen.push(n) });
    expect(judgeTest(pieces, { mode: 'quick' })).toEqual({ kind: 'fine', bytes: 9 * MB });
    expect(seen.at(-1)).toBe(9 * MB);
    expect(await removeTestFiles(c.root(), run.dir)).toBe(true);
    expect(await memTreeNames(c.root())).toEqual(before);
    expect(c.removed.every((n) => n.startsWith('dudelino-test'))).toBe(true);
  });

  it('is filled until it is full where nobody knows how much is free, and room is left', async () => {
    const c = new BadCard({ says: 100 * MB });
    const root = await withMusic(c);
    const run = await writeTest(root, { mode: 'full', bytes: undefined, fileBytes: 8 * MB });
    // 12 files of 8 MB fit beside the music; 7 go again for the 50 MB that stay free.
    expect(writtenBytes(run)).toBe(5 * 8 * MB);
    expect((await (await root.dir(run.dir)).list()).length).toBe(6);
    expect(judgeTest(await checkTest(root, run), { mode: 'full' }).kind).toBe('fine');
  });

  it('a card without room says so, and nothing is left', async () => {
    const c = new BadCard({ says: 3 * MB });
    const e = await writeTest(c.root(), { mode: 'quick', bytes: 8 * MB, fileBytes: 4 * MB }).catch((x) => x);
    expect(isCardFull(e)).toBe(true);
    expect(isCardFull(new Error('0001.bin schreiben: Die SD-Karte ist voll.'))).toBe(true);
    expect(isCardFull(new Error('Eingabe-/Ausgabefehler'))).toBe(false);
  });
});

describe('fake cards', () => {
  it('begins again from the front: the real size comes from how far the data is off', async () => {
    const c = new BadCard({ says: 160 * MB, real: 48 * MB, beyond: 'wraps' });
    const root = await withMusic(c);
    const run = await writeTest(root, { mode: 'full', bytes: 100 * MB, fileBytes: 4 * MB });
    const v = judgeTest(await checkTest(root, run), { mode: 'full', usedBytes: 3 * MB, totalBytes: 160 * MB });
    expect(v).toMatchObject({ kind: 'small', over: true });
    expect((v as { holds: number }).holds / MB).toBeCloseTo(48, 0);
  }, 30_000);

  it('more than once around, too', async () => {
    const c = new BadCard({ says: 400 * MB, real: 24 * MB, beyond: 'wraps' });
    const run = await writeTest(c.root(), { mode: 'full', bytes: 100 * MB, fileBytes: 4 * MB });
    const v = judgeTest(await checkTest(c.root(), run), { mode: 'full', usedBytes: 0, totalBytes: 400 * MB });
    expect(v).toMatchObject({ kind: 'small', over: true });
    expect((v as { holds: number }).holds / MB).toBeCloseTo(24, 0);
  }, 30_000);

  it('loses what goes beyond: as much as was kept before', async () => {
    const c = new BadCard({ says: 200 * MB, real: 48 * MB, beyond: 'lost' });
    const root = await withMusic(c);
    const run = await writeTest(root, { mode: 'full', bytes: 140 * MB, fileBytes: 4 * MB });
    const v = judgeTest(await checkTest(root, run), { mode: 'full', usedBytes: 2 * MB, totalBytes: 200 * MB });
    expect(v).toMatchObject({ kind: 'small', over: false });
    expect((v as { holds: number }).holds / MB).toBeCloseTo(48, -1);
  }, 30_000);

  it('the quick test does not say how much a card holds when it only stopped keeping', () => {
    const pieces: TestPiece[] = [{ bytes: 300 * MB, state: 'right', places: 300 }, { bytes: 724 * MB, state: 'wrong', places: 724 }];
    expect(judgeTest(pieces, { mode: 'quick', totalBytes: 64e9 })).toEqual({ kind: 'forgets', kept: 300 * MB, bytes: 1024 * MB, missing: false });
    expect(judgeTest(pieces, { mode: 'full', totalBytes: 64e9 })).toEqual({ kind: 'small', holds: 300 * MB, over: false });
    // Nearly as much as it says is no fake.
    expect(judgeTest(pieces, { mode: 'full', usedBytes: 700 * MB, totalBytes: 1025 * MB }).kind).toBe('forgets');
  });

  it('a single place with data of another one is no proof of a smaller card', () => {
    const pieces: TestPiece[] = [{ bytes: 500 * MB, state: 'right', places: 500 }, { bytes: MB, state: 'wrong', shift: 64 * MB, places: 1 }, { bytes: 500 * MB, state: 'right', places: 500 }];
    expect(judgeTest(pieces, { mode: 'full' })).toEqual({ kind: 'errors', wrong: 1, unread: 0 });
    // Less than what came back right cannot be all it holds.
    pieces[1] = { bytes: 20 * MB, state: 'wrong', shift: 64 * MB, places: 20 };
    expect(judgeTest(pieces, { mode: 'full' }).kind).toBe('errors');
  });
});

describe('dying cards', () => {
  it('everything as before once it was out', async () => {
    const c = new BadCard({ says: 40 * MB, forgets: true });
    const root = await withMusic(c);
    const run = await writeTest(root, { mode: 'quick', bytes: 8 * MB, fileBytes: 4 * MB });
    expect(await whichCard(root, run)).toBe('test');
    c.takeOut(); c.putIn();
    expect(await whichCard(c.root(), run)).toBe('same');
    expect(judgeTest(await checkTest(c.root(), run), { mode: 'quick' })).toEqual({ kind: 'forgets', kept: 0, bytes: 8 * MB, missing: true });
    expect(await removeTestFiles(c.root(), run.dir).catch(() => false)).toBe(false);
  });

  it('single wrong and unreadable places', async () => {
    const c = new BadCard({ says: 60 * MB, unreadable: (at) => at >= 20 * MB && at < 20 * MB + 512 });
    const root = await withMusic(c);
    const run = await writeTest(root, { mode: 'quick', bytes: 24 * MB, fileBytes: 8 * MB });
    c.spoil(run.dir, '0001.bin', 5 * MB + 3);
    expect(judgeTest(await checkTest(root, run), { mode: 'quick' })).toEqual({ kind: 'errors', wrong: 1, unread: 1 });
  });

  it('a card nothing can be read from is not tried a thousand times', async () => {
    let asked = 0;
    const c = new BadCard({ says: 300 * MB, unreadable: (at) => at > MB && ++asked > 0 });
    const run = await writeTest(c.root(), { mode: 'full', bytes: 200 * MB, fileBytes: 4 * MB });
    const pieces = await checkTest(c.root(), run);
    expect(asked).toBeLessThan(28);
    expect(pieces.reduce((n, p) => n + p.bytes, 0)).toBe(200 * MB);
    expect(judgeTest(pieces, { mode: 'full' }).kind).toBe('errors');
  }, 30_000);

  it('a pulled card is no broken card', async () => {
    const c = new BadCard({ says: 40 * MB });
    const run = await writeTest(c.root(), { mode: 'quick', bytes: 8 * MB, fileBytes: 4 * MB });
    await expect(checkTest(c.root(), run, { onProgress: () => (c.present = false) })).rejects.toBeInstanceOf(TestCardGone);
    await expect(checkTest(c.root(), run)).rejects.toBeInstanceOf(TestCardGone);
  });

  it('stops when told to', async () => {
    const c = new BadCard({ says: 40 * MB });
    const ctrl = new AbortController();
    await expect(writeTest(c.root(), { mode: 'quick', bytes: 16 * MB, fileBytes: 4 * MB, signal: ctrl.signal, onProgress: () => ctrl.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    const run = await writeTest(c.root(), { mode: 'quick', bytes: 4 * MB, fileBytes: 4 * MB });
    await expect(checkTest(c.root(), run, { signal: ctrl.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('which card came back', () => {
  it('tells another one by its list, else by its names', async () => {
    const a = memDir({ 'tonuino-studio.json': '{"id":"a"}', '01': { '001.mp3': 10 } });
    const run = { id: 1, dir: 'dudelino-test', card: await lookAtCard(a) };
    expect(await whichCard(a, run)).toBe('same');
    expect(await whichCard(memDir({ 'tonuino-studio.json': '{"id":"b"}', '01': { '001.mp3': 10 } }), run)).toBe('other');
    const plain = { id: 1, dir: 'dudelino-test', card: await lookAtCard(memDir({ '01': {}, mp3: {} })) };
    expect(await whichCard(memDir({ MP3: {}, '01': {}, '.Trashes': {} }), plain)).toBe('same');
    expect(await whichCard(memDir({ '01': {}, '02': {}, mp3: {} }), plain)).toBe('other');
    // Every new card is empty.
    expect(await whichCard(memDir({}), { ...plain, card: { names: [] } })).toBe('other');
  });

  it('does not take the files of an earlier test for these', async () => {
    const c = new BadCard({ says: 40 * MB });
    const old = await writeTest(c.root(), { mode: 'quick', bytes: 4 * MB, fileBytes: 4 * MB, id: 7 });
    expect(await whichCard(c.root(), { ...old, id: 8 })).not.toBe('test');
  });
});

describe('what a test left behind', () => {
  async function left(extra = {}) {
    const root = memDir({ '01': { '001.mp3': new Uint8Array(2000).fill(1) }, mp3: {}, ...extra });
    const run = await writeTest(root, { mode: 'quick', bytes: 2 * MB, fileBytes: MB });
    return { root, run };
  }

  it('is known as its own, and goes with one repair', async () => {
    const { root } = await left();
    const scan = await scanSd(root);
    expect(scan.testDirs).toEqual([{ name: 'dudelino-test', files: ['0001.bin', '0002.bin', 'dudelino-test.json'], bytes: 2 * MB, others: 0 }]);
    expect(scan.rootOthers).toEqual([]);
    const report = checkHealth(scan, { profile: 'tng' });
    const issue = report.issues.find((i) => i.id === 'test-files')!;
    expect(todoGroups([], report).filter((g) => g.severity === 'warning')).toMatchObject([{ kind: 'test-files', title: 'Testdateien liegen noch auf der SD-Karte', items: [{ issue }] }]);
    expect(issue).toMatchObject({ severity: 'warning', fixLabel: 'Testdateien löschen' });
    expect(issue.detail).toContain('belegen 2 MB');
    expect(isAutoFixable(issue)).toBe(true);
    expect(report.issues.some((i) => i.id === 'root-others')).toBe(false);
    const plan = planFix(scan, issue.fix!);
    expect((await executePlan(root, plan)).skipped).toEqual([]);
    expect(Object.keys((await memTreeNames(root)) as object)).toEqual(['01', 'mp3']);
    expect((await scanSd(root)).testDirs).toBeUndefined();
  });

  it('is in no backup, no working copy and no Paket, and is not named as left out', async () => {
    const { root } = await left();
    const scan = await scanSd(root);
    expect(planBackup(scan).map((e) => e.dir)).toEqual(['01']);
    expect(leftOut(scan)).toEqual([]);
    expect((await wholeCard(root, [])).some((e) => /test/.test(e.dir))).toBe(false);
    const file = (name: string) => ({ kind: 'file' as const, name, blob: new Blob(['x']), modified: 0 });
    const folder = (children: object[]) => ({ kind: 'directory' as const, name: 'dudelino-test', children }) as never;
    expect(belongsInFullPackage(folder([file('0001.bin'), file('dudelino-test.json')]))).toBe(false);
    expect(belongsInFullPackage(folder([file('Notizen.txt')]))).toBe(true);
  });

  it('a folder of that name that is not ours is left alone, and the test takes another name', async () => {
    const mine = { 'Notizen.txt': 'wichtig', '0001.bin': 'auch wichtig' };
    const { root, run } = await left({ 'dudelino-test': mine });
    expect(run.dir).toBe('dudelino-test-2');
    const scan = await scanSd(root);
    expect(scan.rootOthers.map((e) => e.name)).toEqual(['dudelino-test']);
    expect(scan.testDirs!.map((d) => d.name)).toEqual(['dudelino-test-2']);
    expect(await removeTestFiles(root, 'dudelino-test')).toBe(false);
    expect(await removeTestFiles(root, '01')).toBe(false);
    await removeTestFiles(root, run.dir);
    expect(await memTreeNames(root)).toEqual({ '01': { '001.mp3': 2000 }, mp3: {}, 'dudelino-test': { 'Notizen.txt': 7, '0001.bin': 12 } });
  });

  it('what somebody put into our folder stays', async () => {
    const { root, run } = await left();
    await (await root.dir(run.dir)).write('Urlaub.jpg', text('bild'));
    expect((await scanSd(root)).testDirs![0].others).toBe(1);
    expect(await removeTestFiles(root, run.dir)).toBe(false);
    expect(await memTreeNames(await root.dir(run.dir))).toEqual({ 'Urlaub.jpg': 4 });
  });

  it('without its marker the files themselves tell', async () => {
    const { root, run } = await left();
    await (await root.dir(run.dir)).remove('dudelino-test.json');
    await (await root.dir(run.dir)).write('0009.bin', text('nicht von uns'));
    expect((await scanSd(root)).testDirs![0]).toMatchObject({ files: ['0001.bin', '0002.bin'], others: 1 });
    await removeTestFiles(root, run.dir);
    expect(Object.keys((await memTreeNames(await root.dir(run.dir))) as object)).toEqual(['0009.bin']);
  });

  it('a new test clears the leftovers of the one before', async () => {
    const { root } = await left();
    const run = await writeTest(root, { mode: 'quick', bytes: MB, fileBytes: MB });
    expect(run.dir).toBe('dudelino-test');
    expect((await scanSd(root)).testDirs![0].files).toEqual(['0001.bin', 'dudelino-test.json']);
  });

  it('does not stand in the way of a restore onto an empty card', async () => {
    const root = memDir({});
    await writeTest(root, { mode: 'quick', bytes: MB, fileBytes: MB });
    const scan = await scanSd(root);
    expect(scan.kind).toBe('empty');
    const manifest = { app: 'tonuino-studio', kind: 'sicherung', format: 1, boxName: '', createdAt: 0, updatedAt: 0, complete: true, planned: { files: 1, bytes: 1 }, files: [{ path: '01/001.mp3', size: 1, crc32: 1 }] } as never;
    expect(planRestore(manifest, scan).ok).toBe(true);
  });
});

it('the size a card is sold with', () => {
  expect([62.5e9, 31.9e9, 7.9e9, 127.8e9, 59.5 * 1024 ** 3].map(printedSize)).toEqual([64, 32, 8, 128, 64]);
  expect(printedSize(undefined)).toBeUndefined();
  expect(printedSize(45e9)).toBeUndefined();
});

it('file names stay in order beyond a thousand', () => {
  expect([0, 998, 9999].map(testFileName)).toEqual(['0001.bin', '0999.bin', '10000.bin']);
});
