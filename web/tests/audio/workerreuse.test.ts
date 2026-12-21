// Audit Web 2, Nr. 66: "Lautstärke anpassen" for 12 titles started 12 analysis workers. With keepWorkersMs a worker
// that finished takes the next file; after an abort or an error it ends, and idle ones end after the wait.
import { describe, expect, it } from 'vitest';
import { createBrowserAudioBackend } from '../../src/core/audio/browserBackend';
import { fileSource } from '../../src/core/audio/source';
import { workers } from './fakeWorkers';
import { lsfMp3, monoMp3 } from './fixtures';

const blob = (bytes: Uint8Array, name: string) => fileSource(new Blob([bytes as BlobPart]), name);
const SLOW = { timeout: 30_000 };

describe('analysis workers used again', SLOW, () => {
  it('measures many files with at most maxParallel workers', async () => {
    const w = workers();
    const backend = createBrowserAudioBackend({ createWorker: w.create, maxParallel: 2, keepWorkersMs: 200 });
    for (let i = 0; i < 3; i++) await backend.analyze(blob(lsfMp3(), `${i}.mp3`));
    await Promise.all([1, 2, 3, 4].map((i) => backend.analyze(blob(lsfMp3(), `p${i}.mp3`))));
    expect(w.created.length).toBeLessThanOrEqual(2);
    expect(w.maxActive).toBeLessThanOrEqual(2);
    await new Promise((r) => setTimeout(r, 300));
    expect(w.created.every((x) => x.terminated)).toBe(true);
  });

  it('a worker stopped by abort is not used again', async () => {
    const w = workers();
    const backend = createBrowserAudioBackend({ createWorker: w.create, maxParallel: 1, keepWorkersMs: 1000 });
    const ac = new AbortController();
    await expect(backend.analyze(blob(monoMp3(), 'a.mp3'), (f) => { if (f > 0.2) ac.abort(); }, ac.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(w.created[0].terminated).toBe(true);
    const a = await backend.analyze(blob(lsfMp3(), 'b.mp3'));
    expect(a.codec).toBe('mp3');
    expect(w.created).toHaveLength(2);
  });

  it('without keepWorkersMs each analysis ends its worker as before', async () => {
    const w = workers();
    const backend = createBrowserAudioBackend({ createWorker: w.create });
    await backend.analyze(blob(lsfMp3(), 'a.mp3'));
    await backend.analyze(blob(lsfMp3(), 'b.mp3'));
    expect(w.created).toHaveLength(2);
    expect(w.created.every((x) => x.terminated)).toBe(true);
  });
});
