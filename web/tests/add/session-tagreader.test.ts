/**
 * Audit 2, Nr. 3: Lässt sich der Leser für Titel-Infos nicht laden, nimmt „Titel hinzufügen“ die Dateien nicht still
 * als Dateien ohne Tags (Name „Neues Album“, Interpret leer), sondern meldet den Ladefehler.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/library/tags', async (orig) => {
  const echt = await orig<typeof import('../../src/core/library/tags')>();
  return { ...echt, readTrackInfo: vi.fn(async () => Promise.reject(new echt.TagReaderLoadError(new TypeError('Failed to fetch dynamically imported module')))) };
});

import { card, platform } from '../../src/app/state';
import { createBrowserAudioBackend } from '../../src/core/audio';
import { isTagReaderLoadError } from '../../src/core/library/tags';
import { newCatalog } from '../../src/core/tonuino/catalog';
import { scanSd } from '../../src/core/tonuino/sd';
import { addSources, resetImport, session } from '../../src/features/add/session';
import { memDir, memSource } from '../../src/platform/memory';
import type { Platform } from '../../src/platform/types';
import { fakeWebCodecs } from '../audio/containers';
import { workers } from '../audio/fakeWorkers';
import { monoMp3 } from '../audio/fixtures';

const audio = createBrowserAudioBackend({ createWorker: workers({ webCodecs: fakeWebCodecs() }).create });

afterEach(() => {
  resetImport();
  card.value = null;
});

describe('Leser für Titel-Infos nicht geladen', () => {
  it('addSources meldet den Ladefehler, statt die Titel ohne Tags aufzunehmen', async () => {
    const root = memDir({});
    platform.value = { kind: 'web', os: 'linux', audio, volumes: { info: async () => ({}) } } as unknown as Platform;
    card.value = { volume: { id: 'sd', label: 'SD', root, info: {}, canEject: false }, status: 'ready', scan: await scanSd(root), catalog: newCatalog(), catalogOnCard: true, covers: new Map(), coverUrls: new Map(), info: {} };
    resetImport();
    const e = await addSources([memSource('01 Eins.mp3', monoMp3()), memSource('02 Zwei.mp3', monoMp3())]).catch((x) => x);
    expect(isTagReaderLoadError(e)).toBe(true);
    expect(session.value.albums).toHaveLength(0);
  });
});
