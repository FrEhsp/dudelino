import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SoundList } from '../../src/core/library/soundlookup';
import type { CatalogFolder } from '../../src/core/tonuino/catalog';
import { soundIntoFolder } from '../../src/features/box/soundFolder';

const heard = vi.hoisted(() => ({ recogniseSounds: vi.fn() }));
vi.mock('../../src/core/library/soundlookup', async (orig) => ({ ...(await orig<object>()), recogniseSounds: heard.recogniseSounds }));

describe('sound suggestions for a folder', () => {
  const entry = (title: string, artist?: string) => ({ title, artist, tracks: [{ file: '001.mp3', title: 'Track 1', titleAuto: true }] }) as unknown as CatalogFolder;
  const taken = [
    { file: '001.MP3', title: 'Wecklied', artist: 'Rolf Beispiel', album: 'Lieder im Kreis', sure: true },
    { file: '002.mp3', title: 'Kreislied', artist: 'Rolf Beispiel', album: 'Lieder im Kreis', sure: true },
  ];
  const rows = [{ file: '001.mp3' }, { file: '002.mp3', durationSec: 90 }];

  it('name titles, artist and a folder without a name', () => {
    const e = entry('Ordner 03');
    soundIntoFolder(e, taken, rows);
    expect(e).toMatchObject({ title: 'Lieder im Kreis', artist: 'Rolf Beispiel', tracks: [{ file: '001.mp3', title: 'Wecklied' }, { file: '002.mp3', title: 'Kreislied', durationSec: 90 }] });
    expect(e.tracks[0]).not.toHaveProperty('titleAuto');
  });

  it('leave the name and the artist somebody chose', () => {
    const e = entry('Morgenkreis', 'Kita');
    soundIntoFolder(e, taken, rows);
    expect(e).toMatchObject({ title: 'Morgenkreis', artist: 'Kita' });
    const one = entry('Morgenkreis');
    soundIntoFolder(one, taken.slice(0, 1), rows);
    expect(one.artist).toBeUndefined();
  });
});

describe('looking titles up by their sound while adding', () => {
  let stop: (() => void) | undefined;
  afterEach(() => stop?.());

  it('only looks at albums with titles that have no name, one after the other, and changes nothing', async () => {
    const { session } = await import('../../src/features/add/session');
    const { soundAhead, soundAheadOf } = await import('../../src/features/add/soundAhead');
    const before = session.value;
    const track = (name: string, title: string) => ({ source: { name, size: 1 }, title });
    const mk = (id: string, titles: string[], o = {}) => ({ id, title: 'Neues Album', target: 1, append: false, tracks: titles.map((t, i) => track(`${id}${i}.mp3`, t)), ...o });
    const albums = [mk('a', ['Track 01', 'Track 02']), mk('b', ['Wecklied']), mk('c', ['01'], { append: true }), mk('d', ['Titel 3'])] as never[];
    heard.recogniseSounds.mockImplementation(async (_l, _run, n: number, _p, o) => {
      o.onFile(0);
      if (n === 1) throw new Error('offline');
      return { hits: [{ title: 'Wecklied' }, undefined], choices: [[], []] };
    });
    stop = soundAhead(() => ({}) as SoundList);
    session.value = { ...before, phase: 'review', albums };
    await vi.waitFor(() => expect(soundAheadOf(albums[0])?.found).toBe(1));
    await vi.waitFor(() => expect(heard.recogniseSounds).toHaveBeenCalledTimes(2));
    // What did not work leaves no trace and is not tried again.
    await vi.waitFor(() => expect(soundAheadOf(albums[3])).toBeUndefined());
    session.value = { ...session.value };
    expect(heard.recogniseSounds).toHaveBeenCalledTimes(2);
    expect(session.value.albums).toBe(albums);
    // Another file in it: what was heard no longer fits.
    expect(soundAheadOf(mk('a', ['Track 01']) as never)).toBeUndefined();
    session.value = before;
  });
});
