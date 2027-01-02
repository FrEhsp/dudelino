/**
 * Which card a job or a dialog belongs to. A card can be pulled and another
 * one put in at any moment, also while something runs or a question is on
 * the screen. So a job takes the key of its card once, when it starts, and
 * hands it to everything it writes later; a key that no longer fits is an
 * error (OtherCardError), never a write onto the card that is there now.
 */
import type { Dir } from '../platform/types';
import type { CardState, RememberedView } from './state';

/**
 * The card a change was made for: the drive and the box catalog open on it.
 * The drive alone is not enough, since another card in the same reader comes
 * back under the same drive.
 */
export interface CardKey {
  /** Empty for the remembered box shown without its card. */
  volumeId: string;
  catalogId: string;
}

export function keyOf(s: CardState | null): CardKey | undefined {
  return s?.catalog ? { volumeId: s.volume.id, catalogId: s.catalog.id } : undefined;
}

/** The key of the remembered box: its own card, in whichever drive, fits it later. */
export function memoryKey(view: Pick<RememberedView, 'catalog'> | null): CardKey | undefined {
  return view ? { volumeId: '', catalogId: view.catalog.id } : undefined;
}

export function isCard(s: CardState | null, key: CardKey): s is CardState & { catalog: NonNullable<CardState['catalog']> } {
  return !!s?.catalog && (!key.volumeId || s.volume.id === key.volumeId) && s.catalog.id === key.catalogId;
}

/** The card of the key is being read again ("Neu einlesen"): nothing says yet that it is another one. */
export function readingAgain(s: CardState | null, key: CardKey): boolean {
  return s?.status === 'scanning' && (!key.volumeId || s.volume.id === key.volumeId);
}

/** The card a job was for is not the open one any more: nothing was written onto the one that is. */
export class OtherCardError extends Error {
  constructor(now: CardState | null) {
    super(now && now.status !== 'error' ? 'Inzwischen ist eine andere SD-Karte geöffnet. Abgebrochen.' : 'Die SD-Karte wurde herausgezogen.');
    this.name = 'OtherCardError';
  }
}

/** The files on the card are not as they were read: another tab or program changed them. They are read again by now. */
export class CardChangedError extends Error {
  constructor() {
    super('Die Ordner auf der SD-Karte haben sich inzwischen geändert und sind neu eingelesen. Abgebrochen.');
    this.name = 'CardChangedError';
  }
}

/** Whether an error, or what caused it, says that the card of the job is gone. */
export function isCardGone(e: unknown): boolean {
  for (let x: unknown = e, depth = 0; x instanceof Error && depth < 4; depth++, x = x.cause) if (x.name === 'OtherCardError') return true;
  return false;
}

const READS = new Set<string | symbol>(['list', 'dir', 'exists', 'read', 'readRange', 'source']);
/** The folder behind a guarded one: `move` needs the real target. */
const unguarded = new WeakMap<object, Dir>();

/**
 * A folder (and all below it) that asks `check` before every step and again
 * when a step failed: the next card in the same reader has the same path, so
 * the path alone would let a running job write there. `check` is told whether the step changes something.
 */
export function guardDir(dir: Dir, check: (writes: boolean) => void): Dir {
  const guarded = new Proxy(dir, {
    get(t, p) {
      const v = Reflect.get(t, p, t) as unknown;
      if (typeof v !== 'function') return v;
      return async (...args: unknown[]) => {
        check(!READS.has(p) || (p === 'dir' && !!(args[1] as { create?: boolean } | undefined)?.create));
        let r: unknown;
        try {
          r = await v.apply(t, args.map((a) => (a && typeof a === 'object' && unguarded.get(a)) || a));
        } catch (e) {
          check(false);
          throw e;
        }
        return p === 'dir' ? guardDir(r as Dir, check) : r;
      };
    },
  });
  unguarded.set(guarded, dir);
  return guarded;
}
