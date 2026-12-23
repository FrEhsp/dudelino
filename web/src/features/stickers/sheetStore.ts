/**
 * The half-done sheet of the sticker page, kept on this computer so it is
 * still there after a restart (audit R2, Sticker 3 and 4):
 * - the chosen folders and special cards, how often each sticker is printed and
 *   the stickers moved by hand,
 *   for each box (catalog id; without one, the page without a card),
 * - the labels already gone on the started sheet, for the paper they are on,
 * - the last print: whether its sheet is used up, and the labels left on it,
 * - the special cards made without an SD card (looseExtras).
 * Started by restoreLooseStickers, which both apps call when the sticker page
 * is built.
 */
import { batch, effect, signal } from '@preact/signals';
import { catalog, selection } from '../../app/state';
import type { Moved, PrintedSheet } from '../../core/stickers/placement';
import type { ExtraCard } from '../../core/tonuino/catalog';
import { kv } from '../../platform/web/idb';
import { extraSelection, looseExtras } from '../cards/items';
import { printSetup, usedByPaper, usedSlots } from './design';
import { leavePrintedSheet, printedSheet, stickerCopies, stickerPins } from './placement';

const SHEET_PREFIX = 'sticker-sheet:';
const USED_KEY = 'sticker-used';
const PRINTED_KEY = 'sticker-last-print';
const EXTRAS_KEY = 'cards-loose-extras';

interface StoredSheet {
  folders: number[];
  extras: string[];
  pins: Moved | null;
  /** How often a sticker is on the sheet, by its key (placement.ts stickerCopies). Missing before 22.12.2026. */
  copies?: Record<string, number>;
}

interface StoredUsed {
  templateId: string;
  slots: number[];
  /** The labels gone on the other papers (audit R3 Sticker 3). Missing before. */
  others?: Record<string, number[]>;
}

/**
 * The box (catalog id) whose stored sheet has been read back, and whether it
 * held a choice. A page that picks folders on its own for a first visit
 * waits for it, so the choice of the last visit is not replaced.
 */
export const sheetRead = signal<{ id: string; found: boolean } | null>(null);

let restoring: Promise<void> | null = null;
let writing: Promise<void> = Promise.resolve();

function write(key: string, value: unknown): void {
  writing = writing.then(() => kv.set(key, value)).catch(() => undefined);
}

const isNumbers = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => Number.isInteger(n) && n >= 0);
const isStrings = (x: unknown): x is string[] => Array.isArray(x) && x.every((n) => typeof n === 'string');

const isCopies = (x: unknown): x is Record<string, number> => !!x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every((n) => Number.isInteger(n) && (n as number) > 1);

const isPrinted = (x: unknown): x is PrintedSheet =>
  !!x && typeof x === 'object' && typeof (x as PrintedSheet).templateId === 'string' && isStrings((x as PrintedSheet).keys) && ((x as PrintedSheet).gone === null || isNumbers((x as PrintedSheet).gone));

/** Brings the sheet of the last visit back, then keeps it up to date. Runs once. */
export function restoreSheet(): Promise<void> {
  restoring ??= (async () => {
    try {
      const [extras, used, printed] = await Promise.all([kv.get<ExtraCard[]>(EXTRAS_KEY), kv.get<StoredUsed>(USED_KEY), kv.get<PrintedSheet>(PRINTED_KEY)]);
      batch(() => {
        if (Array.isArray(extras) && extras.length) {
          const now = new Set(looseExtras.value.map((x) => x.id));
          looseExtras.value = [...extras.filter((x) => x && typeof x.id === 'string' && !now.has(x.id)), ...looseExtras.value];
        }
        if (used && typeof used.templateId === 'string') {
          const all: Record<string, unknown> = { ...(used.others && typeof used.others === 'object' ? used.others : {}), [used.templateId]: used.slots };
          const chosen = printSetup.value.templateId;
          for (const [id, slots] of Object.entries(all)) {
            if (!isNumbers(slots) || !slots.length) continue;
            if (id !== chosen) {
              if (!usedByPaper.has(id)) usedByPaper.set(id, slots);
            } else if (!usedSlots.value.length) usedSlots.value = slots;
          }
        }
        // The started sheet printed last time is used up: after a restart a new one goes in.
        if (isPrinted(printed) && !printedSheet.value) {
          printedSheet.value = printed;
          leavePrintedSheet();
        }
      });
    } catch {
      // Without the store the page starts empty, as it did before.
    }
    effect(() => {
      const list = looseExtras.value;
      write(EXTRAS_KEY, list);
    });
    effect(() => {
      const value: StoredUsed = { templateId: printSetup.value.templateId, slots: usedSlots.value, others: Object.fromEntries(usedByPaper) };
      write(USED_KEY, value);
    });
    effect(() => {
      const last = printedSheet.value;
      write(PRINTED_KEY, last);
    });
    followBox();
  })();
  return restoring;
}

/** Resolves once the store holds the latest change. */
export function sheetSaved(): Promise<void> {
  return (restoring ?? Promise.resolve()).then(() => writing);
}

/**
 * Selection and moved stickers belong to a box: read back when its catalog
 * shows, written while it shows. Nothing is written for a box until its
 * stored sheet has been read, so the empty selection of a fresh start never
 * replaces it.
 */
function followBox(): void {
  let current: string | undefined;
  let ready = false;
  // What was read back for the box before: not a choice made meanwhile, so the next box's sheet replaces it.
  let applied: { folders?: Set<number>; extras?: Set<string>; pins?: Moved | null; copies?: Readonly<Record<string, number>> } = {};
  effect(() => {
    const id = catalog.value?.id ?? '';
    if (id === current) return;
    current = id;
    ready = false;
    void kv
      .get<StoredSheet>(SHEET_PREFIX + id)
      .catch(() => undefined)
      .then((s) => {
        if (current !== id) return;
        const ok = !!s && isNumbers(s.folders) && isStrings(s.extras);
        batch(() => {
          // A selection made meanwhile (e.g. right after a transfer) wins over the stored one.
          const untouched = (!selection.value.size && !extraSelection.value.size) || (selection.value === applied.folders && extraSelection.value === applied.extras);
          const pinsUntouched = !stickerPins.value || stickerPins.value === applied.pins;
          const copiesUntouched = !Object.keys(stickerCopies.value).length || stickerCopies.value === applied.copies;
          const next: typeof applied = {};
          if (untouched) {
            selection.value = next.folders = new Set(ok ? s!.folders : []);
            extraSelection.value = next.extras = new Set(ok ? s!.extras : []);
          }
          if (pinsUntouched) stickerPins.value = next.pins = (ok && s!.pins) || null;
          if (copiesUntouched) stickerCopies.value = next.copies = ok && isCopies(s!.copies) ? s!.copies : {};
          applied = next;
          sheetRead.value = { id, found: ok && (s!.folders.length > 0 || s!.extras.length > 0 || !!s!.pins) };
        });
        ready = true;
        save(id);
      });
  });
  effect(() => {
    // Read first, so this runs again on every change.
    void selection.value;
    void extraSelection.value;
    void stickerPins.value;
    void stickerCopies.value;
    if (ready && current !== undefined) save(current);
  });
}

function save(id: string): void {
  const sheet: StoredSheet = { folders: [...selection.peek()].sort((a, b) => a - b), extras: [...extraSelection.peek()], pins: stickerPins.peek(), copies: stickerCopies.peek() };
  write(SHEET_PREFIX + id, sheet);
}
