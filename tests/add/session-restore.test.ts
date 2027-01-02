/**
 * „Titel hinzufügen“: an album whose last title is left out goes from the
 * list; „Rückgängig“ (GTK, Ctrl+Z) brings it back where it was.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { card, platform } from '../../src/app/state';
import { createBrowserAudioBackend } from '../../src/core/audio';
import { newCatalog } from '../../src/core/tonuino/catalog';
import { scanSd } from '../../src/core/tonuino/sd';
import { addSources, removeAlbum, resetImport, restoreAlbum, session, updateTracks } from '../../src/features/add/session';
import { memDir, memSource } from '../../src/platform/memory';
import type { Platform } from '../../src/platform/types';
import { fakeWebCodecs } from '../audio/containers';
import { workers } from '../audio/fakeWorkers';
import { monoMp3, stereoMp3 } from '../audio/fixtures';

const audio = createBrowserAudioBackend({ createWorker: workers({ webCodecs: fakeWebCodecs() }).create });

beforeEach(async () => {
  const root = memDir({});
  platform.value = { kind: 'web', os: 'linux', audio, volumes: { info: async () => ({}) } } as unknown as Platform;
  card.value = { volume: { id: 'sd', label: 'SD', root, info: {}, canEject: false }, status: 'ready', scan: await scanSd(root), catalog: newCatalog(), catalogOnCard: true, covers: new Map(), coverUrls: new Map(), info: {} };
  resetImport();
  await addSources([memSource('01 Eins.mp3', monoMp3(), 'Anna/01 Eins.mp3'), memSource('01 Zwei.mp3', stereoMp3(), 'Berta/01 Zwei.mp3')]);
});

describe('an album left out title by title', { timeout: 30_000 }, () => {
  it('comes back to its place with its titles and its folder number', () => {
    const before = session.value.albums;
    expect(before).toHaveLength(2);
    const [a] = before;
    updateTracks(a.id, () => []);
    expect(session.value.albums.map((x) => x.id)).toEqual([before[1].id]);
    restoreAlbum(a, 0);
    expect(session.value.albums).toEqual(before);
    restoreAlbum(a, 0); // twice changes nothing
    expect(session.value.albums).toHaveLength(2);
  });

  it('brings the review back when the list was empty', () => {
    const before = session.value.albums;
    for (const a of before) updateTracks(a.id, () => []);
    expect(session.value.phase).toBe('pick');
    restoreAlbum(before[1], 1);
    expect(session.value.phase).toBe('review');
    expect(session.value.albums).toEqual([before[1]]);
  });

  it('takes another folder number when its own is given away', () => {
    const [a, b] = session.value.albums;
    removeAlbum(a.id);
    updateTracks(b.id, (t) => t);
    session.value = { ...session.value, albums: [{ ...b, target: a.target }] };
    restoreAlbum(a, 0);
    const targets = session.value.albums.map((x) => x.target);
    expect(new Set(targets).size).toBe(2);
    expect(targets.every((n) => n > 0)).toBe(true);
  });
});
