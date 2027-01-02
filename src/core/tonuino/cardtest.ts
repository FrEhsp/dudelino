/**
 * „SD-Karte testen“: does the card keep what is written on it? Two kinds of cards do not, and both look fine until the
 * music is gone: fakes that say 64 GB and hold 8 (what goes beyond lands nowhere, or over what was written first), and
 * dying ones that seem to take everything and are as before once they were out (forum 288, 2108, 8916, 9697).
 *
 * The free space, or 1 GB of it, is filled with test files in a folder of its own. Then the card has to come out and in
 * again: before that the computer may answer from its own memory. Every sector of a test file says where in the test it
 * belongs, so a wrong one tells whether something else was written over it. Nothing but the app's own test files is
 * ever changed or deleted here. What a fake card does to older files while it is filled is out of anyone's hands; the
 * start page says so.
 *
 * Only logic on the Dir interface; taking the card out and in is in features/box/cardtestRun.ts.
 */
import type { Dir, DirEntry } from '../../platform/types';
import { READ_SPEED, WRITE_SPEED } from './rebuild';
import { CATALOG_FILE, isJunk, readTestDir, TEST_DIR, TEST_MAGIC, TEST_MARKER } from './sd';

const MIB = 1024 * 1024;
const SECTOR = 512;
/** The unit that is made and compared. */
const BLOCK = MIB;
/** One test file is made in memory at a time, so memory use stays at this. Far below the 4 GB FAT32 allows. */
export const TEST_FILE_BYTES = 32 * MIB;
/** How much one read asks for. */
const READ_BYTES = 4 * MIB;
/** „Schnell“: enough to get past every cache of card and reader. */
export const QUICK_TEST_BYTES = 1024 * MIB;
/** Stays free, so the system and the list of the box still have room. */
export const TEST_RESERVE = 50 * MIB;
/** Below this there is nothing to learn from a test. */
export const TEST_MIN_BYTES = 8 * MIB;
/** So many wrong files, and the card has failed: of the rest one look per file tells how much it holds, in a fraction of the time. */
const WRONG_FILES_ENOUGH = 8;
/** A failed read takes the system up to half a minute: after so many only a few places of the rest are tried. */
const UNREAD_ENOUGH = 8;
const LAST_LOOKS = 8;

export type TestMode = 'quick' | 'full';

/** How much a test writes; undefined: unknown, the card is filled until it is full (browser). */
export function testBytes(mode: TestMode, freeBytes: number | undefined, quick = QUICK_TEST_BYTES): number | undefined {
  if (freeBytes === undefined) return mode === 'quick' ? quick : undefined;
  const room = Math.max(0, Math.floor((freeBytes - TEST_RESERVE) / BLOCK) * BLOCK);
  return mode === 'quick' ? Math.min(quick, room) : room;
}

/** Roughly, for the start page: writing and reading back. */
export const testMinutes = (bytes: number): number => Math.ceil((bytes / WRITE_SPEED + bytes / READ_SPEED) / 60);

/* ------------------------------------------------------------------ the test data */

const MAGIC = new Uint32Array(new Uint8Array(TEST_MAGIC).buffer)[0];

/** Spreads the bits of a seed, never 0 (xorshift would stay there). */
function mix(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) | 1;
}

/** One block of the test `id`, `block` counted over all files. Every sector begins with the magic, the id and its number. */
export function fillBlock(out: Uint32Array, id: number, block: number): void {
  let x = mix(id ^ Math.imul(block + 1, 0x9e3779b1));
  for (let i = 0; i < out.length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x;
  }
  const first = block * (BLOCK / SECTOR);
  for (let s = 0, i = 0; i < out.length; s++, i += SECTOR / 4) {
    out[i] = MAGIC;
    out[i + 1] = id;
    out[i + 2] = first + s;
    out[i + 3] = ~(first + s);
  }
}

/** Where in the test the data found in place of a block belongs, as the distance in bytes; undefined when it is no data of this test. */
function shiftOf(got: Uint32Array, id: number, block: number): number | undefined {
  const first = block * (BLOCK / SECTOR);
  for (let s = 0, i = 0; i + 3 < got.length; s++, i += SECTOR / 4) {
    const n = got[i + 2];
    if (got[i] === MAGIC && got[i + 1] === id >>> 0 && got[i + 3] === ~n >>> 0 && n !== first + s) return (n - first - s) * SECTOR;
  }
  return undefined;
}

/* ------------------------------------------------------------------ writing */

/** A test on the card, as far as it was written. */
export interface CardTestRun {
  id: number;
  mode: TestMode;
  /** The folder in the root. */
  dir: string;
  /** Size of every file, in order; all but the last are `fileBytes` long. */
  sizes: number[];
  fileBytes: number;
  /** What tells the card when it comes back: its list, else the names in its root. */
  card: CardLook;
}

export const testFileName = (i: number): string => `${String(i + 1).padStart(4, '0')}.bin`;
export const writtenBytes = (run: Pick<CardTestRun, 'sizes'>): number => run.sizes.reduce((n, s) => n + s, 0);

/** The id of the list on the card, and the names in its root. */
export interface CardLook {
  catalogId?: string;
  names: string[];
}

export async function lookAtCard(root: Dir): Promise<CardLook> {
  const list = await root.list();
  const names = list.filter((e) => !isJunk(e.name) && !/^dudelino-test/i.test(e.name)).map((e) => e.name.toLowerCase()).sort();
  let catalogId: string | undefined;
  if (names.includes(CATALOG_FILE)) {
    try {
      const raw = JSON.parse(new TextDecoder().decode(await root.read(CATALOG_FILE))) as { id?: unknown } | null;
      if (typeof raw?.id === 'string' && raw.id) catalogId = raw.id;
    } catch {
      // Not readable right now: the names have to do.
    }
  }
  return { ...(catalogId ? { catalogId } : {}), names };
}

/** 'test': the test files are there. 'same': the card, or a copy of it, without them. 'other': another card, or one that looks like one. */
export async function whichCard(root: Dir, run: Pick<CardTestRun, 'id' | 'dir' | 'card'>): Promise<'test' | 'same' | 'other'> {
  const list = await root.list();
  const there = list.find((e) => e.kind === 'directory' && e.name.toLowerCase() === run.dir.toLowerCase());
  const found = there && (await readTestDir(root, there.name).catch(() => null));
  if (found && found.id === String(run.id)) return 'test';
  const now = await lookAtCard(root);
  if (run.card.catalogId && now.catalogId) return now.catalogId === run.card.catalogId ? 'same' : 'other';
  // An empty root says nothing: every new card has one.
  if (!now.names.length) return 'other';
  return now.names.join('/') === run.card.names.join('/') ? 'same' : 'other';
}

/** The platform said that there is no room left. */
export function isCardFull(e: unknown): boolean {
  for (let x: unknown = e, depth = 0; x && depth < 4; depth++) {
    if ((x as { code?: unknown }).code === 'no-space' || (x as { name?: unknown }).name === 'QuotaExceededError') return true;
    if (!(x instanceof Error)) return false;
    // The browser's words (platform/web/fsa.ts).
    if (x.message.includes('SD-Karte ist voll')) return true;
    x = x.cause;
  }
  return false;
}

/** The first free name for the folder; own leftovers of an earlier test are deleted before. */
async function newTestDir(root: Dir, signal?: AbortSignal): Promise<string> {
  const taken = new Set<string>();
  for (const e of await root.list()) {
    const own = e.kind === 'directory' ? await readTestDir(root, e.name).catch(() => null) : null;
    if (!own || !(await removeTestFiles(root, e.name, { signal }))) taken.add(e.name.toLowerCase());
  }
  for (let n = 1; n < 100; n++) {
    const name = n === 1 ? TEST_DIR : `${TEST_DIR}-${n}`;
    if (!taken.has(name)) return name;
  }
  throw new Error('Auf der SD-Karte liegen zu viele Ordner mit dem Namen „dudelino-test“.');
}

export interface WriteTestOptions {
  mode: TestMode;
  /** As testBytes() says; undefined: until the card is full. */
  bytes: number | undefined;
  signal?: AbortSignal;
  onProgress?: (written: number) => void;
  /** Called right before the folder is made; the run grows with every file: what has to be deleted when the writing breaks off. */
  onRun?: (run: CardTestRun) => void;
  /** Tests only. */
  fileBytes?: number;
  id?: number;
}

const pause = () => new Promise<void>((r) => setTimeout(r, 0));

/** Writes the test files. Resolves also when the card gets full on the way, as long as something was written. */
export async function writeTest(root: Dir, opts: WriteTestOptions): Promise<CardTestRun> {
  const { signal, bytes } = opts;
  const fileBytes = opts.fileBytes ?? TEST_FILE_BYTES;
  const id = opts.id ?? (Math.floor(Math.random() * 0xffffffff) + 1) >>> 0;
  signal?.throwIfAborted();
  const card = await lookAtCard(root);
  const name = await newTestDir(root, signal);
  const run: CardTestRun = { id, mode: opts.mode, dir: name, sizes: [], fileBytes, card };
  // Told before the first write: an empty folder has to go, too.
  opts.onRun?.(run);
  const dir = await root.dir(name, { create: true });
  const note = { app: 'tonuino-studio', art: 'kartentest', id, hinweis: 'Testdateien von Dudelino, „SD-Karte testen“. Dürfen gelöscht werden.' };
  await dir.write(TEST_MARKER, new TextEncoder().encode(JSON.stringify(note)), { signal });
  const words = new Uint32Array(fileBytes / 4);
  let done = 0;
  while (bytes === undefined || done < bytes) {
    const size = Math.min(fileBytes, bytes === undefined ? fileBytes : bytes - done);
    for (let at = 0; at < size; at += BLOCK) {
      signal?.throwIfAborted();
      fillBlock(words.subarray(at / 4, (at + BLOCK) / 4), id, (done + at) / BLOCK);
      // The window stays alive while the data is made.
      if (at % (8 * BLOCK) === 0) await pause();
    }
    try {
      await dir.write(testFileName(run.sizes.length), new Uint8Array(words.buffer, 0, size), { signal, onProgress: (n) => opts.onProgress?.(done + n) });
    } catch (e) {
      if (!isCardFull(e) || signal?.aborted) throw e;
      await makeRoom(dir, run);
      if (!run.sizes.length) throw e;
      return run;
    }
    run.sizes.push(size);
    done += size;
    opts.onProgress?.(done);
  }
  return run;
}

/** The card got full: the half file goes, and as much again as is to stay free. */
async function makeRoom(dir: Dir, run: CardTestRun): Promise<void> {
  const half = testFileName(run.sizes.length);
  if (await dir.exists(half)) await dir.remove(half).catch(() => undefined);
  for (let freed = 0; freed < TEST_RESERVE && run.sizes.length; ) {
    await dir.remove(testFileName(run.sizes.length - 1));
    freed += run.sizes.pop()!;
  }
}

/* ------------------------------------------------------------------ reading back */

/** A stretch of the test, in the order written. */
export interface TestPiece {
  bytes: number;
  /** `missing`: the file is gone or too short. `unread`: the card could not read it. */
  state: 'right' | 'wrong' | 'missing' | 'unread';
  /** Wrong: data of another place of this test was there, so far away (bytes). */
  shift?: number;
  /** How many places it stands for. */
  places: number;
}

export interface CheckTestOptions {
  signal?: AbortSignal;
  onProgress?: (checked: number) => void;
  /** After a failed read: whether the card is still there. Default: its root can be listed. */
  alive?: () => Promise<boolean>;
}

/** The card went away while it was read: put in again, the check can begin anew. */
export class TestCardGone extends Error {
  constructor() {
    super('Die SD-Karte wurde herausgezogen.');
    this.name = 'TestCardGone';
  }
}

const words = (b: Uint8Array): Uint32Array => (b.byteOffset % 4 ? new Uint32Array(b.slice().buffer, 0, b.length >> 2) : new Uint32Array(b.buffer, b.byteOffset, b.length >> 2));

const same = (a: Uint32Array, b: Uint32Array) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Reads the test files back and compares them. Changes nothing. */
export async function checkTest(root: Dir, run: CardTestRun, opts: CheckTestOptions = {}): Promise<TestPiece[]> {
  const { signal } = opts;
  const alive = opts.alive ?? (() => root.list().then(() => true, () => false));
  const pieces: TestPiece[] = [];
  const add = (bytes: number, state: TestPiece['state'], shift?: number) => {
    const last = pieces.at(-1);
    if (last && last.state === state && last.shift === shift) {
      last.bytes += bytes;
      last.places++;
    } else pieces.push({ bytes, state, places: 1, ...(shift === undefined ? {} : { shift }) });
  };
  /** The card itself could not read something, or it is out. */
  const failed = async () => {
    signal?.throwIfAborted();
    if (!(await alive())) throw new TestCardGone();
    signal?.throwIfAborted();
  };
  const total = writtenBytes(run);
  let there = new Map<string, number>();
  let dir: Dir | undefined;
  try {
    dir = await root.dir(run.dir);
    there = new Map((await dir.list()).map((e: DirEntry) => [e.name.toLowerCase(), e.size ?? -1]));
  } catch {
    // Not there any more: every file is missing.
    await failed();
  }
  const want = new Uint32Array(BLOCK / 4);
  let wrongFiles = 0, unread = 0, done = 0;
  for (let i = 0; i < run.sizes.length; ) {
    signal?.throwIfAborted();
    const size = run.sizes[i], name = testFileName(i), from = (i * run.fileBytes) / BLOCK;
    const length = there.get(name);
    let wrong = false;
    /** One block of the file as it came back. */
    const compare = (got: Uint8Array, at: number, standsFor = Math.min(BLOCK, size - at)) => {
      const block = from + at / BLOCK, w = words(got);
      fillBlock(want, run.id, block);
      const ok = same(w, want);
      wrong ||= !ok;
      add(standsFor, ok ? 'right' : 'wrong', ok ? undefined : shiftOf(w, run.id, block));
    };
    if (!dir || length === undefined || (length !== -1 && length !== size)) {
      add(size, 'missing');
      wrong = true;
      i++;
      done += size;
    } else if (unread >= UNREAD_ENOUGH || wrongFiles >= WRONG_FILES_ENOUGH) {
      // The verdict stands, now only how much the card holds: one place speaks for the file, or for a few of them.
      const n = unread >= UNREAD_ENOUGH ? Math.max(1, Math.ceil((run.sizes.length - i) / LAST_LOOKS)) : 1;
      const bytes = run.sizes.slice(i, i + n).reduce((a, b) => a + b, 0);
      const at = Math.floor(size / BLOCK / 2) * BLOCK;
      try {
        const got = await dir.readRange(name, at, BLOCK);
        compare(got, at, bytes);
      } catch {
        await failed();
        add(bytes, 'unread');
      }
      i += n;
      done += bytes;
    } else {
      for (let at = 0; at < size; at += READ_BYTES) {
        signal?.throwIfAborted();
        const n = Math.min(READ_BYTES, size - at);
        try {
          const got = await dir.readRange(name, at, n);
          for (let b = 0; b < n; b += BLOCK) compare(got.subarray(b, b + BLOCK), at + b);
        } catch {
          await failed();
          add(n, 'unread');
          unread++;
        }
        opts.onProgress?.(done + at + n);
        await pause();
      }
      i++;
      done += size;
    }
    if (wrong) wrongFiles++;
    opts.onProgress?.(Math.min(done, total));
    await pause();
  }
  return pieces;
}

/* ------------------------------------------------------------------ the verdict */

export type TestVerdict =
  /** Everything came back as it was written. */
  | { kind: 'fine'; bytes: number }
  /** Holds less than it says: `holds` is roughly how much; `over`: more writing goes over older files. */
  | { kind: 'small'; holds: number; over: boolean }
  /** What is written is gone once the card was out: `kept` of `bytes` came back. */
  | { kind: 'forgets'; kept: number; bytes: number; missing: boolean }
  /** Single places wrong or not readable. */
  | { kind: 'errors'; wrong: number; unread: number };

export interface VerdictContext {
  mode: TestMode;
  /** What was on the card before the test. */
  usedBytes?: number;
  /** What the card says it holds. */
  totalBytes?: number;
}

const sum = (list: readonly TestPiece[], state?: TestPiece['state']) => list.reduce((n, p) => n + (!state || p.state === state ? p.bytes : 0), 0);

/**
 * What the pieces prove, and no more than that. Too small is said only when data of the test lies where other data of
 * it belongs, always the same way apart (the card begins again from the front), or when the whole free space was filled
 * and from one place on nothing was kept.
 */
export function judgeTest(pieces: readonly TestPiece[], ctx: VerdictContext): TestVerdict {
  const total = sum(pieces), right = sum(pieces, 'right'), wrong = sum(pieces, 'wrong'), missing = sum(pieces, 'missing'), unread = sum(pieces, 'unread');
  const used = ctx.usedBytes ?? 0;
  const believable = (holds: number) => holds >= right * 0.9 && (ctx.totalBytes === undefined || holds <= ctx.totalBytes * 0.9);

  // Written over from the front: the distance is the real size, or a multiple of it when the card was gone round more than once.
  const moved = pieces.filter((p) => p.state === 'wrong' && p.shift && p.shift > 0).sort((a, b) => a.shift! - b.shift!);
  const movedBytes = sum(moved);
  if (movedBytes >= 4 * MIB && movedBytes >= wrong / 2) {
    let n = 0;
    const median = moved.find((p) => (n += p.bytes) >= movedBytes / 2)!.shift!;
    const holds = median / Math.max(1, Math.round(median / Math.max(MIB, right + used)));
    const fits = moved.filter((p) => { const k = Math.max(1, Math.round(p.shift! / holds)); return Math.abs(p.shift! / k - holds) <= holds * 0.1; });
    if (sum(fits) >= movedBytes / 2 && believable(holds)) return { kind: 'small', holds, over: true };
  }

  const first = pieces.findIndex((p) => p.state !== 'right');
  if (first < 0) return { kind: 'fine', bytes: total };
  const before = sum(pieces.slice(0, first)), after = total - before, bad = total - right;
  // Kept up to one place, and nothing behind it. Files that are missing altogether say something else: the card forgets.
  if (ctx.mode === 'full' && !missing && before >= TEST_FILE_BYTES && bad >= 2 * TEST_FILE_BYTES && bad >= after * 0.9 && believable(before + used)) {
    return { kind: 'small', holds: before + used, over: false };
  }
  if (missing || wrong >= total / 2) return { kind: 'forgets', kept: right, bytes: total, missing: missing > 0 };
  const places = (state: TestPiece['state']) => pieces.reduce((n, p) => n + (p.state === state ? p.places : 0), 0);
  return { kind: 'errors', wrong: places('wrong'), unread: unread ? places('unread') : 0 };
}

/** The size a card is sold with: 62.5 billion bytes are "64 GB". undefined when nothing fits. */
export function printedSize(totalBytes: number | undefined): number | undefined {
  if (!totalBytes) return undefined;
  for (let gb = 1; gb <= 2048; gb *= 2) if (totalBytes <= gb * 1e9 * 1.08 && totalBytes > gb * 1e9 * 0.85) return gb;
  return undefined;
}

/* ------------------------------------------------------------------ tidying up */

/**
 * Deletes the app's own files in the test folder `name`, and the folder when nothing else is in it. False when the
 * folder is not the app's own (nothing is deleted then) or something else stays in it. Each file is looked up again
 * right before (readTestDir), the marker goes last: stopped halfway, the rest is still known as the app's own.
 */
export async function removeTestFiles(root: Dir, name: string, opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<boolean> {
  const own = await readTestDir(root, name);
  if (!own) return false;
  const dir = await root.dir(name);
  for (const [i, file] of own.files.entries()) {
    opts.signal?.throwIfAborted();
    await dir.remove(file);
    opts.onProgress?.(i + 1, own.files.length);
  }
  const rest = await dir.list();
  if (rest.some((e) => e.kind === 'directory' || !isJunk(e.name))) return false;
  for (const e of rest) await dir.remove(e.name);
  await root.remove(name);
  return true;
}
