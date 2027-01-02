/**
 * MP3s with a cover in them („Cover in den MP3-Dateien“), all the way: the
 * app's own code writes the covers onto a FAT32 image (tests/labor/sd),
 * fsck.fat and mpg123 look at what lies there, and the box with the real
 * TNG firmware then plays that card. The simulated player takes the files
 * and their real lengths from the image (boxsim --tracks); how a real
 * DFPlayer copes with a picture in front of the sound, only a box can say,
 * so a slow start behind the cover is tried as well.
 *
 *   npm run test:boxsim -- coverdatei      also needs mtools, dosfstools and mpg123
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { boot, card, closeCard } from '../../src/app/state';
import { frontCover, picturesOf, readTags, type PictureToWrite } from '../../src/core/audio/id3';
import { FILE_COVER_BYTES } from '../../src/features/box/fileCover';
import { writeTagChanges } from '../../src/features/box/tagWrite';
import type { Platform } from '../../src/platform/types';
import { lsfMp3, monoMp3, stereoMp3 } from '../audio/fixtures';
import { has, scratch, sleep } from '../labor/labor';
import { listDir, readFile } from '../labor/sd/fat';
import { SimCard, SimReader } from '../labor/sd/simcard';
import { BoxSim, canSimulate } from './boxsim';

(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange ??= { bound: () => undefined };

const tools = has('mformat', ['--version']) && has('fsck.fat', ['--help']) && has('mpg123', ['--version']);
if (canSimulate && !tools) console.log('boxsim: coverdatei übersprungen (mtools, dosfstools oder mpg123 fehlen)');

/** As big as fileCover lets a cover get. */
const COVER: PictureToWrite = { mime: 'image/jpeg', pictureType: 3, description: '', data: new Uint8Array(readFileSync(new URL('../fixtures/bilder/raben.jpg', import.meta.url))) };
const FILES = ['001.mp3', '002.mp3', '003.mp3'];

let tmp: { dir: string; drop: () => void };
let c: SimCard;
let sim: BoxSim | undefined;

/** What another program hears: the sound as samples, and its length. */
function hear(path: string): { pcm: Buffer; sec: number } {
  const f = join(tmp.dir, 'hoeren.mp3');
  writeFileSync(f, readFile(c.image, path));
  // -r and -s: one rate for all, so that the length follows from the bytes.
  const pcm = execFileSync('mpg123', ['-q', '-s', '-r', '44100', '--stereo', f], { maxBuffer: 64 << 20 });
  return { pcm, sec: pcm.length / 4 / 44100 };
}

/** The folders of the image for the simulator. `lag`: how long the player looks for the sound behind a cover. */
async function trackList(lag = 0): Promise<string> {
  const lines: string[] = [];
  for (const d of listDir(c.image, '')) {
    if (!/^\d\d$/.test(d.name)) continue;
    for (const f of listDir(c.image, d.name)) {
      const path = `${d.name}/${f.name}`;
      const data = readFile(c.image, path);
      const r = await readTags({ name: f.name, size: data.length, read: async (at, n) => data.subarray(at, at + n) }, { pictureData: true });
      // A player that does not know pictures looks for the first frame: it has to be the real one.
      expect(data[r.layout.audioStart], `${path}: Ton beginnt gleich hinter den Infos`).toBe(0xff);
      lines.push(`${Number(d.name)} ${Number(f.name.slice(0, 3))} ${hear(path).sec.toFixed(2)} ${picturesOf(r).length ? lag : 0}`);
    }
  }
  const file = join(tmp.dir, 'titel.txt');
  writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}

/** Lays the card for a folder and hears it to its end: what the box played, in order. */
async function listen(folder: number, mode: number, args: string[]): Promise<string[]> {
  const s = (sim = BoxSim.start({ build: 'classic-3', args: ['--reqa-answers', ...args] }));
  await s.until('enter Idle', 60);
  await s.do('wait 1');
  const from = s.events.length;
  await s.do(`card classic uid=c0ffee01 tonuino=${folder},${mode}`);
  await s.do('wait 60');
  const played = s.events.slice(from).filter((e) => e.tag === 'mp3').map((e) => /^play (\d\d\/\d\d\d)/.exec(e.text)?.[1]).filter((x): x is string => !!x);
  expect(s.events.slice(from).some((e) => e.tag === 'mp3' && /error/i.test(e.text)), s.dump(40)).toBe(false);
  await s.stop();
  sim = undefined;
  return played;
}

describe.skipIf(!canSimulate || !tools)('MP3-Dateien mit Cover: SD-Karte und Box', () => {
  beforeAll(() => {
    tmp = scratch('cover');
    const image = join(tmp.dir, 'karte.img');
    SimCard.format(image, { mib: 64, label: 'TONUINO' });
    c = new SimCard({ image, mountPath: '/media/ben/TONUINO' });
    for (const n of ['0262', '0300', '0400']) c.put(`mp3/${n}.mp3`, monoMp3());
    c.put('advert/0001.mp3', monoMp3());
    // Three kinds of sound: mono 12 s, stereo 3 s, 22 kHz 4 s.
    [monoMp3(), stereoMp3(), lsfMp3()].forEach((data, i) => c.put(`01/${FILES[i]}`, data));
    c.put('02/001.mp3', stereoMp3());
  });
  afterEach(async () => {
    await sim?.stop();
    sim = undefined;
    closeCard();
    await sleep(50);
  });
  afterAll(() => {
    c?.dispose();
    tmp?.drop();
  });

  /** Opens the card in the app and changes the covers of folder 01. */
  async function change(cover: PictureToWrite | null): Promise<void> {
    const reader = new SimReader();
    reader.insert(c);
    boot({ os: 'linux', volumes: reader.volumes, capabilities: { sdAutoDetect: true } } as unknown as Platform);
    for (let i = 0; card.value?.status !== 'ready' && i < 500; i++) await sleep(20);
    expect(card.value?.status).toBe('ready');
    const dir = await card.value!.volume.root.dir('01');
    const r = await writeTagChanges(dir, FILES.map((file, i) => ({ file, tags: { title: `Lied ${i + 1}`, artist: 'Eva', track: String(i + 1) }, cover })));
    expect(r.failed).toEqual([]);
    expect(r.skipped).toEqual([]);
    expect(r.written).toHaveLength(FILES.length);
  }

  it('Cover einfügen: Karte heil, Ton gleich, die Box spielt den ganzen Ordner', async () => {
    expect(COVER.data.length).toBeLessThanOrEqual(FILE_COVER_BYTES);
    const before = FILES.map((f) => hear(`01/${f}`));
    expect(await listen(1, 2, ['--tracks', await trackList()])).toEqual(['01/001', '01/002', '01/003']);

    await change(COVER);
    expect(c.fsck()).toBe('');
    // Nothing left over, and the player counts the files of a folder in this order.
    expect(c.names('01')).toEqual(FILES);
    for (const [i, f] of FILES.entries()) {
      const data = readFile(c.image, `01/${f}`);
      const r = await readTags({ name: f, size: data.length, read: async (at, n) => data.subarray(at, at + n) }, { pictureData: true });
      expect(frontCover(picturesOf(r))?.data.length, f).toBe(COVER.data.length);
      const after = hear(`01/${f}`);
      expect(after.pcm.equals(before[i].pcm), `${f}: Ton unverändert`).toBe(true);
    }
    // With the cover the box plays just what it played without.
    expect(await listen(1, 2, ['--tracks', await trackList()])).toEqual(['01/001', '01/002', '01/003']);
    // A player that needs more than a second to get past the cover: no track is skipped or played twice.
    expect(await listen(1, 2, ['--tracks', await trackList(1.2)])).toEqual(['01/001', '01/002', '01/003']);
    // The folder next to it stays as it was.
    expect(await listen(2, 2, ['--tracks', await trackList()])).toEqual(['02/001']);
  });

  it('Cover entfernen: Karte heil, die Box spielt weiter alles', async () => {
    const before = FILES.map((f) => hear(`01/${f}`));
    await change(null);
    expect(c.fsck()).toBe('');
    for (const [i, f] of FILES.entries()) {
      const data = readFile(c.image, `01/${f}`);
      expect(picturesOf(await readTags({ name: f, size: data.length, read: async (at, n) => data.subarray(at, at + n) }, { pictureData: true }))).toEqual([]);
      expect(hear(`01/${f}`).pcm.equals(before[i].pcm)).toBe(true);
    }
    expect(await listen(1, 2, ['--tracks', await trackList()])).toEqual(['01/001', '01/002', '01/003']);
  });
});
