/**
 * The run of „SD-Karte testen“ on the open card (core/tonuino/cardtest.ts has the logic): write, eject, wait until the
 * card was out and is in again, read back, tidy up. One object per dialog; the dialog only shows `state`.
 *
 * The write guard is held from the first byte to the last: no other job on the card begins meanwhile, the working copy
 * does not step in while the card is out, and closing the app asks first.
 */
import { signal } from '@preact/signals';
import { isCardGone } from '../../app/cardkey';
import { card, closeCard, openCardKey, openVolume, plat, rescan, volumeInfo, volumes, workOnCard, type CardState } from '../../app/state';
import { writeGuard } from '../../app/writeguard';
import { checkTest, isCardFull, judgeTest, removeTestFiles, QUICK_TEST_BYTES, TEST_FILE_BYTES, TEST_MIN_BYTES, testBytes, TestCardGone, whichCard, writeTest, writtenBytes, type CardTestRun, type TestMode, type TestPiece, type TestVerdict } from '../../core/tonuino/cardtest';
import { totalAudioBytes } from '../../core/tonuino/sd';
import type { Volume } from '../../platform/types';
import { cardBusy } from './rebuildFlow';
import { isAccessLost, isWriteDenied } from './writeDenied';

/** For tests of the app only: smaller amounts. */
export const cardTestLimits = { quick: QUICK_TEST_BYTES, max: Infinity, fileBytes: TEST_FILE_BYTES };

export type CardTestState =
  | { step: 'ask' }
  /** `total` undefined: until the card is full. `left`: seconds, once the speed is known. */
  | { step: 'write' | 'check'; done: number; total?: number; left?: number }
  | { step: 'eject' | 'delete' }
  /** The card has to come out; `ejected`: the app has done its part. */
  | { step: 'out'; ejected: boolean }
  /** `again`: it went away while it was read. */
  | { step: 'in'; again?: boolean }
  /** Not the card that was written, or nothing on it says so. `missing`: its list is the same, only the test files are not there. */
  | { step: 'other'; missing?: boolean }
  /** `leftover`: test files may still be on the card. */
  | { step: 'done'; verdict: TestVerdict; mode: TestMode; bytes: number; totalBytes?: number; leftover: boolean }
  | { step: 'failed'; why: 'gone' | 'protected' | 'full' | 'write'; message: string; leftover: boolean }
  | { step: 'stopped'; leftover: boolean };

/** Whether a test of this card makes sense: a card the app can write on, no folder of the computer, no copy read once. */
export function canTestCard(s: CardState | null): boolean {
  return s?.status === 'ready' && s.volume.access !== 'snapshot' && !(s.volume as { example?: boolean }).example && s.info.removable !== false;
}

export interface CardTestOffer {
  quick: number;
  /** undefined: nobody knows how much is free (browser). */
  full: number | undefined;
  /** Only one of them is worth offering: there is hardly more free than the quick one writes. */
  only?: TestMode;
  tooFull: boolean;
}

export function offerOf(freeBytes: number | undefined): CardTestOffer {
  const quick = testBytes('quick', freeBytes, cardTestLimits.quick)!;
  const room = testBytes('full', freeBytes) ?? cardTestLimits.max, full = room === Infinity ? undefined : Math.min(room, cardTestLimits.max);
  return { quick, full, ...(full !== undefined && full <= quick * 1.25 ? { only: 'full' as const } : {}), tooFull: quick < Math.min(TEST_MIN_BYTES, cardTestLimits.quick) };
}

const LOOK_MS = 1000;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class CardTest {
  readonly state = signal<CardTestState>({ step: 'ask' });
  private ctrl = new AbortController();
  private mine = false;
  private readonly lookMs: number;

  constructor(opts: { lookMs?: number } = {}) {
    this.lookMs = opts.lookMs ?? LOOK_MS;
  }

  get running(): boolean {
    return !['ask', 'done', 'failed', 'stopped'].includes(this.state.peek().step);
  }

  /** „Anhalten“. The test files go as long as the card is in. */
  stop(): void {
    this.ctrl.abort();
  }

  /** „Es ist dieselbe SD-Karte“: it came back without anything that says so. */
  itIsTheSame(): void {
    if (this.state.peek().step === 'other') this.mine = true;
  }

  /** False when another job has the card right now: nothing was begun. */
  start(mode: TestMode): boolean {
    const s = card.peek();
    if (this.running || cardBusy() || !s || !canTestCard(s)) return false;
    this.ctrl = new AbortController();
    void writeGuard.during('test', () => this.run(s, mode)).catch((e) => {
      this.state.value = { step: 'failed', why: 'write', message: messageOf(e), leftover: true };
    });
    return true;
  }

  private async run(s: CardState, mode: TestMode): Promise<void> {
    const info = await volumeInfo(s.volume, s.info);
    const offer = offerOf(info.freeBytes);
    const bytes = mode === 'quick' ? offer.quick : offer.full;
    const usedBytes = info.totalBytes !== undefined && info.freeBytes !== undefined ? info.totalBytes - info.freeBytes : s.scan ? totalAudioBytes(s.scan) : undefined;
    let run: CardTestRun | undefined;
    const tick = this.clock('write', bytes);
    try {
      run = await workOnCard(openCardKey(), (root, lost) => {
        // Pulled, or another card: the writing stops with that reason.
        const stop = () => this.ctrl.abort(lost.reason);
        lost.addEventListener('abort', stop, { once: true });
        return writeTest(root, { mode, bytes, fileBytes: cardTestLimits.fileBytes, signal: this.ctrl.signal, onProgress: tick, onRun: (r) => (run = r) });
      });
    } catch (e) {
      return this.broken(s.volume, run, e);
    }
    let pieces: TestPiece[] | undefined;
    let back: Volume | undefined;
    try {
      const before = new Set(volumes.peek().map((v) => v.id));
      const ejected = await this.eject(s.volume);
      await this.untilOut(s.volume, ejected);
      for (let again = false; !pieces; again = true) {
        this.state.value = { step: 'in', again };
        back = await this.untilIn(s.volume, run, before);
        pieces = await this.check(back, run).catch((e) => {
          if (e instanceof TestCardGone) return undefined;
          throw e;
        });
      }
    } catch (e) {
      if (!this.ctrl.signal.aborted) throw e;
      if (!back && (await isThere(s.volume)) && (await whichCard(s.volume.root, run).catch(() => undefined)) === 'test') back = s.volume;
      // Out of the reader nothing can be deleted; the next look at the card finds it (health.ts).
      const leftover = !back || !(await this.tidy(back, run));
      if (back) await this.show(back);
      this.state.value = { step: 'stopped', leftover };
      return;
    }
    const leftover = !(await this.tidy(back!, run, true));
    await this.show(back!);
    this.state.value = { step: 'done', verdict: judgeTest(pieces, { mode, usedBytes, totalBytes: info.totalBytes }), mode, bytes: writtenBytes(run), totalBytes: info.totalBytes, leftover };
  }

  /** The writing broke off. */
  private async broken(volume: Volume, run: CardTestRun | undefined, e: unknown): Promise<void> {
    const gone = isCardGone(e) || isCardGone(this.ctrl.signal.reason);
    const leftover = !!run && (gone || !(await this.tidy(volume, run, true)));
    if (!gone) await this.show(volume);
    if (gone) this.state.value = { step: 'failed', why: 'gone', message: messageOf(e), leftover };
    else if (this.ctrl.signal.aborted) this.state.value = { step: 'stopped', leftover };
    else this.state.value = { step: 'failed', why: isCardFull(e) ? 'full' : isLocked(e) ? 'protected' : 'write', message: messageOf(e), leftover };
  }

  /** Shows progress with the time left, as the speed so far tells it. */
  private clock(step: 'write' | 'check', total: number | undefined): (done: number) => void {
    const began = Date.now();
    this.state.value = { step, done: 0, total };
    return (done) => {
      const sec = (Date.now() - began) / 1000;
      this.state.value = { step, done, total, ...(total && sec >= 5 && done > 0 ? { left: ((total - done) * sec) / done } : {}) };
    };
  }

  private async eject(volume: Volume): Promise<boolean> {
    if (!volume.canEject) return false;
    this.state.value = { step: 'eject' };
    try {
      // Without the tidying of ejectVolume(): the test changes nothing but its own files.
      await plat().volumes.eject(volume);
      if (card.peek()?.volume.id === volume.id) closeCard();
      return true;
    } catch {
      return false;
    }
  }

  private async pause(ms = this.lookMs): Promise<void> {
    await new Promise((r) => setTimeout(r, ms));
    this.ctrl.signal.throwIfAborted();
  }

  private async untilOut(volume: Volume, ejected: boolean): Promise<void> {
    this.state.value = { step: 'out', ejected };
    while (await isThere(volume)) await this.pause();
  }

  /** The card that was written, back again under whatever path. Another drive that was there all the time is none. */
  private async untilIn(volume: Volume, run: CardTestRun, before: ReadonlySet<string>): Promise<Volume> {
    this.mine = false;
    let seen = '';
    for (;;) {
      await this.pause();
      const list = volumes.peek().filter((v) => v.access !== 'snapshot');
      // A folder picked by hand is not in a list that changes: it is asked itself.
      if (!list.some((v) => v.id === volume.id) && !volume.canEject && !volume.claim) list.push(volume);
      let found: { v: Volume; which: 'same' | 'other' } | undefined;
      for (const v of list) {
        const which = await whichCard(v.root, run).catch(() => undefined);
        this.ctrl.signal.throwIfAborted();
        if (which === 'test') return v;
        if (!which || (before.has(v.id) && v.id !== volume.id)) continue;
        if (!found || (which === 'same' && found.which === 'other')) found = { v, which };
      }
      if (found && this.mine) return found.v;
      // A drive read for the first time may look empty for a moment: what is missing has to be missing twice.
      const now = found ? `${found.which} ${found.v.id}` : '';
      // The same list without the test files: the card forgot them, or it is a copy of it in the other drawer. Only the user knows.
      if (found && now === seen) this.state.value = { step: 'other', ...(found.which === 'same' ? { missing: true } : {}) };
      else if (!found && this.state.peek().step === 'other') this.state.value = { step: 'in' };
      seen = now;
    }
  }

  private check(volume: Volume, run: CardTestRun): Promise<TestPiece[]> {
    return checkTest(volume.root, run, {
      signal: this.ctrl.signal,
      onProgress: this.clock('check', writtenBytes(run)),
      // The list of drives is a moment behind a card that was just pulled.
      alive: async () => {
        await this.pause(2.5 * this.lookMs);
        return isThere(volume);
      },
    });
  }

  /** Deletes the test files; false when some may be left. `sure`: it is the tested card, whatever is on it by now. */
  private async tidy(volume: Volume, run: CardTestRun, sure = false): Promise<boolean> {
    this.state.value = { step: 'delete' };
    try {
      if (!(await isThere(volume))) return false;
      if (!sure && !this.mine && (await whichCard(volume.root, run)) !== 'test') return false;
      if (!(await volume.root.exists(run.dir))) return true;
      return await removeTestFiles(volume.root, run.dir);
    } catch {
      return false;
    }
  }

  /** The app shows the card as it is now. */
  private async show(volume: Volume): Promise<void> {
    const s = card.peek();
    try {
      if (s?.volume.id === volume.id && s.status !== 'error') await rescan();
      else if (!s || s.status === 'error') await openVolume(volume);
    } catch {
      // The card is out again: then the app says so itself.
    }
  }
}

async function isThere(volume: Volume): Promise<boolean> {
  // A picked folder is in no list of drives that come and go; a browser's folder says so itself, before the list does.
  if (volume.canEject && !volumes.peek().some((v) => v.id === volume.id)) return false;
  return volume.root.list().then(() => true, (e) => isAccessLost(e));
}

/** The lock slider, or a card the system opened for reading only. */
function isLocked(e: unknown): boolean {
  for (let x: unknown = e, depth = 0; x && depth < 4; depth++) {
    if ((x as { code?: unknown }).code === 'read-only') return true;
    if (!(x instanceof Error)) break;
    if (x.message.includes('schreibgeschützt')) return true;
    x = x.cause;
  }
  return isWriteDenied(e);
}
