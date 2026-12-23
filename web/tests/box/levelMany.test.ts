/** "Lautstärke anpassen" for many folders in one run (src/features/box/levelMany.ts), on real MP3s in memory. */
import { describe, expect, it } from 'vitest';
import { albumLoudness, analyzeAudio, buildSmallId3, createBrowserAudioBackend, fileSource, GAIN_STEP_DB, TARGET_LUFS } from '../../src/core/audio';
import type { CatalogFolder } from '../../src/core/tonuino/catalog';
import { levelFolders, type LevelManyOptions, type LevelManyProgress } from '../../src/features/box/levelMany';
import { memDir, type MemTree } from '../../src/platform/memory';
import type { Dir } from '../../src/platform/types';
import { WrapDir } from '../tonuino/dirwrap';
import { fakeWebCodecs } from '../audio/containers';
import { workers } from '../audio/fakeWorkers';
import { SR } from '../audio/fixtures';
import { concat, encodeMp3, synth } from '../audio/helpers';

const audio = createBrowserAudioBackend({ createWorker: workers({ webCodecs: fakeWebCodecs() }).create });
const SLOW = { timeout: 60_000 };
const tone = (amp: number, freq = 440, tags?: Parameters<typeof buildSmallId3>[0]) => {
  const mp3 = encodeMp3([synth(SR, [{ sec: 3, freq, amp }])], SR, 128);
  return tags ? concat([buildSmallId3(tags), mp3]) : mp3;
};
/** Amplitude of a tone that plays at the target; `db` from it. */
const AT = 0.2;
const level = async (d: Dir, folder: string, ...files: string[]) => albumLoudness(await Promise.all(files.map(async (f) => analyzeAudio(fileSource(new Blob([(await (await d.dir(folder)).read(f)) as BlobPart]), f)))));

function setup(tree: MemTree, entries: Record<string, Partial<CatalogFolder>> = {}, wrap: (d: Dir) => Dir = (d) => d) {
  const card = memDir(tree, 'SD');
  const log: string[] = [];
  const root = new WrapDir(wrap(card), log);
  const seen: LevelManyProgress[] = [];
  const after: number[] = [];
  const ctl = new AbortController();
  const opts: LevelManyOptions = {
    audio, boostQuietMp3: true, bitrateKbps: 128, signal: ctl.signal,
    folder: (n) => {
      const name = String(n).padStart(2, '0');
      const t = tree[name] as MemTree | undefined;
      return t && { name, files: Object.keys(t).sort(), entry: entries[name] as CatalogFolder };
    },
    onCard: (_n, work) => work(root),
    afterWrite: async (n) => void after.push(n),
    onProgress: (p) => seen.push(p),
  };
  return { card, log, seen, after, ctl, opts };
}

describe('many folders to one loudness', SLOW, () => {
  it('changes only what does not fit, keeps an album together and a folder quieter on purpose', async () => {
    const one = await level(memDir({ '01': { '001.mp3': tone(AT) } }), '01', '001.mp3');
    const at = AT * 10 ** ((TARGET_LUFS - one) / 20);
    const by = (db: number) => at * 10 ** (db / 20);
    const t = setup(
      {
        '01': { '001.mp3': tone(by(-9)), '002.mp3': tone(by(-5), 660) }, // a quiet album
        '02': { '001.mp3': tone(at), '002.mp3': tone(by(0.5)) }, // fits
        '03': { '001.mp3': tone(by(-6), 440, { title: 'a', artist: 'Anna', album: 'Winter' }), '002.mp3': tone(at, 550, { title: 'b', artist: 'Ben', album: 'Winter' }), '003.mp3': tone(by(6), 660, { title: 'c', artist: 'Cora', album: 'Winter' }) },
        '04': { '001.mp3': tone(at) }, // set quieter for the night
      },
      { '03': { kind: 'musik' }, '04': { levelOffsetDb: -8 } },
    );
    const before = await level(t.card, '01', '001.mp3') - (await level(t.card, '01', '002.mp3'));
    const r = await levelFolders([1, 2, 3, 4, 9], t.opts);
    expect(r.stopped).toBe(false);
    expect(r.folders.map((f) => f.outcome)).toEqual(['changed', 'already', 'changed', 'changed', 'gone']);
    // Files that fit are not even written again.
    expect(t.log).toEqual(['01/001.mp3', '01/002.mp3', '03/001.mp3', '03/003.mp3', '04/001.mp3']);
    expect(t.after).toEqual([1, 3, 4]);
    expect(r.folders.every((f) => f.converted === 0)).toBe(true);
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(GAIN_STEP_DB / 2 + 0.3);
    near(await level(t.card, '01', '001.mp3', '002.mp3'), TARGET_LUFS);
    near((await level(t.card, '01', '001.mp3')) - (await level(t.card, '01', '002.mp3')), before);
    for (const f of ['001.mp3', '002.mp3', '003.mp3']) near(await level(t.card, '03', f), TARGET_LUFS);
    near(await level(t.card, '04', '001.mp3'), TARGET_LUFS - 8);
    expect(t.seen.at(-1)).toMatchObject({ done: 3, total: 5, folder: 4, step: 'write', fraction: 1 });
    // Once more: nothing left to do, nothing written.
    t.log.length = 0;
    expect((await levelFolders([1, 2, 3, 4], t.opts)).folders.map((f) => f.outcome)).toEqual(['already', 'already', 'already', 'already']);
    expect(t.log).toEqual([]);
  });

  it('stopped while a folder is written: that folder is finished, the next is not touched', async () => {
    const t = setup({ '01': { '001.mp3': tone(0.03), '002.mp3': tone(0.03, 550), '003.mp3': tone(0.03, 660) }, '02': { '001.mp3': tone(0.03) } });
    const onCard = t.opts.onCard;
    t.opts.onCard = (n, work) => onCard(n, (root) => work(new WrapDir(root, [], { onWrite: () => t.ctl.abort() })));
    const r = await levelFolders([1, 2], t.opts);
    expect(r.stopped).toBe(true);
    expect(r.folders.map((f) => [f.number, f.outcome, f.run.written.length])).toEqual([[1, 'changed', 3]]);
    expect(t.log).toEqual(['01/001.mp3', '01/002.mp3', '01/003.mp3']);
  });

  it('stopped while measuring: nothing is written', async () => {
    const t = setup({ '01': { '001.mp3': tone(0.03) }, '02': { '001.mp3': tone(0.03) } });
    t.opts.onProgress = (p) => p.folder === 2 && t.ctl.abort();
    const r = await levelFolders([1, 2], t.opts);
    expect(r.stopped).toBe(true);
    expect(r.folders.map((f) => f.number)).toEqual([1]);
    expect(t.log).toEqual(['01/001.mp3']);
  });

  it('a write that fails ends the run, says where, and the old file stays', async () => {
    const t = setup({ '01': { '001.mp3': tone(0.03), '002.mp3': tone(0.03, 550) }, '02': { '001.mp3': tone(0.03) } });
    const old = await (await t.card.dir('01')).read('002.mp3');
    const onCard = t.opts.onCard;
    t.opts.onCard = (n, work) => onCard(n, (root) => work(new WrapDir(root, [], { onWrite: (p) => { if (p === '01/002.mp3') throw new Error('Die SD-Karte ist voll.'); } })));
    const r = await levelFolders([1, 2], t.opts);
    expect(r).toMatchObject({ stopped: true, folders: [{ number: 1, outcome: 'failed', error: 'Die SD-Karte ist voll.' }] });
    expect(r.folders[0].run.written.map((w) => w.file)).toEqual(['001.mp3']);
    expect(t.after).toEqual([1]);
    expect(await (await t.card.dir('01')).read('002.mp3')).toEqual(old);
  });

  it('names what could not be read, and what only converting would help', async () => {
    const clicky = encodeMp3([synth(SR, [{ sec: 3, freq: 440, amp: 0.03 }, { sec: 0.05, freq: 1000, amp: 0.98 }])], SR, 128);
    const t = setup({ '01': { '001.mp3': new Uint8Array(5000) }, '02': { '001.mp3': clicky } });
    t.opts.boostQuietMp3 = false;
    const r = await levelFolders([1, 2], t.opts);
    expect(r.folders).toMatchObject([{ outcome: 'silent', unread: ['001.mp3'] }, { outcome: 'quiet' }]);
    expect(t.log).toEqual([]);
  });
});
