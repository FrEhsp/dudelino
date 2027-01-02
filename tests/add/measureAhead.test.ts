/** The loudness is measured while the review is looked at; the transfer uses it and measures nothing twice. */
import { afterEach, describe, expect, it } from 'vitest';
import { card, platform } from '../../src/app/state';
import { AudioError, bufferSource, createBrowserAudioBackend } from '../../src/core/audio';
import { newCatalog } from '../../src/core/tonuino/catalog';
import { scanSd } from '../../src/core/tonuino/sd';
import { measureAhead } from '../../src/features/add/measureAhead';
import { addSources, resetImport, runImport, session } from '../../src/features/add/session';
import { measuredOf } from '../../src/features/add/wholeAlbum';
import { memDir } from '../../src/platform/memory';
import type { AudioBackend, ByteSource, Platform } from '../../src/platform/types';
import { workers } from '../audio/fakeWorkers';
import { monoMp3 } from '../audio/fixtures';

const inner = createBrowserAudioBackend({ createWorker: workers().create });
let stop: () => void = () => undefined;
afterEach(() => {
  stop();
  resetImport();
});

async function setup(gate?: Promise<void>, broken?: string) {
  const calls: string[] = [];
  const aborted: string[] = [];
  const audio: AudioBackend = {
    ...inner,
    openPcm: inner.openPcm.bind(inner),
    analyze: async (input, onProgress, signal) => {
      calls.push(input.name);
      signal?.addEventListener('abort', () => aborted.push(input.name));
      if (gate) await gate;
      if (signal?.aborted) throw signal.reason;
      if (input.name === broken) throw new AudioError('decode-failed');
      return inner.analyze(input, onProgress, signal);
    },
  };
  const root = memDir({});
  platform.value = { kind: 'web', os: 'linux', audio, volumes: { info: async () => ({}) } } as unknown as Platform;
  card.value = { volume: { id: 'sd', label: 'SD', root, info: {}, canEject: false }, status: 'ready', scan: await scanSd(root), catalog: newCatalog(), catalogOnCard: true, covers: new Map(), coverUrls: new Map(), info: {} };
  resetImport();
  return { calls, aborted };
}

const files = (...names: string[]): ByteSource[] => names.map((n, i) => bufferSource(new Uint8Array([...monoMp3(), ...new Uint8Array(i)]), n));
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 25));
  expect(ok()).toBe(true);
};

describe('measuring during the review', { timeout: 60_000 }, () => {
  it('measures one file after the other, and the transfer does not again', async () => {
    const { calls } = await setup();
    stop = measureAhead();
    const src = files('a.mp3', 'b.mp3');
    await addSources(src);
    await until(() => src.every((s) => measuredOf(s)));
    expect(calls.sort()).toEqual(['a.mp3', 'b.mp3']);
    await runImport();
    expect(session.value.result?.folders.length).toBeGreaterThan(0);
    expect(calls).toHaveLength(2);
  });

  it('waits for the file being measured when the transfer starts', async () => {
    let open: () => void = () => undefined;
    const { calls } = await setup(new Promise<void>((r) => (open = r)));
    stop = measureAhead();
    await addSources(files('a.mp3'));
    await until(() => calls.length === 1);
    const run = runImport();
    await new Promise((r) => setTimeout(r, 50));
    open();
    await run;
    expect(calls).toEqual(['a.mp3']);
    expect(session.value.result?.folders).toHaveLength(1);
  });

  it('stops when the selection is discarded', async () => {
    let open: () => void = () => undefined;
    const { calls, aborted } = await setup(new Promise<void>((r) => (open = r)));
    stop = measureAhead();
    await addSources(files('a.mp3', 'b.mp3'));
    await until(() => calls.length === 1);
    resetImport();
    expect(aborted).toEqual(calls);
    open();
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toHaveLength(1);
  });

  it('goes on after a file it cannot measure', async () => {
    const { calls } = await setup(undefined, 'a.mp3');
    stop = measureAhead();
    const src = files('a.mp3', 'b.mp3');
    await addSources(src);
    await until(() => !!measuredOf(src[1]));
    expect(calls.filter((c) => c === 'a.mp3')).toHaveLength(1);
  });
});
