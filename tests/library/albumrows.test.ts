import { describe, expect, it } from 'vitest';
import { albumsToShow, otherAlbum } from '../../src/core/library/albumrows';

const rows = (...albums: (string | undefined)[]) => albums.map((album, i) => ({ file: `00${i + 1}.MP3`, album }));

describe('album next to each title', () => {
  it('names the album when a folder holds several, by lower-case file name', () => {
    expect([...albumsToShow(rows('Winter', 'Winter', 'Sommer', 'Sommer'), 'Lieder')]).toEqual([['001.mp3', 'Winter'], ['002.mp3', 'Winter'], ['003.mp3', 'Sommer'], ['004.mp3', 'Sommer']]);
  });
  it('marks titles added from another album beside the own ones', () => {
    expect([...albumsToShow(rows(undefined, 'lieder ', 'Sommer', 'Sommer'), 'Lieder').values()]).toEqual(['Sommer', 'Sommer']);
  });
  it('says nothing for one album, whatever the folder is called', () => {
    expect(albumsToShow(rows('Winter', 'winter', 'Winter'), 'Meine Lieder').size).toBe(0);
    expect(albumsToShow(rows(undefined, undefined), undefined).size).toBe(0);
  });
  it('says nothing for a mix where nearly every title has its own album', () => {
    expect(albumsToShow(rows('A', 'B', 'C', 'D', 'D'), 'Mix').size).toBe(0);
  });
  it('says nothing when only one title names an album', () => {
    expect(albumsToShow(rows('Mond', undefined, undefined, undefined), 'Ordner 02').size).toBe(0);
  });
  it('leaves folders with episodes to their own section', () => {
    expect(albumsToShow(rows('A', 'A', 'B', 'B').map((r) => ({ ...r, episode: r.album })), 'Reihe').size).toBe(0);
  });
  it('compares with the folder name without case and double spaces', () => {
    expect(otherAlbum(' Die  Maus ', 'die maus')).toBeUndefined();
    expect(otherAlbum('Die  Maus', 'Elefant')).toBe('Die Maus');
  });
});
