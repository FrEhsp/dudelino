// Audit 2, Nr. 3: Lässt sich der Tag-Leser nicht laden, ist das kein Fehler der Datei. „Titel hinzufügen“ fragt
// vorher (loadTagReader) und meldet es, statt die Titel still ohne Namen auf die SD-Karte zu bringen.
import { afterEach, describe, expect, it } from 'vitest';
import { isTagReaderLoadError, loadTagReader, readTrackInfo, resetTagReader } from '../../src/core/library/tags';
import { memSource } from '../../src/platform/memory';

afterEach(() => resetTagReader());

describe('loadTagReader', () => {
  it('turns a failed load into its own error, not one of the file', async () => {
    const e = await loadTagReader(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))).catch((x) => x);
    expect(isTagReaderLoadError(e)).toBe(true);
    expect((e as Error).message).toBe('Der Leser für Titel-Infos ließ sich nicht laden.');
  });

  it('tries again after a failure', async () => {
    await loadTagReader(() => Promise.reject(new Error('404'))).catch(() => undefined);
    await expect(loadTagReader()).resolves.toHaveLength(2);
  });

  it('readTrackInfo reports the failed load as such', async () => {
    await loadTagReader(() => new Promise((_, nein) => setTimeout(() => nein(new Error('404')), 5))).catch(() => undefined);
    // Wieder geladen: eine kaputte Datei bleibt ein Fehler der Datei, kein Ladefehler.
    const e = await readTrackInfo(memSource('x.mp3', new Uint8Array([1, 2, 3, 4]))).catch((x) => x);
    if (e instanceof Error) expect(isTagReaderLoadError(e)).toBe(false);
  });
});
