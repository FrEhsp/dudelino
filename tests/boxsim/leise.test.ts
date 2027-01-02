/**
 * A quiet album on its way to the box: its MP3s are raised without
 * converting them (mp3limit.ts), a WAV of the same album is converted. The
 * files go onto a FAT32 image, fsck.fat and mpg123 look at them, and the box
 * with the real TNG firmware plays the folder to its end.
 *
 *   npm run test:boxsim -- leise      also needs mtools, dosfstools and mpg123
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createBrowserAudioBackend, encodeWav16, fileSource } from '../../src/core/audio';
import type { AlbumDraft, DraftTrack } from '../../src/core/library/grouping';
import { prepareAlbum } from '../../src/features/add/process';
import { workers } from '../audio/fakeWorkers';
import { monoMp3, SR } from '../audio/fixtures';
import { blobBytes, encodeMp3, synth } from '../audio/helpers';
import { has, scratch } from '../labor/labor';
import { readFile } from '../labor/sd/fat';
import { SimCard } from '../labor/sd/simcard';
import { BoxSim, canSimulate } from './boxsim';

const tools = has('mformat', ['--version']) && has('fsck.fat', ['--help']) && has('mpg123', ['--version']);
if (canSimulate && !tools) console.log('boxsim: leise übersprungen (mtools, dosfstools oder mpg123 fehlen)');

/** Quiet, with one loud place in the middle. */
const sound = (sec: number) => synth(SR, [{ sec, freq: 440, amp: 0.08 }, { sec: 0.01, freq: 1000, amp: 0.95 }, { sec, freq: 440, amp: 0.08 }]);

describe.skipIf(!canSimulate || !tools)('Leises Album: lauter auf die SD-Karte, die Box spielt es', () => {
  let tmp: { dir: string; drop: () => void };
  let c: SimCard;
  let sim: BoxSim | undefined;
  beforeAll(() => {
    tmp = scratch('leise');
    const image = join(tmp.dir, 'karte.img');
    SimCard.format(image, { mib: 64, label: 'TONUINO' });
    c = new SimCard({ image, mountPath: '/media/ben/TONUINO' });
    for (const n of ['0262', '0300', '0400']) c.put(`mp3/${n}.mp3`, monoMp3());
    c.put('advert/0001.mp3', monoMp3());
  });
  afterEach(async () => {
    await sim?.stop();
    sim = undefined;
  });
  afterAll(() => {
    c?.dispose();
    tmp?.drop();
  });

  it('spielt angehobene und umgewandelte Titel der Reihe nach', async () => {
    const files: [string, Uint8Array][] = [['01.mp3', encodeMp3([sound(3)], SR, 64)], ['02.mp3', encodeMp3([sound(2), sound(2)], SR, 128)], ['03.wav', encodeWav16([sound(2)], SR)]];
    const tracks = files.map(([name, b]) => ({ source: fileSource(new Blob([b as BlobPart]), name), title: name, info: { codec: name.endsWith('.mp3') ? 'mp3' : 'pcm', durationSec: 5, channels: 1 } }) as unknown as DraftTrack);
    const album = { title: 'Leise', artist: 'Eva', kind: 'hoerspiel', tracks, split: 'none', splitMinutes: 10 } as unknown as AlbumDraft;
    const signal = new AbortController().signal;
    const audio = createBrowserAudioBackend({ createWorker: workers().create });
    const prepared = await prepareAlbum(album, { audio, normalizeLoudness: true, boostQuietMp3: true, stripTags: true, bitrateKbps: 128, signal });
    expect(prepared.jobs.map((j) => j.work)).toEqual(['adjust', 'adjust', 'convert']);
    const lines: string[] = [];
    for (const [i, job] of prepared.jobs.entries()) {
      const path = `01/00${i + 1}.mp3`;
      c.put(path, await blobBytes(await job.produce(() => undefined, signal)));
      // Another decoder: no complaints, and as long as before.
      const f = join(tmp.dir, 'hoeren.mp3');
      writeFileSync(f, readFile(c.image, path));
      const r = spawnSync('mpg123', ['-q', '-s', '-r', '44100', '--stereo', f], { maxBuffer: 64 << 20 });
      expect(r.status).toBe(0);
      expect(r.stderr.toString()).toBe('');
      const sec = r.stdout.length / 4 / 44100;
      expect(Math.abs(sec - (i === 0 ? 6.05 : 4.05))).toBeLessThan(0.1);
      lines.push(`1 ${i + 1} ${sec.toFixed(2)} 0`);
    }
    prepared.close();
    expect(c.fsck()).toBe('');
    const list = join(tmp.dir, 'titel.txt');
    writeFileSync(list, `${lines.join('\n')}\n`);
    const s = (sim = BoxSim.start({ build: 'classic-3', args: ['--reqa-answers', '--tracks', list] }));
    await s.until('enter Idle', 60);
    await s.do('wait 1');
    const from = s.events.length;
    await s.do('card classic uid=c0ffee01 tonuino=1,2');
    await s.do('wait 40');
    const mp3 = s.events.slice(from).filter((e) => e.tag === 'mp3');
    expect(mp3.map((e) => /^play (\d\d\/\d\d\d)/.exec(e.text)?.[1]).filter(Boolean)).toEqual(['01/001', '01/002', '01/003']);
    expect(mp3.some((e) => /error/i.test(e.text)), s.dump(40)).toBe(false);
  });
});
