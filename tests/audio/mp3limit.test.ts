import { describe, expect, it } from 'vitest';
import { analyzeMp3 } from '../../src/core/audio/mp3decode';
import { loadMp3Encoder, Mp3StreamEncoder } from '../../src/core/audio/mp3encoder';
import { scanMp3 } from '../../src/core/audio/mp3frames';
import { applyGain, readGlobalGains } from '../../src/core/audio/mp3gain';
import { canLimit, limitedSteps } from '../../src/core/audio/mp3limit';
import { cutMp3 } from '../../src/core/audio/mp3cut';
import { bufferSource } from '../../src/core/audio/source';
import { synth } from './helpers';
import { blobBytes, concat } from './helpers';

await loadMp3Encoder();

/** Quiet speech-like tone with two loud places: 0.2 s near full scale at 3 s and 6 s. */
function quietWithPeaks(channels: 1 | 2 = 2): Uint8Array {
  const tone = synth(44100, [{ sec: 3, freq: 500, amp: 0.12 }, { sec: 0.2, freq: 500, amp: 0.9 }, { sec: 2.8, freq: 500, amp: 0.12 }, { sec: 0.2, freq: 500, amp: 0.9 }, { sec: 3, freq: 500, amp: 0.12 }]);
  const enc = new Mp3StreamEncoder({ inputChannels: channels, sampleRate: 44100, bitrateKbps: 160 });
  enc.push({ channels: channels === 2 ? [tone, tone] : [tone], sampleRate: 44100 });
  const frames = [...enc.takeOutput(), ...enc.finish()];
  return concat([enc.infoFrame(), ...frames]);
}

describe('limitedSteps', () => {
  it('raises everything but the loud places, and nothing clips', async () => {
    for (const channels of [1, 2] as const) {
      const src = bufferSource(quietWithPeaks(channels));
      const index = await scanMp3(src);
      const before = await analyzeMp3(src);
      expect(before.peaks).toHaveLength(before.power.length);
      expect(Math.max(...before.peaks!)).toBeCloseTo(before.peak!, 6);
      const steps = limitedSteps(index, before, 4);
      expect(steps).toHaveLength(index.frameCount * 2);
      const full = steps.filter((s) => s === 4).length / steps.length;
      expect(full).toBeGreaterThan(0.8);
      expect(Math.min(...steps)).toBe(0);
      // One step at a time.
      for (let g = 1; g < steps.length; g++) expect(Math.abs(steps[g] - steps[g - 1])).toBeLessThanOrEqual(1);
      const out = bufferSource(await blobBytes(await applyGain(src, index, steps)));
      const after = await analyzeMp3(out);
      expect(after.durationSec).toBe(before.durationSec);
      expect(after.peak!).toBeLessThan(1);
      // Away from the loud places: exactly 4 steps (6.02 dB) more power.
      expect(10 * Math.log10(after.power[100] / before.power[100])).toBeCloseTo(6.02, 1);
      expect(10 * Math.log10(after.power[450] / before.power[450])).toBeCloseTo(6.02, 1);
      // The loud place itself is as it was.
      expect(after.power[310] / before.power[310]).toBeCloseTo(1, 1);
    }
  });

  it('gives a cut file the same gains', async () => {
    const src = bufferSource(quietWithPeaks());
    const index = await scanMp3(src);
    const steps = limitedSteps(index, await analyzeMp3(src), 4);
    const whole = await blobBytes(await applyGain(src, index, steps));
    const parts = await cutMp3(src, index, [4], { gainSteps: steps });
    const wholeIndex = await scanMp3(bufferSource(whole));
    const gains: number[][] = [];
    for (const p of parts) {
      const b = await blobBytes(p);
      const i = await scanMp3(bufferSource(b));
      for (const o of i.frameOffsets.subarray(0, i.frameCount)) gains.push(readGlobalGains(b, o));
    }
    expect(gains).toEqual([...wholeIndex.frameOffsets.subarray(0, wholeIndex.frameCount)].map((o) => readGlobalGains(whole, o)));
  });
});

describe('canLimit', () => {
  it('leaves big changes and unknown peaks to the converter', () => {
    expect(canLimit(3, [1, 0.8])).toBe(true);
    expect(canLimit(8, [1])).toBe(false);
    expect(canLimit(8, [0.5])).toBe(true);
    expect(canLimit(3, [undefined])).toBe(false);
    expect(canLimit(0, [1])).toBe(false);
  });
});
