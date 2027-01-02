/**
 * Joins MP3 frames of one file that several encoders made, each a stretch of
 * it (encode.ts): that way a long title uses more than one processor core.
 *
 * The stretches overlap. An encoder that starts in the middle settles within
 * a second or two and then makes the same frames as the one before it, mostly
 * byte for byte. Somewhere in the overlap the file changes from one to the
 * other, without anything added or left out:
 *
 * - both use the same window shapes around that frame, so its first half
 *   fits the second half of the frame before (the transform overlaps);
 * - the frame's data starts in the frames before it ("bit reservoir"): the
 *   earlier encoder left at least as much room there, and the bytes move over.
 *
 * Both hold in every file tried; where they do not, joinFrames answers null
 * and the file is encoded in one piece.
 */
import { AudioError } from './errors';
import { decodeHeader, readU32 } from './mp3frames';

/** Frames at the start of a stretch that are not used: its encoder and limiter have not settled. */
export const SETTLE_FRAMES = 30;

/** Frames at the end of a stretch that miss what follows. */
const TAIL_FRAMES = 6;

/** Cuts the bytes of an encoder into frames, wherever its blocks end. */
export class FrameSplitter {
  private rest: Uint8Array | null = null;

  push(bytes: Uint8Array): Uint8Array[] {
    let b = bytes;
    if (this.rest) {
      b = new Uint8Array(this.rest.length + bytes.length);
      b.set(this.rest);
      b.set(bytes, this.rest.length);
      this.rest = null;
    }
    const out: Uint8Array[] = [];
    let p = 0;
    while (p + 4 <= b.length) {
      const h = decodeHeader(readU32(b, p));
      if (!h) throw new AudioError('decode-failed', undefined, { cause: new Error('Encoder produced an invalid frame') });
      if (p + h.frameLength > b.length) break;
      out.push(b.subarray(p, p + h.frameLength));
      p += h.frameLength;
    }
    if (p < b.length) this.rest = b.slice(p);
    return out;
  }
}

/** Side information of a frame as LAME makes them here (MPEG-1 Layer III without checksum), or null. */
function sideOf(f: Uint8Array): { reservoir: number; shapes: number; data: number } | null {
  if ((f[1] & 0xff) !== 0xfb) return null;
  const channels = f[3] >> 6 === 3 ? 1 : 2;
  const bits = (at: number, n: number) => {
    let v = 0;
    for (let p = at; p < at + n; p++) v = (v << 1) | ((f[4 + (p >> 3)] >> (7 - (p & 7))) & 1);
    return v;
  };
  // main_data_begin (9), private bits (5 or 3), scfsi (4 per channel), then 59 bits per granule and channel.
  const first = 9 + (channels === 1 ? 5 : 3) + 4 * channels;
  let shapes = 0;
  for (let g = 0; g < 2 * channels; g++) {
    // part2_3_length (12), big_values (9), global_gain (8), scalefac_compress (4), window_switching_flag, block_type (2), mixed_block_flag.
    const at = first + 59 * g + 33;
    shapes = (shapes << 4) | (bits(at, 1) ? 8 | bits(at + 1, 3) : 0);
  }
  return { reservoir: bits(0, 9), shapes, data: 4 + (channels === 1 ? 17 : 32) };
}

function same(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Where `next` takes over from `before`; `before[0]` and `next[0]` are the
 * same frame of the file. Returns how many frames of `before` stay, with the
 * takeover's data moved into the last of them; null when nothing fits.
 */
export function joinFrames(before: readonly Uint8Array[], next: readonly Uint8Array[]): number | null {
  const end = Math.min(before.length, next.length) - TAIL_FRAMES;
  let equalRoom = -1;
  let moreRoom = -1;
  let found = -1;
  for (let k = SETTLE_FRAMES; k < end && found < 0; k++) {
    if (same(before[k], next[k]) && same(before[k + 1], next[k + 1]) && same(before[k + 2], next[k + 2])) found = k;
    if (equalRoom >= 0) continue;
    const [a0, b0, a, b] = [sideOf(before[k - 1]), sideOf(next[k - 1]), sideOf(before[k]), sideOf(next[k])];
    if (!a0 || !b0 || !a || !b) return null;
    if (a0.shapes !== b0.shapes || a.shapes !== b.shapes || a.reservoir < b.reservoir) continue;
    if (a.reservoir === b.reservoir) equalRoom = k;
    else if (moreRoom < 0) moreRoom = k;
  }
  const at = found >= 0 ? found : equalRoom >= 0 ? equalRoom : moreRoom;
  if (at < 0) return null;
  const side = sideOf(next[at]);
  if (!side) return null;
  let left = side.reservoir;
  // Both were made at the same bitrate from the same place on: their frames are equally long.
  for (let k = at - 1; left > 0; k--) {
    if (k < 0 || before[k].length !== next[k].length) return null;
    const n = Math.min(left, next[k].length - side.data);
    before[k].set(next[k].subarray(next[k].length - n), before[k].length - n);
    left -= n;
  }
  return at;
}
