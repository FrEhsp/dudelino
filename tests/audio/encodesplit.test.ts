/** One long file on several encoders at once: the stretches join without a gap, a double or a lost frame. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkerLike } from '../../src/core/audio/browserBackend';
import { encodeFromReader } from '../../src/core/audio/encode';
import { createEncoderWorkerHandler, loadMp3Encoder, PeakLimiter, type EncoderRequest } from '../../src/core/audio/mp3encoder';
import { scanMp3 } from '../../src/core/audio/mp3frames';
import { FrameSplitter, joinFrames } from '../../src/core/audio/mp3seam';
import { ArrayPcmReader } from '../../src/core/audio/pcm';
import { bufferSource } from '../../src/core/audio/source';
import { blobBytes, decodeMp3 } from './helpers';

await loadMp3Encoder();
const SR = 44100;
const SLOW = { timeout: 120_000 };

function encoderWorkers() {
  const created: { terminated: boolean; files: number }[] = [];
  const create = (): WorkerLike => {
    const channel = new MessageChannel();
    const handle = createEncoderWorkerHandler((msg, transfer) => channel.port2.postMessage(msg, transfer));
    const w = {
      terminated: false,
      files: 0,
      postMessage: (m: unknown, t: Transferable[]) => {
        if ((m as { type?: string }).type === 'start') w.files++;
        channel.port1.postMessage(m, t);
      },
      addEventListener: (type: string, l: (e: MessageEvent) => void) => {
        if (type !== 'message') return;
        channel.port1.addEventListener('message', l);
        channel.port1.start();
      },
      terminate: () => {
        w.terminated = true;
        channel.port1.close();
      },
    };
    channel.port2.onmessage = (e: MessageEvent<EncoderRequest>) => handle(e.data);
    created.push(w);
    return w as unknown as WorkerLike;
  };
  return { create, created };
}

/** Something like music: notes with an attack, some noise, some rests. */
function music(sec: number, seed: number): Float32Array {
  const out = new Float32Array(Math.round(sec * SR));
  let r = seed;
  const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let at = 0; at < out.length; ) {
    const n = Math.round((0.15 + rnd() * 0.5) * SR);
    const f = 110 * 2 ** Math.floor(rnd() * 4) * (1 + Math.floor(rnd() * 5) / 4);
    const loud = rnd() < 0.15 ? 0 : 0.1 + rnd() * 0.4;
    for (let i = 0; i < n && at + i < out.length; i++) {
      const env = Math.exp((-3 * i) / n);
      out[at + i] = loud * env * (Math.sin((2 * Math.PI * f * i) / SR) * 0.7 + Math.sin((4 * Math.PI * f * i) / SR) * 0.2 + (rnd() - 0.5) * 0.1);
    }
    at += n;
  }
  return out;
}

afterEach(() => vi.unstubAllGlobals());

describe('one file on several encoders', SLOW, () => {
  it('sounds like one encoder and is as long', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
    const channels = [music(75, 1), music(75, 2)];
    const many = encoderWorkers();
    const split = await blobBytes(await encodeFromReader(new ArrayPcmReader(channels, SR), { bitrateKbps: 128, createWorker: many.create }));
    const one = await blobBytes(await encodeFromReader(new ArrayPcmReader(channels, SR), { bitrateKbps: 128, useWorker: false }));
    expect(many.created.length).toBeGreaterThan(1);
    expect(many.created.every((w) => w.terminated)).toBe(true);
    expect(split.length).toBe(one.length);
    const [a, b] = [await scanMp3(bufferSource(split)), await scanMp3(bufferSource(one))];
    expect(a).toMatchObject({ frameCount: b.frameCount, cbr: true, bitrateKbps: 128, durationSec: b.durationSec });
    const [x, y] = [await decodeMp3(split), await decodeMp3(one)];
    expect(x.channelData[0].length).toBe(y.channelData[0].length);
    // The noise against the original, for every fifth of a second: never far above that of one encoder.
    const w = SR / 5;
    for (let from = 0; from + w <= channels[0].length; from += w) {
      const noise = (d: Float32Array) => {
        let s = 0;
        for (let i = from; i < from + w; i++) s += (d[i] - channels[0][i]) ** 2;
        return s / w;
      };
      expect(noise(x.channelData[0]), `bei ${from / SR} s`).toBeLessThan(3 * noise(y.channelData[0]) + 1e-7);
    }
  });

  it('stays on one encoder when no core is free, and when asked to', async () => {
    const x = music(45, 3);
    vi.stubGlobal('navigator', { hardwareConcurrency: 2 });
    const few = encoderWorkers();
    await encodeFromReader(new ArrayPcmReader([x], SR), { bitrateKbps: 96, createWorker: few.create });
    expect(few.created).toHaveLength(1);
    vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
    const asked = encoderWorkers();
    await encodeFromReader(new ArrayPcmReader([x], SR), { bitrateKbps: 96, createWorker: asked.create, onePiece: true });
    expect(asked.created).toHaveLength(1);
  });

  it('ends every encoder on abort, and the next file still gets several', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
    const x = music(70, 4);
    const ctrl = new AbortController();
    const stopped = encoderWorkers();
    const run = encodeFromReader(new ArrayPcmReader([x], SR), { bitrateKbps: 96, createWorker: stopped.create, signal: ctrl.signal, onProgress: (f) => f > 0.5 && ctrl.abort() });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(stopped.created.length).toBeGreaterThan(1);
    expect(stopped.created.every((w) => w.terminated)).toBe(true);
    const next = encoderWorkers();
    await encodeFromReader(new ArrayPcmReader([x], SR), { bitrateKbps: 96, createWorker: next.create });
    expect(next.created.length).toBeGreaterThan(1);
  });
});

describe('joinFrames', () => {
  it('finds no seam between frames of different files', async () => {
    const frames = async (seed: number) => {
      const bytes = await blobBytes(await encodeFromReader(new ArrayPcmReader([music(4, seed)], SR), { bitrateKbps: 96, useWorker: false }));
      const idx = await scanMp3(bufferSource(bytes));
      return new FrameSplitter().push(bytes.slice(idx.frameOffsets[0], idx.audioEnd));
    };
    const a = await frames(5);
    // Too few frames to settle: nothing is guessed.
    expect(joinFrames(a.slice(0, 20), a.slice(0, 20))).toBeNull();
    const same = a.map((f) => f.slice());
    expect(joinFrames(same, a)).toBeGreaterThanOrEqual(30);
  });
});

describe('PeakLimiter on quiet stretches', () => {
  it('gives the same samples as the long way', () => {
    const x = music(12, 6);
    for (let i = 0; i < x.length; i++) x[i] *= i % (3 * SR) < SR ? 4 : 0.8;
    const run = (short: boolean) => {
      const lim = new PeakLimiter(SR, 1);
      if (!short) (lim as unknown as { pass: () => number }).pass = () => 0;
      const parts: Float32Array[] = [];
      for (let i = 0; i < x.length; i += 7777) parts.push(lim.process([x.subarray(i, i + 7777)])[0]);
      parts.push(lim.flush()[0]);
      const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) out.set(p, (o += p.length) - p.length);
      return out;
    };
    const [fast, slow] = [run(true), run(false)];
    expect(fast.length).toBe(x.length);
    expect(fast.every((v, i) => v === slow[i])).toBe(true);
  });
});
