import { describe, expect, it } from 'vitest';
import { doublesInside, findOnCard, similarSong, type CardTitle } from '../../src/core/library/doubles';
import type { DraftTrack } from '../../src/core/library/grouping';
import type { SoundPrint } from '../../src/core/library/sameaudio';
import { memSource } from '../../src/platform/memory';

const song = (title: string, artist?: string, durationSec = 180) => ({ title, artist, durationSec });
const track = (title: string, durationSec = 180, name = `${title}.mp3`, tagged = false): DraftTrack => ({ source: memSource(name, new Uint8Array(1)), title, info: { durationSec, ...(tagged ? { title } : {}) } });

describe('the same song by its name', () => {
  it('sees through "(1)", video ids, "Official Video" and "Interpret - "', () => {
    const plain = song('In der Weihnachtsbäckerei', 'Rolf Zuckowski');
    for (const other of ['In der Weihnachtsbäckerei (1)', 'In der Weihnachtsbäckerei [LM_Ov9lXGtU]', 'In der Weihnachtsbäckerei (Official Video)', 'Rolf Zuckowski - In der Weihnachtsbäckerei', 'In der Weihnachtsbäckerei (feat. Anna)', 'In der Weihnachtsbäckerei - Remastered 2011'])
      expect(similarSong(plain, song(other, undefined, 183)), other).toBe(true);
    expect(similarSong(plain, song('In der Weihnachtsbäckerei', 'Rolf Zuckowski und seine Freunde'))).toBe(true);
  });

  it('keeps other recordings and other songs apart', () => {
    const plain = song('In der Weihnachtsbäckerei', 'Rolf Zuckowski');
    for (const other of ['(Live)', '(Remix)', '(Instrumental)', 'Playback', '- Karaoke', '(Teil 2)']) expect(similarSong(plain, song(`In der Weihnachtsbäckerei ${other}`, 'Rolf Zuckowski')), other).toBe(false);
    expect(similarSong(plain, song('In der Weihnachtsbäckerei', 'Kinderchor'))).toBe(false);
    expect(similarSong(plain, song('In der Weihnachtsbäckerei', 'Rolf Zuckowski', 240))).toBe(false);
    // Names that say nothing.
    expect(similarSong(song('Kapitel 1', 'Olchis'), song('Kapitel 1', 'Olchis'))).toBe(false);
    expect(similarSong(song('Intro'), song('Intro', 'Anna'))).toBe(false);
  });
});

describe('twice in one album', () => {
  const sounds = new Map<DraftTrack, SoundPrint>();
  const withSound = (t: DraftTrack, hash: string) => (sounds.set(t, { hash, length: 1000 }), t);
  const inside = (tracks: DraftTrack[]) => {
    const { sure, ask } = doublesInside(tracks, (t) => sounds.get(t));
    return { sure: sure.map((d) => [d.track.source.name, d.of.source.name]), ask: ask.map((d) => [d.track.source.name, d.of.source.name]) };
  };

  it('is sure of the same sound, and keeps the file with tags and without "(1)"', () => {
    expect(inside([withSound(track('Lied', 180, 'Lied (1).mp3'), 'a'), withSound(track('Lied'), 'a'), withSound(track('Anderes'), 'b')])).toEqual({ sure: [['Lied (1).mp3', 'Lied.mp3']], ask: [] });
    expect(inside([withSound(track('Lied', 180, 'x.mp3'), 'c'), withSound(track('Lied', 180, 'y (1).mp3', true), 'c')])).toEqual({ sure: [['x.mp3', 'y (1).mp3']], ask: [] });
  });

  it('asks about jingles under several names and about the same name with another sound', () => {
    expect(inside([withSound(track('Pause 1', 8), 'j'), withSound(track('Pause 2', 8), 'j')])).toEqual({ sure: [], ask: [['Pause 2.mp3', 'Pause 1.mp3']] });
    expect(inside([withSound(track('Stille Nacht', 180, 'a.mp3'), 'm'), withSound(track('Stille Nacht', 183, 'b.mp3'), 'n')])).toEqual({ sure: [], ask: [['b.mp3', 'a.mp3']] });
    // The one with tags stays.
    expect(inside([track('Stille Nacht', 180, 'video.mp3'), track('Stille Nacht', 183, 'cd.mp3', true)]).ask).toEqual([['video.mp3', 'cd.mp3']]);
  });
});

describe('on the SD card already', () => {
  it('opens only files that are as long, and tells the same sound from the same name', async () => {
    const card: CardTitle[] = [
      { folder: 5, file: '001.mp3', size: 1000, title: 'Umbenannt', durationSec: 180, exact: true },
      { folder: 5, file: '002.mp3', size: 1000, title: 'Stille Nacht', durationSec: 182, exact: true },
      { folder: 6, file: '001.mp3', size: 1000, title: 'Lang', durationSec: 500, exact: true },
      { folder: 7, file: '001.mp3', size: 1010 },
      { folder: 7, file: '002.mp3', size: 9000 },
    ];
    const read: string[] = [];
    const t = track('Stille Nacht');
    const found = await findOnCard([t], card, () => ({ hash: 'x', length: 1000 }), async (c) => {
      read.push(`${c.folder}/${c.file}`);
      return { hash: c.file === '001.mp3' ? 'x' : 'y', length: 1000 };
    });
    expect(found.get(t.source)).toEqual([
      { folder: 5, file: '001.mp3', sure: true },
      { folder: 5, file: '002.mp3', sure: false },
      { folder: 7, file: '001.mp3', sure: true },
    ]);
    expect(read).toEqual(['5/001.mp3', '7/001.mp3']);
  });

  it('opens no file that is too small for the sound, and several at a time', async () => {
    const card: CardTitle[] = [
      ...Array.from({ length: 12 }, (_, i) => ({ folder: 1, file: `${i}.mp3`, size: 200_000, title: 'Anderes', durationSec: 180, exact: true })),
      { folder: 2, file: 'klein.mp3', size: 100_000, title: 'Anderes', durationSec: 180, exact: true },
    ];
    let open = 0, most = 0;
    const read: string[] = [];
    const t = track('Stille Nacht');
    await findOnCard([t], card, () => ({ hash: 'x', length: 190_000 }), async (c) => {
      read.push(c.file);
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 1));
      open--;
      return { hash: 'y', length: 190_000 };
    });
    expect(read).toHaveLength(12);
    expect(read).not.toContain('klein.mp3');
    expect(most).toBe(4);
  });
});
