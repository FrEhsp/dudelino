import { describe, expect, it } from 'vitest';
import { groupIntoAlbums, titlesFromFileNames, type InputFile } from '../../src/core/library/grouping';
import type { TrackInfo } from '../../src/core/library/tags';
import { memSource } from '../../src/platform/memory';

const file = (relativePath: string, info?: TrackInfo): InputFile => ({ source: memSource(relativePath.split('/').pop()!, new Uint8Array(1), relativePath), info });
const loose = (path: string, info?: TrackInfo): InputFile => ({ source: { ...memSource(path.split('/').pop()!, new Uint8Array(1)), path }, info });
const paths = (files: InputFile[]) => groupIntoAlbums(files).map((a) => a.tracks.map((t) => t.source.relativePath));

/** Random numbers from a fixed start: the same run every time. */
function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
  const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)];
  const shuffle = <T>(list: readonly T[]): T[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return { next, int, pick, shuffle };
}

describe('several CDs of one story stay in order', () => {
  const cds = (name: (cd: number, no: number) => string, info: (cd: number, no: number) => TrackInfo | undefined) =>
    [1, 2, 3].flatMap((cd) => [1, 2, 3].map((no) => file(name(cd, no), info(cd, no))));

  it('goes by the folder when every CD says "Disc 1/1"', () => {
    const files = cds((cd, no) => `Buch/CD ${cd}/0${no} x.mp3`, (_, no) => ({ album: 'Buch', trackNo: no, discNo: 1, discOf: 1 }));
    expect(paths([...files].reverse())).toEqual([files.map((f) => f.source.relativePath)]);
  });

  it('goes by the folder when the album tags count the CDs, and leaves "CD1" out of the name', () => {
    const files = cds((cd, no) => `Buch/CD ${cd}/0${no} x.mp3`, (cd, no) => ({ album: `Das Buch CD${cd}`, trackNo: no, discNo: 1 }));
    const [a, ...more] = groupIntoAlbums([...files].reverse());
    expect(more).toEqual([]);
    expect(a.tracks.map((t) => t.source.relativePath)).toEqual(files.map((f) => f.source.relativePath));
    expect(a.title).toBe('Das Buch');
  });

  it('goes by the CD in the album tag when all files lie in one folder', () => {
    // "01 Anfang" of CD 1 and "01 Ankunft" of CD 2: by the number alone they played 1, 1, 2, 2 …
    const names = ['Anfang', 'Wald', 'Nacht', 'Ankunft', 'Dorf', 'Heimweg'];
    for (const album of [(cd: number) => `Das Buch CD${cd}`, (cd: number) => `Das Buch (Disc ${cd} von 2)`]) {
      const files = names.map((n, i) => file(`Buch/0${(i % 3) + 1} ${n}.mp3`, { album: album(i < 3 ? 1 : 2), trackNo: (i % 3) + 1, discNo: 1, discOf: 1 }));
      const [a, ...more] = groupIntoAlbums([...files].reverse());
      expect(more).toEqual([]);
      expect(a.title).toBe('Das Buch');
      expect(a.tracks.map((t) => t.title)).toEqual(names);
    }
  });

  it('knows "Disc 1 of 2" as the folder of a CD', () => {
    const files = [1, 2].flatMap((cd) => [1, 2].map((no) => file(`Buch/CD ${cd} von 2/${no}.mp3`, { album: 'Buch', trackNo: no })));
    expect(paths([...files].reverse())).toEqual([files.map((f) => f.source.relativePath)]);
    const named = [1, 2].flatMap((cd) => [1, 2].map((no) => file(`Hörbücher/Das Buch (Disc ${cd} of 2)/${no}.mp3`)));
    expect(groupIntoAlbums([...named].reverse()).map((a) => [a.title, a.tracks.length])).toEqual([['Das Buch', 4]]);
  });

  it('leaves the CD out of the name in its other spellings, but one CD alone keeps it', () => {
    const name = (...albums: string[]) => groupIntoAlbums(albums.map((album, i) => file(`Buch/${i + 1}.mp3`, { album, trackNo: i + 1 }))).map((a) => a.title);
    expect(name('Das Buch (CD 1 von 2)', 'Das Buch (CD 2 von 2)')).toEqual(['Das Buch']);
    expect(name('Das Buch - Disc 1/2', 'Das Buch - Disc 2/2')).toEqual(['Das Buch']);
    expect(name('Das Buch CD2', 'Das Buch CD2')).toEqual(['Das Buch CD2']);
  });

  it('reads the CD from the file name', () => {
    const files = cds((cd, no) => `Buch/CD${cd} - 0${no} Kapitel.mp3`, () => undefined);
    const [a] = groupIntoAlbums([...files].reverse());
    expect(a.tracks.map((t) => t.source.relativePath)).toEqual(files.map((f) => f.source.relativePath));
    // Nine times "Kapitel" would say nothing.
    expect(a.tracks[3].title).toBe('CD2 - 01 Kapitel');
  });

  it('goes by the file names when the numbers of the tags come twice in one folder', () => {
    const files = [1, 2, 3, 4, 5, 6].map((n) => file(`Buch/00${n}.mp3`, { album: 'Buch', trackNo: ((n - 1) % 3) + 1, title: `T${n}` }));
    expect(paths([...files].reverse())).toEqual([files.map((f) => f.source.relativePath)]);
    // The CD in the middle of the name.
    const middle = cds((cd, no) => `Buch/Buch CD${cd} Kapitel ${no}.mp3`, (_, no) => ({ album: 'Buch', trackNo: no }));
    expect(paths([...middle].reverse())).toEqual([middle.map((f) => f.source.relativePath)]);
  });

  it('keeps the numbers of the tags when one song is there twice', () => {
    const t = (name: string, trackNo: number) => file(`Lieder/${name}.mp3`, { album: 'Lieder', trackNo });
    expect(paths([t('Anton', 3), t('Berta', 1), t('Cäsar', 2), t('Cäsar (1)', 2), t('Dora', 4)])).toEqual([['Berta', 'Cäsar (1)', 'Cäsar', 'Anton', 'Dora'].map((n) => `Lieder/${n}.mp3`)]);
  });

  it.each(['CD-', 'CD_', 'CD-0', 'Disc_', 'disk.', 'Teil-'])('takes folders named "%s1" for CDs', (disc) => {
    const files = cds((cd, no) => `Buch/${disc}${cd}/0${no} x${cd}${no}.mp3`, () => undefined);
    const drafts = groupIntoAlbums([...files].reverse());
    expect(drafts.map((a) => [a.title, a.tracks.length])).toEqual([['Buch', 9]]);
    expect(drafts[0].tracks.map((t) => t.source.relativePath)).toEqual(files.map((f) => f.source.relativePath));
  });

  it('keeps the parts of a box with CDs in them one after the other', () => {
    const files = [1, 2].flatMap((part) => [1, 2].flatMap((cd) => [1, 2].map((no) => file(`Buch/Teil ${part}/CD ${cd}/0${no}.mp3`))));
    expect(paths([...files].reverse())).toEqual([files.map((f) => f.source.relativePath)]);
  });
});

describe('numbers in titles from file names', () => {
  it('takes "01" off and leaves "99 Luftballons"', () => {
    const one = (name: string, trackNo?: number) => titlesFromFileNames([name], [trackNo])[0];
    expect(one('01 Lied.mp3')).toBe('Lied');
    expect(one('99 Luftballons.mp3')).toBe('99 Luftballons');
    expect(one('3 Chinesen mit dem Kontrabass.mp3')).toBe('3 Chinesen mit dem Kontrabass');
    expect(one('1. Advent.mp3')).toBe('1. Advent');
    expect(one('1. Advent.mp3', 1)).toBe('1. Advent');
    expect(one('12 Lied.mp3', 12)).toBe('Lied');
    expect(one('03 99 Luftballons.mp3')).toBe('99 Luftballons');
    expect(one('1-03 Titel.mp3')).toBe('Titel');
    expect(one('24-12-2020 Bescherung.mp3')).toBe('24-12-2020 Bescherung');
    expect(one('2024.mp3')).toBe('2024');
  });

  it('looks at the whole folder', () => {
    expect(titlesFromFileNames(['1 Anfang.mp3', '2 Mitte.mp3', '3 Ende.mp3'])).toEqual(['Anfang', 'Mitte', 'Ende']);
    expect(titlesFromFileNames(['09 A.mp3', '10 B.mp3', '11 C.mp3', 'Zugabe.mp3'])).toEqual(['A', 'B', 'C', 'Zugabe']);
    expect(titlesFromFileNames(['01 A.mp3', '02 B.mp3', '99 Luftballons.mp3'])).toEqual(['A', 'B', '99 Luftballons']);
    expect(titlesFromFileNames(['3 Chinesen.mp3', '99 Luftballons.mp3'])).toEqual(['3 Chinesen', '99 Luftballons']);
    expect(titlesFromFileNames(['1. Advent.mp3', '2 kleine Wölfe.mp3'])).toEqual(['1. Advent', '2 kleine Wölfe']);
    expect(titlesFromFileNames(['1-01 A.mp3', '1-10 B.mp3', '2-01 C.mp3'])).toEqual(['A', 'B', 'C']);
  });

  it('takes the numbers off files picked from a folder that counts from 1, and only there', () => {
    expect(titlesFromFileNames(['1 Eins.mp3', '3 Drei.mp3'])).toEqual(['Eins', 'Drei']);
    expect(titlesFromFileNames(['7 - Sieben.mp3', '1 - Eins.mp3', '4 - Vier.mp3'])).toEqual(['Sieben', 'Eins', 'Vier']);
    // Every one of these may be the name of a song.
    for (const list of [['1 Eins', '99 Luftballons'], ['1 kleiner Frosch', '5 kleine Affen'], ['3 Chinesen', '10 kleine Zappelmänner'], ['2 Ziegen', '3 Chinesen', '4 Hasen'], ['1. Advent', '3. Klasse'], ['1 Eins'], ['1 Eins', '3 Drei', 'Zugabe']]) {
      expect(titlesFromFileNames(list.map((n) => `${n}.mp3`))).toEqual(list);
    }
  });

  it('keeps the number where nothing else tells the titles apart', () => {
    expect(titlesFromFileNames(['01 Kapitel.mp3', '02 Kapitel.mp3', '03 Nachwort.mp3'])).toEqual(['01 Kapitel', '02 Kapitel', 'Nachwort']);
  });
});

describe('files from the user\'s own folder', () => {
  it.each(['/home/anna', '/Users/anna', 'C:/Users/anna', '/root', '/var/home/anna'])('does not name the album after %s', (dir) => {
    expect(groupIntoAlbums([loose(`${dir}/a.mp3`), loose(`${dir}/b.mp3`)])[0].title).toBe('Neues Album');
    expect(groupIntoAlbums([loose(`${dir}/Lieder/a.mp3`), loose(`${dir}/Lieder/b.mp3`)])[0].title).toBe('Lieder');
  });
});

describe('any folder (random, fixed start)', () => {
  it('plays a story of several CDs in order, however it was read in', () => {
    const r = random(20261222);
    for (let run = 0; run < 600; run++) {
      const flat = r.next() < 0.4;
      const discs = r.int(1, 12);
      const counts = Array.from({ length: discs }, () => r.int(1, 14));
      const [word, sep, pad] = [r.pick(['CD', 'cd', 'Disc', 'Disk']), r.pick(['', ' ', '-', '_', ' 0']), r.next() < 0.8];
      const two = (n: number) => (pad ? String(n).padStart(2, '0') : String(n));
      const title = r.pick(['Kapitel', 'Der Wald', '99 Luftballons', 'x']);
      const discTag = r.pick(['none', 'one', 'right'] as const);
      const albumTag = r.pick(['none', 'same', 'counted'] as const);
      const trackTag = albumTag !== 'none' && r.next() < 0.8;
      const files = counts.flatMap((n, d) =>
        Array.from({ length: n }, (_, i) => {
          const disc = `${word}${sep}${d + 1}`;
          return file(flat ? `Buch/${word}${d + 1} - ${two(i + 1)} ${title}.mp3` : `Buch/${disc}/${two(i + 1)} ${title}.mp3`, {
            album: albumTag === 'none' ? undefined : albumTag === 'same' ? 'Buch' : `Buch CD${d + 1}`,
            discNo: discTag === 'none' ? undefined : discTag === 'one' ? 1 : d + 1,
            trackNo: trackTag ? i + 1 : undefined,
          });
        }),
      );
      const want = files.map((f) => f.source.relativePath);
      const drafts = groupIntoAlbums(r.shuffle(files));
      expect(drafts.map((a) => a.tracks.map((t) => t.source.relativePath)), `run ${run}`).toEqual([want]);
      expect(drafts[0].title.replace(/ CD1$/, ''), `run ${run}`).toBe('Buch');
    }
  });

  it('loses no file, whatever the names and tags say', () => {
    const r = random(7);
    const word = () => r.pick(['CD1', 'CD 2', 'Teil 3', '01', '1.', '99', 'Lied', 'Kapitel', 'Track 2', '-', '1-03', '(1)', '', '2020', 'Ä', 'cd']);
    for (let run = 0; run < 1500; run++) {
      const files = Array.from({ length: r.int(1, 12) }, (_, i) =>
        file([...Array.from({ length: r.int(0, 3) }, () => word() || 'x'), `${word()} ${word()}${r.pick([' ', '_', ''])}${i}.mp3`].join('/'), {
          album: r.pick([undefined, 'A', 'A CD1', 'A CD2', 'B']),
          trackNo: r.pick([undefined, 1, 2, 3]),
          discNo: r.pick([undefined, 1, 2]),
        }),
      );
      const flat = (list: InputFile[]) => groupIntoAlbums(list).flatMap((a) => a.tracks.map((t) => t.source.relativePath!));
      expect(flat(files).sort(), `run ${run}`).toEqual(files.map((f) => f.source.relativePath!).sort());
    }
  });

  it('never leaves a title empty, never invents one, and gives different names different titles', () => {
    const r = random(99);
    const part = () => r.pick(['01', '1', '1.', '2', '3', '12', '99', '100', '007', 'CD1', 'CD 2', 'Track', 'Lied', 'Kapitel', 'Advent', 'Luftballons', '-', '_', '.', '1-03', 'Ä']);
    for (let run = 0; run < 3000; run++) {
      const names = Array.from({ length: r.int(1, 10) }, () => `${Array.from({ length: r.int(1, 4) }, part).join(r.pick([' ', '_', ' - ', '.']))}.mp3`);
      const titles = titlesFromFileNames(names);
      const plain = (n: string) => n.replace(/\.mp3$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      names.forEach((n, i) => {
        const good = !!titles[i].trim() && plain(n).endsWith(plain(titles[i])) && names.every((m, k) => plain(n) === plain(m) || titles[i].toLowerCase() !== titles[k].toLowerCase());
        if (!good) expect.fail(`${n} → ${titles[i]} (${names.join('|')})`);
      });
    }
  });

  it('takes the numbers off a folder that counts, whatever the songs are called', () => {
    const r = random(5);
    const songs = ['99 Luftballons', '3 Chinesen', '1. Advent', '10 kleine Fische', 'Der Mond', 'Bruder Jakob', '4 Hasen', 'Alle meine Entchen', '007', '2 Ziegen', 'Zugabe', 'Ä'];
    for (let run = 0; run < 1000; run++) {
      const chosen = r.shuffle(songs).slice(0, r.int(2, songs.length));
      const sep = r.pick([' ', ' - ', '. ', '_']);
      const names = chosen.map((s, i) => `${String(i + 1).padStart(2, '0')}${sep}${s}.mp3`);
      expect(titlesFromFileNames(names), names.join('|')).toEqual(chosen);
      // Without numbers of their own they keep what they are called.
      expect(titlesFromFileNames(['Anfang.mp3', ...chosen.filter((s) => s !== '007').map((s) => `${s}.mp3`)])).toEqual(['Anfang', ...chosen.filter((s) => s !== '007')]);
    }
  });
});
