/**
 * MP3 encoding for files that are not MP3 yet (M4B, FLAC, WAV…).
 *
 * - Mp3StreamEncoder (mp3encoder.ts, re-exported here): the synchronous
 *   encoder (LAME as WebAssembly): push PCM at 44.1 kHz, get MP3 frames; optional mono
 *   downmix, gain and a look-ahead true-peak limiter against clipping.
 * - encodeFromReader: encodes a whole PcmReader, in a Web Worker
 *   (encode.worker.ts) when the environment has workers, inline otherwise.
 * - convertToMp3: the complete job for one file with any AudioBackend:
 *   decode, resample to 44.1 kHz, optional mono, gain for a loudness target,
 *   small ID3 tag, and an "Info" frame with the LAME encoder delay and
 *   padding, so decoded time 0 is the first input sample and cut positions
 *   from the source's analysis apply unchanged to the MP3.
 * - convertToMp3Parts: converting and splitting in one go, with sample-exact
 *   cuts and several parts encoded at the same time. Encoding is the slow step
 *   (about 60× realtime for mono 64 kbps, 40× for stereo 128 kbps per core),
 *   so this is the fast way for long audiobooks. The parts are made roughly
 *   in order, so a consumer that writes them in order never waits long and
 *   can keep the number of finished parts in memory small (beforePart).
 * - One long file uses the cores nobody else needs, too: its stretches are
 *   encoded at the same time and joined between two frames (mp3seam.ts).
 * - The desktop versions convert in their own program part instead, where the
 *   backend offers it (convertNatively): the same steps, but the sound never
 *   passes through this side.
 */
import type { AudioAnalysis, AudioBackend, ByteSource, Mp3Reader, PcmChunk, PcmReader } from '../../platform/types';
import type { WorkerLike } from './browserBackend';
import { abortable, AudioError, checkAborted, deserializeError, isAbortError } from './errors';
import { buildSmallId3, type SmallTags } from './id3';
import { playbackLufs } from './loudness';
import { crc16Arc } from './bits';
import { createMp3StreamEncoder, effectiveBitrate, encoderInfoFrame, MP3_SAMPLE_RATE, type Mp3StreamEncoder, type EncoderRequest, type EncoderResponse, type Mp3EncoderOptions } from './mp3encoder';
import { decodeHeader, readU32 } from './mp3frames';
import { FrameSplitter, joinFrames } from './mp3seam';
import { withSampleRate } from './pcm';
import { BlobCollector, transferList } from './source';

export {
  createEncoderWorkerHandler,
  bitrateFor,
  effectiveBitrate,
  LAME_ENCODER_DELAY,
  loadMp3Encoder,
  minBitrateFor,
  MP3_SAMPLE_RATE,
  Mp3StreamEncoder,
  PeakLimiter,
  type EncoderRequest,
  type EncoderResponse,
  type LimiterOptions,
  type Mp3EncoderOptions,
} from './mp3encoder';

/** The encoder as the pipeline sees it: inline or in a worker. start() begins the next file. */
interface EncoderSink {
  /** Runs beside this thread: several of them get more done than one. */
  readonly apart: boolean;
  start(options: Mp3EncoderOptions): Promise<void>;
  push(chunk: PcmChunk): Promise<Uint8Array[]>;
  finish(): Promise<{ frames: Uint8Array[]; info: Uint8Array }>;
  close(): void;
}

class InlineSink implements EncoderSink {
  readonly apart = false;
  private enc: Mp3StreamEncoder | null = null;

  async start(options: Mp3EncoderOptions): Promise<void> {
    this.enc = await createMp3StreamEncoder(options);
  }

  private encoder(): Mp3StreamEncoder {
    if (!this.enc) throw new AudioError('worker-failed');
    return this.enc;
  }

  async push(chunk: PcmChunk): Promise<Uint8Array[]> {
    const enc = this.encoder();
    enc.push(chunk);
    return enc.takeOutput();
  }

  async finish(): Promise<{ frames: Uint8Array[]; info: Uint8Array }> {
    const enc = this.encoder();
    const frames = enc.finish();
    return { frames, info: enc.infoFrame() };
  }

  close(): void {
    this.enc = null;
  }
}

class WorkerSink implements EncoderSink {
  readonly apart = true;
  private seq = 0;
  private readonly waiting = new Map<number, { resolve: (m: EncoderResponse) => void; reject: (e: Error) => void }>();
  private failure: Error | null = null;

  constructor(private readonly worker: WorkerLike) {
    worker.addEventListener('message', (e: MessageEvent) => {
      const msg = e.data as EncoderResponse;
      const w = this.waiting.get(msg.seq);
      if (msg.type === 'error') {
        const err = deserializeError(msg.error);
        if (w) {
          this.waiting.delete(msg.seq);
          w.reject(err);
        } else this.fail(err);
        return;
      }
      if (w) {
        this.waiting.delete(msg.seq);
        w.resolve(msg);
      }
    });
    worker.addEventListener('error', (e: Event) => this.fail(new AudioError('worker-failed', undefined, { cause: e })));
  }

  private fail(err: Error): void {
    this.failure ??= err;
    for (const w of this.waiting.values()) w.reject(err);
    this.waiting.clear();
  }

  async start(options: Mp3EncoderOptions): Promise<void> {
    if (this.failure) throw this.failure;
    this.worker.postMessage({ type: 'init', options } satisfies EncoderRequest, []);
  }

  private request(msg: EncoderRequest, transfer: Transferable[], seq: number): Promise<EncoderResponse> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      this.waiting.set(seq, { resolve, reject });
      this.worker.postMessage(msg, transfer);
    });
  }

  async push(chunk: PcmChunk): Promise<Uint8Array[]> {
    const seq = ++this.seq;
    const r = await this.request({ type: 'push', seq, channels: chunk.channels, sampleRate: chunk.sampleRate }, transferList(chunk.channels), seq);
    return r.type === 'frames' ? r.frames : [];
  }

  async finish(): Promise<{ frames: Uint8Array[]; info: Uint8Array }> {
    const seq = ++this.seq;
    const r = await this.request({ type: 'finish', seq }, [], seq);
    if (r.type !== 'done') throw new AudioError('worker-failed');
    return { frames: r.frames, info: r.info };
  }

  close(): void {
    this.worker.terminate();
    this.fail(new DOMException('Abgebrochen.', 'AbortError'));
  }
}

function defaultEncoderWorker(): WorkerLike {
  return new Worker(new URL('./encode.worker.ts', import.meta.url), { type: 'module' });
}

export interface EncodeOptions {
  /** Default 128 kbps (raised to 64 mono / 112 stereo, see effectiveBitrate). */
  bitrateKbps?: number;
  /** Mix down to mono (speech). */
  mono?: boolean;
  /** Volume change in dB before encoding (the true peak is limited to -1.5 dBTP, see LIMITER_CEILING_DB). */
  gainDb?: number;
  /** Small text tag for the start of the file. */
  tags?: SmallTags;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Encode in a Web Worker; default: whenever the environment has `Worker`. */
  useWorker?: boolean;
  /** Starts the encoder worker (default: the bundled encode.worker.ts). */
  createWorker?: () => WorkerLike;
  /** One encoder from start to end, also with cores to spare. */
  onePiece?: boolean;
}

/** PCM blocks sent to the encoder at once (about 1.5 s). */
const ENCODE_BLOCK = 65536;

/** A platform without Web Workers (GJS) can bring its own: a factory that may answer null (then inline). */
let platformEncoderWorker: (() => WorkerLike | null) | null = null;
export function setEncoderWorkerFactory(f: (() => WorkerLike | null) | null): void {
  platformEncoderWorker = f;
}

function createSink(opts: { useWorker?: boolean; createWorker?: () => WorkerLike }): EncoderSink {
  if (opts.useWorker === undefined && !opts.createWorker && typeof Worker === 'undefined' && platformEncoderWorker) {
    const w = platformEncoderWorker();
    if (w) return new WorkerSink(w);
  }
  const useWorker = opts.useWorker ?? (typeof Worker !== 'undefined' || opts.createWorker !== undefined);
  return useWorker ? new WorkerSink((opts.createWorker ?? defaultEncoderWorker)()) : new InlineSink();
}

function encoderOptions(opts: EncodeOptions, inputChannels: number): Mp3EncoderOptions {
  return {
    inputChannels,
    sampleRate: MP3_SAMPLE_RATE,
    bitrateKbps: opts.bitrateKbps ?? 128,
    mono: opts.mono ?? false,
    gainDb: opts.gainDb ?? 0,
  };
}

function asAudioError(err: unknown): unknown {
  if (isAbortError(err) || err instanceof AudioError) return err;
  return new AudioError('decode-failed', undefined, { cause: err });
}

/** The encoders of one job: used again for its next file or stretch, ended with it. */
class SinkPool {
  private readonly idle: EncoderSink[] = [];
  private readonly all: EncoderSink[] = [];

  constructor(private readonly opts: { useWorker?: boolean; createWorker?: () => WorkerLike }) {}

  take(): EncoderSink {
    const free = this.idle.pop();
    if (free) return free;
    const sink = createSink(this.opts);
    this.all.push(sink);
    return sink;
  }

  give(sink: EncoderSink): void {
    this.idle.push(sink);
  }

  close(): void {
    for (const s of this.all.splice(0)) s.close();
    this.idle.length = 0;
  }
}

/** Encoders at work now, over all files. */
let encoding = 0;

/** So many encoders at once: every file has one, long files take the rest. */
function maxEncoding(): number {
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
  return cores < 6 ? Math.max(1, cores - 1) : Math.min(6, cores - 2);
}

const FRAME = 1152;
/** After so many frames the padding of 44.1 kHz frames repeats: an encoder that starts there makes frames of the same lengths. */
const PERIOD = 49;
/** Shortest stretch one encoder makes (20 s), and how far it runs on beside the next one (3.4 s). */
const STRETCH = 16 * PERIOD * FRAME;
const OVERLAP = 130 * FRAME;

/** The stretches do not fit together: the file has to be encoded in one piece. */
class SeamError extends Error {}

/** An MP3 file as it grows: collects frames and counts what its "Info" frame has to say. */
class Mp3File {
  private readonly out = new BlobCollector();
  private readonly channels: 1 | 2;
  private first: ReturnType<typeof decodeHeader> = null;
  private frames = 0;
  private musicCrc = 0;

  constructor(private readonly options: { mono?: boolean; inputChannels: number; bitrateKbps?: number }) {
    this.channels = options.mono || options.inputChannels === 1 ? 1 : 2;
  }

  /** `count` whole frames, one after the other in `bytes`. */
  add(bytes: Uint8Array, count: number): void {
    if (!count) return;
    this.first ??= decodeHeader(readU32(bytes, 0));
    this.frames += count;
    this.musicCrc = crc16Arc(bytes, 0, bytes.length, this.musicCrc);
    this.out.push([bytes]);
  }

  /** [tag] [Info frame with LAME delay/padding] [frames], for so many samples of sound. */
  finish(tag: Uint8Array | null, samples: number): Blob {
    const info = encoderInfoFrame({
      sampleRate: MP3_SAMPLE_RATE,
      channels: this.channels,
      bitrateKbps: effectiveBitrate(this.options.bitrateKbps ?? 128, this.channels, MP3_SAMPLE_RATE),
      first: this.first,
      frames: this.frames,
      audioBytes: this.out.bytes,
      musicCrc: this.musicCrc,
      samples,
    });
    return this.out.toBlob([tag ?? new Uint8Array(0), info]);
  }
}

/** One encoder's stretch of the file. */
interface Stretch {
  sink: EncoderSink;
  /** Its first sample in the file. */
  start: number;
  /** Blocks on their way through the encoder. */
  inFlight: number;
  /** Frames made and not yet in the file; the first is frame `from` of the stretch. */
  frames: Uint8Array[];
  from: number;
  splitter: FrameSplitter;
  done: boolean;
}

interface EncodeJob {
  sinks: SinkPool;
  options: Mp3EncoderOptions;
  tag: Uint8Array | null;
  signal: AbortSignal | undefined;
  onSamples: (n: number) => void;
  /** How long it gets, in samples: worth more than one encoder? Without it there is only one. */
  expected?: number;
}

/**
 * Encodes what `pull` delivers (44.1 kHz) into one file:
 * [tag] [Info frame with LAME delay/padding] [frames]. A few blocks stay in
 * flight, so decoding and encoding overlap; the results stay in order.
 *
 * With free cores the next stretch starts on another encoder while this one
 * is still busy; both get the overlap, and the file goes over where they
 * agree. Without, the encoder just goes on, and nothing is done twice.
 */
async function encodePcm(pull: (maxFrames: number) => Promise<PcmChunk | null>, job: EncodeJob): Promise<Blob> {
  const { sinks, options, signal } = job;
  const file = new Mp3File(options);
  const stretches: Stretch[] = [];
  let failure: { error: unknown } | null = null;
  let wake: (() => void) | null = null;
  let pos = 0;

  const signalAll = () => {
    wake?.();
    wake = null;
  };
  const fail = (error: unknown) => {
    failure ??= { error };
    signalAll();
  };
  /** Waits until an encoder has answered. */
  const settle = async () => {
    if (!failure) await new Promise<void>((resolve) => (wake = resolve));
    check();
  };
  const check = () => {
    checkAborted(signal);
    if (failure) throw failure.error;
  };

  /** The first `n` frames of the first stretch go into the file. */
  const emit = (n: number) => {
    const s = stretches[0];
    if (n <= 0) return;
    const taken = s.frames.splice(0, n);
    s.from += taken.length;
    const bytes = new Uint8Array(taken.reduce((sum, f) => sum + f.length, 0));
    let o = 0;
    for (const f of taken) {
      bytes.set(f, o);
      o += f.length;
    }
    file.add(bytes, taken.length);
  };

  /** Moves what is certain into the file. */
  const advance = () => {
    for (;;) {
      const [s, next] = stretches;
      if (!next) return emit(s.frames.length);
      const seam = (next.start - s.start) / FRAME;
      emit(Math.min(s.frames.length, seam - s.from));
      if (!s.done || (!next.done && next.frames.length < OVERLAP / FRAME)) return;
      const keep = s.from === seam ? joinFrames(s.frames, next.frames) : null;
      if (keep === null) throw new SeamError();
      emit(keep);
      stretches.shift();
      next.frames.splice(0, keep);
      next.from = keep;
    }
  };

  const take = (s: Stretch, frames: Uint8Array[]) => {
    if (failure) return;
    for (const f of frames) s.frames.push(...s.splitter.push(f));
    advance();
    signalAll();
  };
  const open = async (): Promise<Stretch> => {
    const sink = sinks.take();
    encoding++;
    const s: Stretch = { sink, start: pos, inFlight: 0, frames: [], from: 0, splitter: new FrameSplitter(), done: false };
    stretches.push(s);
    await sink.start(options);
    return s;
  };
  const push = (s: Stretch, chunk: PcmChunk) => {
    s.inFlight++;
    s.sink.push(chunk).then((frames) => {
      s.inFlight--;
      take(s, frames);
    }).catch(fail);
  };
  const release = (s: Stretch) => {
    if (s.done) return;
    s.done = true;
    encoding--;
  };
  const finish = (s: Stretch) => {
    s.sink.finish().then(({ frames }) => {
      release(s);
      sinks.give(s.sink);
      take(s, frames);
    }).catch(fail);
  };

  const all: Stretch[] = [];
  try {
    let current = await open();
    all.push(current);
    /** The one before, while it runs on beside `current`. */
    let before: Stretch | null = null;
    // Not for the last bit of a file: the next stretch has to be longer than the overlap.
    const more = () => current.sink.apart && encoding < maxEncoding() && pos + STRETCH / 2 < (job.expected ?? 0);
    for (;;) {
      check();
      if (before && pos >= current.start + OVERLAP) {
        finish(before);
        before = null;
      }
      if (!before && pos >= current.start + STRETCH && pos % (PERIOD * FRAME) === 0 && more()) {
        before = current;
        current = await open();
        all.push(current);
      }
      // A stretch that others can follow is handed over at once, so the next one can start.
      while (current.inFlight > 3 && !(more() && pos < current.start + STRETCH + PERIOD * FRAME)) await settle();
      const boundary = before ? current.start + OVERLAP : Math.max(current.start + STRETCH, (Math.floor(pos / (PERIOD * FRAME)) + 1) * PERIOD * FRAME);
      const chunk = await pull(Math.min(ENCODE_BLOCK, boundary - pos));
      if (!chunk) break;
      const n = chunk.channels[0]?.length ?? 0;
      if (n === 0) continue;
      pos += n;
      if (before) push(before, { ...chunk, channels: chunk.channels.map((c) => c.slice()) });
      push(current, chunk);
      job.onSamples(n);
    }
    check();
    if (pos === 0) throw new AudioError('no-audio');
    if (before) finish(before);
    finish(current);
    while (stretches.length > 1 || !stretches[0].done) await settle();
    advance();
  } finally {
    for (const s of all) release(s);
  }
  return file.finish(job.tag, pos);
}

/**
 * Encodes everything a PcmReader delivers into one MP3 file:
 * [small ID3 tag] [Info frame with LAME delay/padding] [frames]. The reader
 * is resampled to 44.1 kHz when needed, read to the end and closed.
 */
export async function encodeFromReader(reader: PcmReader, opts: EncodeOptions = {}): Promise<Blob> {
  const { signal, onProgress } = opts;
  const source = withSampleRate(reader, MP3_SAMPLE_RATE);
  const sinks = new SinkPool(opts);
  const expected = Math.max(1, source.durationSec * MP3_SAMPLE_RATE);
  let done = 0;
  try {
    const tag = opts.tags ? buildSmallId3(opts.tags) : null;
    const onSamples = (n: number) => {
      done += n;
      onProgress?.(Math.min(0.99, done / expected));
    };
    const options = encoderOptions(opts, source.channels);
    const blob = await encodePcm((n) => source.next(n), { sinks, options, tag, signal, onSamples, expected: opts.onePiece ? undefined : expected });
    onProgress?.(1);
    return blob;
  } catch (err) {
    if (err instanceof SeamError) throw err;
    throw asAudioError(err);
  } finally {
    sinks.close();
    await source.close().catch(() => undefined);
  }
}

export interface ConvertOptions extends EncodeOptions {
  /**
   * Loudness target in LUFS (e.g. -18). The file's loudness comes from
   * `analysis` or is measured first (one extra decoding pass). Mono sources
   * count as heard on a player (see playbackLufs).
   */
  targetLufs?: number;
  /** backend.analyze() result for this input, when already at hand. */
  analysis?: AudioAnalysis;
  /** Largest boost for the loudness target in dB (default 20). */
  maxBoostDb?: number;
}

/** Share of the progress bar for measuring the loudness first. */
const ANALYSIS_SHARE = 0.3;

/** Gain for the loudness target plus opts.gainDb; measures the file when no analysis was given. */
async function gainFor(backend: AudioBackend, input: ByteSource, opts: ConvertOptions): Promise<{ gainDb: number; analysis?: AudioAnalysis; measured: boolean }> {
  let gainDb = opts.gainDb ?? 0;
  let analysis = opts.analysis;
  let measured = false;
  if (opts.targetLufs !== undefined) {
    if (!analysis) {
      measured = true;
      analysis = await backend.analyze(input, (f) => opts.onProgress?.(f * ANALYSIS_SHARE), opts.signal);
    }
    const current = playbackLufs(analysis);
    if (current !== undefined) gainDb += Math.max(-30, Math.min(opts.maxBoostDb ?? 20, opts.targetLufs - current));
  }
  return { gainDb, analysis, measured };
}

interface NativeJob {
  cuts: readonly number[];
  gainDb: number;
  /** Asked before the frames of a part are fetched. */
  before?: (part: number) => Promise<void> | undefined;
  tag: (part: number) => Uint8Array | null;
  /** Samples encoded and to encode over all parts; samples of `part` that are here. */
  onProgress: (encoded: number, total: number, part: number, partSamples: number) => void;
  onPart: (part: number, blob: Blob) => void;
}

/**
 * Lets the backend convert the file, where it can (AudioBackend.toMp3), and
 * tells how many parts it made. When it cannot or something goes wrong, the
 * usual way makes the rest, and tells what is wrong with the file if it fails
 * as well.
 */
async function convertNatively(backend: AudioBackend, input: ByteSource, opts: ConvertOptions, job: NativeJob): Promise<number> {
  if (!backend.toMp3 || opts.useWorker !== undefined || opts.createWorker || opts.onePiece) return 0;
  const kbps = opts.bitrateKbps ?? 128;
  const { signal } = opts;
  let reader: Mp3Reader | undefined;
  let handedOver = 0;
  try {
    const settings = { cuts: [...job.cuts], monoKbps: effectiveBitrate(kbps, 1), stereoKbps: effectiveBitrate(kbps, 2), mono: opts.mono ?? false, gainDb: job.gainDb };
    reader = await backend.toMp3(input, settings, signal);
    let part = -1;
    let file: Mp3File | null = null;
    let samples = 0;
    for (;;) {
      checkAborted(signal);
      if (!file) {
        const allowed = job.before?.(part + 1);
        if (allowed) await abortable(allowed, signal);
      }
      const piece = await reader.next();
      if (!piece) break;
      if (piece.frames.length) {
        const count = new FrameSplitter().push(piece.frames).length;
        if (piece.part !== part || !file) {
          part = piece.part;
          samples = 0;
          file = new Mp3File({ inputChannels: decodeHeader(readU32(piece.frames, 0))?.channelMode === 3 ? 1 : 2, bitrateKbps: kbps });
        }
        file.add(piece.frames, count);
        samples += count * FRAME;
      }
      job.onProgress(piece.encoded, Math.max(1, reader.durationSec * MP3_SAMPLE_RATE), Math.max(0, part), samples);
      if (piece.samples === undefined || !file) continue;
      job.onPart(part, file.finish(job.tag(part), piece.samples));
      handedOver++;
      file = null;
    }
  } catch (e) {
    checkAborted(signal);
    if (isAbortError(e)) throw e;
  } finally {
    await reader?.close().catch(() => undefined);
  }
  return handedOver;
}

/**
 * Converts any file the backend can decode into an MP3 for the SD card:
 * 44.1 kHz, constant bitrate, optional mono, loudness target, small tag.
 * Pass the browser backend (createBrowserAudioBackend) or the desktop one.
 */
export async function convertToMp3(backend: AudioBackend, input: ByteSource, opts: ConvertOptions = {}): Promise<Blob> {
  const { gainDb, measured } = await gainFor(backend, input, opts);
  checkAborted(opts.signal);
  const base = measured ? ANALYSIS_SHARE : 0;
  let made: Blob | undefined;
  await convertNatively(backend, input, opts, {
    cuts: [],
    gainDb,
    tag: () => (opts.tags ? buildSmallId3(opts.tags) : null),
    onProgress: (encoded, total) => opts.onProgress?.(base + Math.min(0.99, encoded / total) * (1 - base)),
    onPart: (_, blob) => (made = blob),
  });
  if (made) {
    opts.onProgress?.(1);
    return made;
  }
  const encode = async (onePiece?: boolean) =>
    encodeFromReader(await backend.openPcm(input, { targetSampleRate: MP3_SAMPLE_RATE, signal: opts.signal }), {
      ...opts,
      gainDb,
      onePiece,
      onProgress: opts.onProgress ? (f) => opts.onProgress?.(base + f * (1 - base)) : undefined,
    });
  return encode(opts.onePiece).catch((e: unknown) => (e instanceof SeamError ? encode(true) : Promise.reject(e)));
}

export interface ConvertPartsOptions extends Omit<ConvertOptions, 'tags'> {
  /** Small ID3 tag for each part (e.g. from buildSmallId3), or null for none. */
  tagFor?: (partIndex: number, partCount: number) => Uint8Array | null;
  /**
   * Parts encoded at the same time (default: processor cores - 1, 1 to 4).
   * Each lane takes the next part nobody works on yet. It decodes the file
   * from the start and skips the parts of the other lanes, which costs
   * little next to encoding.
   */
  parallel?: number;
  /**
   * Receives every part as soon as it is done, so it can be written while
   * the others are still being encoded. Parts of different lanes arrive out
   * of order. With onPart the parts are not kept, and the result is empty.
   */
  onPart?: (partIndex: number, blob: Blob) => void;
  /** 0..1 of a part encoded so far. */
  onPartProgress?: (partIndex: number, fraction: number) => void;
  /**
   * Asked before a part is encoded; its lane waits for the promise. A
   * consumer that takes the parts in order resolves it when part
   * `partIndex - n` has been taken, so at most n finished parts wait for it.
   */
  beforePart?: (partIndex: number) => Promise<void>;
}

/** PCM of one reader, handed out up to given sample positions. */
class RangeCursor {
  pos = 0;
  private carry: Float32Array[] | null = null;

  constructor(private readonly reader: PcmReader) {}

  /** The next block that ends at or before `end` (absolute sample position); null at `end` or at the end of the stream. */
  async next(maxFrames: number, end: number): Promise<PcmChunk | null> {
    const room = end - this.pos;
    if (room <= 0) return null;
    const limit = Math.min(Math.max(1, Math.floor(maxFrames)), room);
    let block = this.carry;
    this.carry = null;
    if (!block) {
      const chunk = await this.reader.next(limit);
      if (!chunk) return null;
      block = chunk.channels;
    }
    if ((block[0]?.length ?? 0) > limit) {
      this.carry = block.map((c) => c.subarray(limit));
      block = block.map((c) => c.subarray(0, limit));
    }
    this.pos += block[0]?.length ?? 0;
    return { channels: block, sampleRate: this.reader.sampleRate };
  }
}

/** Frames read at once while a lane skips to its first part. */
const SKIP_BLOCK = 1 << 18;

function defaultParallel(): number {
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
  return Math.max(1, Math.min(4, cores - 1));
}

/**
 * Converts a file into several MP3 parts in one go, cut at `cutTimesSec`
 * (seconds of the source, e.g. from planSplits or cutsFromChapters). Like
 * convertToMp3 followed by cutMp3, but the cuts are sample exact, every part
 * is a complete MP3 with its own Info frame, and up to `parallel` parts are
 * encoded at the same time. Returns one Blob per part, in order.
 */
export async function convertToMp3Parts(
  backend: AudioBackend,
  input: ByteSource,
  cutTimesSec: readonly number[],
  opts: ConvertPartsOptions = {},
): Promise<Blob[]> {
  const ctl = new AbortController();
  const outer = opts.signal;
  const onOuterAbort = () => ctl.abort(outer?.reason);
  if (outer?.aborted) ctl.abort(outer.reason);
  else outer?.addEventListener('abort', onOuterAbort, { once: true });
  const signal = ctl.signal;
  const readers = new Set<PcmReader>();
  const open = async (): Promise<PcmReader> => {
    const reader = withSampleRate(await backend.openPcm(input, { targetSampleRate: MP3_SAMPLE_RATE, signal }), MP3_SAMPLE_RATE);
    readers.add(reader);
    return reader;
  };
  const close = async (reader: PcmReader) => {
    readers.delete(reader);
    await reader.close().catch(() => undefined);
  };
  let firstError: unknown = null;
  try {
    const { gainDb, analysis, measured } = await gainFor(backend, input, { ...opts, signal });
    checkAborted(signal);
    const first = await open();
    const total = Math.max(1, Math.round((analysis?.durationSec ?? first.durationSec) * MP3_SAMPLE_RATE));
    const cuts = [...new Set(cutTimesSec.filter((t) => Number.isFinite(t)).map((t) => Math.round(t * MP3_SAMPLE_RATE)))]
      .filter((s) => s > 0 && s < total)
      .sort((a, b) => a - b);
    const starts = [0, ...cuts];
    const ends = [...cuts, Number.POSITIVE_INFINITY];
    const count = starts.length;
    const lengths = starts.map((s, i) => (i < cuts.length ? ends[i] : total) - s);
    const lanes = Math.max(1, Math.min(count, Math.floor(opts.parallel ?? defaultParallel())));
    const encOptions = encoderOptions({ ...opts, gainDb }, first.channels);
    const base = measured ? ANALYSIS_SHARE : 0;
    const blobs: Blob[] = new Array<Blob>(count);
    let encoded = 0;
    let nextPart = await convertNatively(backend, input, { ...opts, signal }, {
      cuts,
      gainDb,
      before: opts.beforePart,
      tag: (i) => opts.tagFor?.(i, count) ?? null,
      onProgress: (n, _, i, partSamples) => {
        opts.onPartProgress?.(i, Math.min(0.99, partSamples / Math.max(1, lengths[i])));
        opts.onProgress?.(base + (1 - base) * Math.min(0.99, n / total));
      },
      onPart: (i, blob) => {
        if (opts.onPart) opts.onPart(i, blob);
        else blobs[i] = blob;
      },
    });
    if (nextPart === count) {
      opts.onProgress?.(1);
      return opts.onPart ? [] : blobs;
    }
    encoded = starts[nextPart];
    // One decoder per lane, all opened now: a file the backend holds decoded in memory is then decoded once for all of them.
    const opened = await Promise.allSettled(Array.from({ length: lanes - 1 }, () => open()));
    for (const r of opened) if (r.status === 'rejected') throw r.reason;
    const pool = [first, ...opened.map((r) => (r as PromiseFulfilledResult<PcmReader>).value)];

    // Every lane takes the next part nobody works on yet, so the parts are done about in order.
    const runLane = async (reader: PcmReader): Promise<void> => {
      let cursor = new RangeCursor(reader);
      const sinks = new SinkPool(opts);
      try {
        for (let i = nextPart++; i < count; i = nextPart++) {
          const allowed = opts.beforePart?.(i);
          allowed?.catch(() => undefined); // awaited below, after skipping to the part
          while (await cursor.next(SKIP_BLOCK, starts[i])) checkAborted(signal);
          if (allowed) await abortable(allowed, signal);
          let done = 0;
          const encode = (onePiece?: boolean) =>
            encodePcm((n) => cursor.next(n, ends[i]), {
              sinks,
              options: encOptions,
              tag: opts.tagFor?.(i, count) ?? null,
              signal,
              expected: onePiece ? undefined : lengths[i],
              onSamples: (n) => {
                done += n;
                encoded += n;
                opts.onPartProgress?.(i, Math.min(0.99, done / Math.max(1, lengths[i])));
                opts.onProgress?.(base + (1 - base) * Math.min(0.99, encoded / total));
              },
            });
          const blob = await encode(opts.onePiece).catch(async (e: unknown) => {
            if (!(e instanceof SeamError)) throw e;
            // Once more from the start of the part, in one piece.
            await close(reader);
            reader = await open();
            cursor = new RangeCursor(reader);
            while (await cursor.next(SKIP_BLOCK, starts[i])) checkAborted(signal);
            encoded -= done;
            done = 0;
            return encode(true);
          });
          if (opts.onPart) opts.onPart(i, blob);
          else blobs[i] = blob;
        }
      } finally {
        sinks.close();
        // A lane that is done lets go of its decoder right away.
        await close(reader);
      }
    };
    await Promise.all(
      pool.map((reader) =>
        runLane(reader).catch((err: unknown) => {
          firstError ??= err;
          ctl.abort();
        }),
      ),
    );
    if (firstError !== null) throw firstError;
    opts.onProgress?.(1);
    return opts.onPart ? [] : blobs;
  } catch (err) {
    throw asAudioError(err);
  } finally {
    outer?.removeEventListener('abort', onOuterAbort);
    await Promise.all([...readers].map(close));
  }
}
