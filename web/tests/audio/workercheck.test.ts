// Audit 2, Nr. 3: Lädt der Mess-Helfer nicht (neue Version auf dem Server, kein Netz), soll „Titel hinzufügen“
// das vor dem Übertragen erfahren, statt still ohne gleiche Lautstärke zu kopieren.
import { describe, expect, it } from 'vitest';
import { checkAnalysisWorker } from '../../src/core/audio/browserBackend';
import { AudioError } from '../../src/core/audio/errors';
import { workers } from './fakeWorkers';

describe('checkAnalysisWorker', () => {
  it('resolves when the worker answers, and ends it', async () => {
    const w = workers();
    await expect(checkAnalysisWorker(w.create)).resolves.toBeUndefined();
    expect(w.created).toHaveLength(1);
    expect(w.created[0].terminated).toBe(true);
  });

  it('rejects with worker-failed when the worker does not load', async () => {
    const w = workers(undefined, { crash: true });
    const e = await checkAnalysisWorker(w.create).catch((x) => x);
    expect(e).toBeInstanceOf(AudioError);
    expect((e as AudioError).code).toBe('worker-failed');
    expect(w.created[0].terminated).toBe(true);
  });

  it('holds nothing up when the worker never answers', async () => {
    const stumm = () => ({ postMessage() {}, addEventListener() {}, terminate() {} });
    await expect(checkAnalysisWorker(stumm, 20)).resolves.toBeUndefined();
  });
});
