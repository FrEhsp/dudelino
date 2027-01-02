/**
 * Makes a quiet MP3 louder without converting it, although single loud
 * places leave no room: every granule (13 ms) gets the wanted global_gain
 * steps, and only the granules around a loud place get fewer, so nothing
 * clips. Like a limiter, but in the MP3's own steps of 1.5 dB: everything
 * outside those places keeps its samples exactly, only louder, and the file
 * is copied instead of decoded and encoded again.
 *
 * Neighbouring granules overlap in the decoder, and their aliasing only
 * cancels at the same gain. The gain therefore moves one step at a time:
 * down within a few granules before the loud place, up again slowly.
 */
import type { AudioAnalysis } from '../../platform/types';
import type { AlbumGain } from './loudness';
import { GAIN_STEP_DB } from './mp3gain';
import { leadingTrimSamples, type Mp3Index } from './mp3frames';

/** Highest sample peak (dBFS) the raised places may reach. Under 0 dB: where the gain moves, the aliasing adds a little. */
export const LIMIT_CEILING_DB = -0.5;
/** Granules per step on the way back up (about 50 ms). */
const RELEASE_GRANULES = 4;
/** More steps than this under the wanted gain at one place: the converter's finer limiter does it better. */
export const MAX_LIMIT_STEPS = 5;
/** Samples of one granule. */
const GRANULE = 576;
/** The polyphase filter spreads a granule's sound this far past its overlap. */
const FILTER_TAIL = 512;

/** Granules the MP3 has in a frame. */
export const granulesPerFrame = (index: Pick<Mp3Index, 'samplesPerFrame'>): 1 | 2 => (index.samplesPerFrame === 1152 ? 2 : 1);

/**
 * Steps an album's loudest place allows at most this many less than the
 * wanted ones, or the MP3s are better converted.
 */
export function canLimit(steps: number, peaks: readonly (number | undefined)[]): boolean {
  if (steps <= 0) return false;
  return peaks.every((p) => p !== undefined && steps - allowedSteps(p, steps) <= MAX_LIMIT_STEPS);
}

/**
 * A change that would convert the MP3s (`boosted`), without converting: their
 * loud places are raised less. The change as it is when their peaks are not
 * known or leave too little room.
 */
export function withoutConverting(gain: AlbumGain, analyses: readonly (Pick<AudioAnalysis, 'peak' | 'peaks'> | undefined)[]): AlbumGain {
  if (!gain.boosted) return gain;
  const steps = Math.round(gain.convertDb / GAIN_STEP_DB);
  if (!analyses.every((a) => a?.peaks) || !canLimit(steps, analyses.map((a) => a?.peak))) return gain;
  return { steps, convertDb: steps * GAIN_STEP_DB, shortfallDb: 0, quietDb: gain.quietDb, limited: true };
}

/** Steps a place with this sample peak can take, 0 (never quieter than it was) to `steps`. */
function allowedSteps(peak: number, steps: number): number {
  if (!(peak > 0)) return steps;
  const room = Math.floor((LIMIT_CEILING_DB - 20 * Math.log10(peak)) / GAIN_STEP_DB + 1e-9);
  return Math.max(0, Math.min(steps, room));
}

/**
 * The global_gain steps of every granule of the file, in order. The
 * analysis must be of the same file and bring its peaks per window.
 */
export function limitedSteps(index: Mp3Index, analysis: Pick<AudioAnalysis, 'peaks' | 'windowSec'>, steps: number): Int8Array {
  const { peaks, windowSec } = analysis;
  if (!peaks) throw new RangeError('limitedSteps needs the peaks per window');
  const count = index.frameCount * granulesPerFrame(index);
  const out = new Int8Array(count).fill(steps);
  const perWindow = windowSec * index.sampleRate;
  const trim = leadingTrimSamples(index);
  for (let g = 0; g < count; g++) {
    // Where the granule sounds in the decoded audio, one window more on each side.
    const from = Math.max(0, Math.floor((g * GRANULE - trim) / perWindow) - 1);
    const to = Math.min(peaks.length - 1, Math.floor(((g + 2) * GRANULE + FILTER_TAIL - trim) / perWindow) + 1);
    let peak = 0;
    for (let w = from; w <= to; w++) if (peaks[w] > peak) peak = peaks[w];
    out[g] = allowedSteps(peak, steps);
  }
  // Down before a loud place: one step per granule.
  for (let g = count - 2; g >= 0; g--) if (out[g] > out[g + 1] + 1) out[g] = out[g + 1] + 1;
  // Up again: one step every RELEASE_GRANULES.
  let held = 0;
  for (let g = 1; g < count; g++) {
    if (out[g] <= out[g - 1]) {
      held = out[g] < out[g - 1] ? 0 : held + 1;
    } else if (held + 1 >= RELEASE_GRANULES) {
      out[g] = out[g - 1] + 1;
      held = 0;
    } else {
      out[g] = out[g - 1];
      held++;
    }
  }
  return out;
}
