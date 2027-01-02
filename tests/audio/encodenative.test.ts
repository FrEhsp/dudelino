/** Converting in the desktop's own program part: what it makes is used, and what it cannot make the usual way does. */
import { describe, expect, it } from 'vitest';
import { convertToMp3, convertToMp3Parts } from '../../src/core/audio/encode';
import { AudioError } from '../../src/core/audio/errors';
import { parseId3v2 } from '../../src/core/audio/id3';
import { loadMp3Encoder, Mp3StreamEncoder } from '../../src/core/audio/mp3encoder';
import { scanMp3 } from '../../src/core/audio/mp3frames';
import { FrameSplitter } from '../../src/core/audio/mp3seam';
import { ArrayPcmReader } from '../../src/core/audio/pcm';
import { bufferSource } from '../../src/core/audio/source';
import type { AudioBackend, Mp3Piece, Mp3Settings } from '../../src/platform/types';
import { blobBytes, concat, sine } from './helpers';

await loadMp3Encoder();
const SR = 44100;
const x = sine(SR, 440, 6, 0.3);
const input = bufferSource(new Uint8Array(10), 'lied.flac');

/** Stands in for src-tauri/src/mp3.rs; `failAt` breaks it before that piece. */
function backend(opts: { failAt?: number; open?: unknown } = {}) {
  const seen = { settings: [] as Mp3Settings[], closed: 0, pcm: 0 };
  const b: AudioBackend = {
    analyze: async () => {
      throw new AudioError('decode-failed');
    },
    openPcm: async () => {
      seen.pcm++;
      return new ArrayPcmReader([x], SR);
    },
    toMp3: async (_, settings) => {
      if (opts.open) throw opts.open;
      seen.settings.push(settings);
      const pieces: Mp3Piece[] = [];
      const edges = [0, ...settings.cuts, x.length];
      for (let part = 0; part + 1 < edges.length; part++) {
        const enc = new Mp3StreamEncoder({ inputChannels: 1, sampleRate: SR, bitrateKbps: settings.monoKbps });
        const pcm = x.subarray(edges[part], edges[part + 1]);
        enc.push({ channels: [pcm], sampleRate: SR });
        const frames = new FrameSplitter().push(concat([...enc.takeOutput(), ...enc.finish()]));
        pieces.push({ part, frames: concat(frames.slice(0, 20)), encoded: edges[part] });
        pieces.push({ part, frames: concat(frames.slice(20)), encoded: edges[part + 1], samples: pcm.length });
      }
      let i = 0;
      return {
        durationSec: x.length / SR,
        next: async () => {
          if (i === opts.failAt) throw new AudioError('read-failed');
          return pieces[i++] ?? null;
        },
        close: async () => void seen.closed++,
      };
    },
  };
  return { b, seen };
}

describe('converting in the program part of the desktop', { timeout: 60_000 }, () => {
  it('makes the file with tag and Info frame', async () => {
    const { b, seen } = backend();
    const progress: number[] = [];
    const bytes = await blobBytes(await convertToMp3(b, input, { bitrateKbps: 128, tags: { title: 'Lied' }, onProgress: (f) => progress.push(f) }));
    expect(seen).toMatchObject({ closed: 1, pcm: 0 });
    expect(parseId3v2(bytes)?.tags).toMatchObject({ title: 'Lied' });
    const idx = await scanMp3(bufferSource(bytes));
    expect(idx).toMatchObject({ channels: 1, bitrateKbps: 128, cbr: true });
    expect(idx.durationSec).toBeCloseTo(6, 3);
    expect(progress.at(-1)).toBe(1);
  });

  it('is not used when a test or a caller brings its own encoder', async () => {
    const { b, seen } = backend();
    await convertToMp3(b, input, { bitrateKbps: 128, useWorker: false });
    expect(seen.settings).toHaveLength(0);
    expect(seen.pcm).toBe(1);
  });

  it('goes the usual way when it cannot open the file', async () => {
    const { b, seen } = backend({ open: new AudioError('decode-failed') });
    const bytes = await blobBytes(await convertToMp3(b, input, { bitrateKbps: 128 }));
    expect(seen.pcm).toBe(1);
    expect((await scanMp3(bufferSource(bytes))).durationSec).toBeCloseTo(6, 3);
  });

  it('keeps the parts it made and makes only the rest the usual way', async () => {
    const { b, seen } = backend({ failAt: 3 });
    const handed: number[] = [];
    const parts: Blob[] = [];
    await convertToMp3Parts(b, input, [2, 4], { bitrateKbps: 128, onPart: (i, blob) => (handed.push(i), void (parts[i] = blob)) });
    expect(handed).toEqual([0, 1, 2]);
    expect(seen.closed).toBe(1);
    for (const p of parts) expect((await scanMp3(bufferSource(await blobBytes(p)))).durationSec).toBeCloseTo(2, 2);
  });

  it('stops at once and closes it on abort', async () => {
    const { b, seen } = backend();
    const ctrl = new AbortController();
    const run = convertToMp3(b, input, { bitrateKbps: 128, signal: ctrl.signal, onProgress: () => ctrl.abort() });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen).toMatchObject({ closed: 1, pcm: 0 });
  });
});
