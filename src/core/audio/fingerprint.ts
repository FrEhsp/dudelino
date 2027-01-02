/**
 * The Chromaprint fingerprint of a file, computed in the app: the library
 * itself as WebAssembly (@unimusic/chromaprint), fed with the first minute.
 * Nothing leaves the device: src/core/library/soundlookup.ts compares the
 * result with Dudelino's list.
 *
 * On the page and not in a worker (the module only runs with a window), in
 * short pieces so the page keeps answering: a minute takes about a quarter of a second.
 */
import type { PcmReader } from '../../platform/types';
import type { Fingerprint } from '../library/soundlookup';
import type { MainModule } from '@unimusic/chromaprint/dist/chromaprint.js';

const LENGTH_SEC = 60;
const BLOCK_FRAMES = 32 * 1024;
/** CHROMAPRINT_ALGORITHM_DEFAULT, the one of the list. */
const ALGORITHM = 1;

let loading: Promise<MainModule> | null = null;

/** Loads the library; rejects when its files are out of reach or the browser refuses WebAssembly. */
export function loadFingerprinter(): Promise<MainModule> {
  loading ??= (async () => {
    const [{ default: create }, { default: wasm }] = await Promise.all([import('@unimusic/chromaprint/dist/chromaprint.js'), import('@unimusic/chromaprint/dist/chromaprint.wasm?url')]);
    // Vite gives an address, the build of the Linux app the bytes themselves.
    return create(typeof wasm === 'string' ? { locateFile: () => wasm } : { wasmBinary: wasm });
  })().catch((e: unknown) => {
    // Offline just now: the next try loads it again.
    loading = null;
    throw e;
  });
  return loading;
}

/** Fingerprint of what the reader gives; undefined when there is too little sound for one. The caller closes the reader. */
export async function fingerprintOf(pcm: PcmReader, o: { signal?: AbortSignal; module?: MainModule } = {}): Promise<Fingerprint | undefined> {
  const m = o.module ?? (await loadFingerprinter());
  const ctx = m._chromaprint_new(ALGORITHM);
  // Chromaprint takes one or two channels.
  const channels = Math.min(2, pcm.channels);
  const buffer = m._malloc(BLOCK_FRAMES * channels * 2);
  const out = m._malloc(8);
  try {
    if (!ctx || !m._chromaprint_start(ctx, pcm.sampleRate, channels)) throw new Error('Chromaprint did not start');
    let left = LENGTH_SEC * pcm.sampleRate;
    while (left > 0) {
      o.signal?.throwIfAborted();
      const chunk = await pcm.next(Math.min(BLOCK_FRAMES, left));
      if (!chunk) break;
      const frames = chunk.channels[0].length;
      if (!frames) continue;
      const heap = m.HEAP16 as Int16Array;
      for (let c = 0; c < channels; c++) {
        const data = chunk.channels[c];
        for (let i = 0, at = buffer / 2 + c; i < frames; i++, at += channels) heap[at] = Math.round(Math.max(-1, Math.min(1, data[i])) * 32767);
      }
      if (!m._chromaprint_feed(ctx, buffer, frames * channels)) throw new Error('Chromaprint did not take the sound');
      left -= frames;
      await new Promise((r) => setTimeout(r));
    }
    if (!m._chromaprint_finish(ctx) || !m._chromaprint_get_raw_fingerprint(ctx, out, out + 4)) return undefined;
    const at = (m.HEAP32 as Int32Array)[out / 4];
    const n = (m.HEAP32 as Int32Array)[out / 4 + 1];
    const ints = new Uint32Array((m.HEAP32 as Int32Array).slice(at / 4, at / 4 + n));
    m._free(at);
    return ints.length ? { ints, durationSec: pcm.durationSec } : undefined;
  } finally {
    m._free(out);
    m._free(buffer);
    if (ctx) m._chromaprint_free(ctx);
  }
}
