/**
 * Files that stop before their end: a download that broke off keeps the
 * header of the whole file, so it says 3:00 and plays 1:00. Compares what
 * the header says with what is there. MP3s are compared while their frames
 * are looked at (Mp3Check.announcedSec); this is for the other formats.
 * Reads a few KiB. Ogg and ADTS files say nowhere how long they should be.
 */
import type { ByteSource } from '../../platform/types';
import { isAbortError } from './errors';
import { parseFlacFrameHeader, parseStreamInfo } from './flac';
import { measureTags } from './id3';
import { cutOffAt, type CutOff } from './mp3frames';
import { readRange } from './source';
import { probeWav } from './wav';

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/** Whether a FLAC, WAV or MP4 file breaks off. `durationSec`: the playing time its header gives. */
export async function cutOffOf(source: ByteSource, durationSec: number | undefined): Promise<CutOff | undefined> {
  try {
    const start = (await measureTags(source)).audioStart;
    const head = await readRange(source, start, 12);
    if (ascii(head, 0, 4) === 'fLaC') return await flac(source, start);
    if (/^(?:RIFF|RF64|BW64)$/.test(ascii(head, 0, 4))) return await wav(source);
    if (ascii(head, 4, 8) === 'ftyp' && durationSec) return await mp4(source, durationSec);
  } catch (e) {
    if (isAbortError(e)) throw e;
    // Whether it can be read at all, others find out.
  }
  return undefined;
}

/** The number in the last frame header, against the sample count in STREAMINFO. */
async function flac(source: ByteSource, start: number): Promise<CutOff | undefined> {
  const info = parseStreamInfo(await readRange(source, start + 8, 34), 0);
  if (!info.totalSamples || !info.sampleRate) return undefined;
  const length = Math.min(source.size - start, Math.max(256 << 10, info.maxFrameSize * 3));
  const b = await readRange(source, source.size - length, length);
  for (let i = b.length - 6; i >= 0; i--) {
    const h = parseFlacFrameHeader(b, i, info);
    if (!h) continue;
    const first = h.variable ? h.number : h.number * info.maxBlockSize;
    // The last frame may be broken itself: it counts as there.
    return cutOffAt((first + h.blockSize) / info.sampleRate, info.totalSamples / info.sampleRate);
  }
  return undefined;
}

async function wav(source: ByteSource): Promise<CutOff | undefined> {
  const info = await probeWav(source);
  const b = await readRange(source, info.dataOffset - 4, 4);
  const said = (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
  // Programs that write while they record leave the size at its highest.
  if (said >= 0x7ffff000) return undefined;
  return cutOffAt(info.durationSec, said / info.blockAlign / info.sampleRate);
}

/** The audio box ("mdat") is longer than the file: the time by its share, a constant bitrate assumed. */
async function mp4(source: ByteSource, durationSec: number): Promise<CutOff | undefined> {
  for (let pos = 0, guard = 0; pos + 8 <= source.size && guard < 1000; guard++) {
    const h = await readRange(source, pos, 16);
    let size = u32be(h, 0);
    if (size === 1 && h.length >= 16) size = u32be(h, 8) * 2 ** 32 + u32be(h, 12);
    if (size < 8) return undefined;
    if (pos + size > source.size) return ascii(h, 4, 8) === 'mdat' ? cutOffAt((durationSec * (source.size - pos)) / size, durationSec) : undefined;
    pos += size;
  }
  return undefined;
}
