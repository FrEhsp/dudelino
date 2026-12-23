import { batch, computed, effect, signal } from '@preact/signals';
import { cardItems, extraSelection, setSelected } from '../cards/items';
import { catalog, selection } from '../../app/state';
import { arrange, blockedSlots, goneAfterPrint, layOut, moveSticker, movedOf, pinsOf, place, sameSpot, sameSpots, startsNewSheet, type Moved, type PrintedSheet, type Spot } from '../../core/stickers/placement';
import { slotsPerSheet } from '../../core/stickers/slots';
import { baseKey, looseIdOf, looseStickers, removeFromSheet, setLooseSelected, stickerItems, type StickerItem } from './content';
import { onPaperSwitch, template, usedByPaper, usedSlots } from './design';
import { onPrinted } from './printedStore';
import { firstField } from './summary';

/**
 * Stickers moved by hand on the sheet (core/stickers/placement.ts): null while
 * they fill the labels in order. Only for this visit, like the labels marked
 * as gone; kept when the selection changes. Another paper or labels marked as
 * gone or back fill the labels anew in the order the stickers had.
 */
export const stickerPins = signal<Moved | null>(null);

/**
 * How often a sticker is on the sheet (Frank 22.12.2026: a whole sheet with one picture), by its key; missing: once.
 * Taken off the sheet, it counts once again.
 */
export const stickerCopies = signal<Readonly<Record<string, number>>>({});
export const MAX_COPIES = 99;

export function copiesOf(key: string): number {
  return stickerCopies.value[key] ?? 1;
}

/** Puts a sticker on the sheet `n` times (1 to MAX_COPIES). Its copies stand behind it, or in the first free labels once stickers were moved. */
export function setCopies(key: string, n: number) {
  const next = Math.min(MAX_COPIES, Math.max(1, Math.round(n) || 1));
  if (next === copiesOf(key)) return;
  const { [key]: _old, ...others } = stickerCopies.value;
  stickerCopies.value = next > 1 ? { ...others, [key]: next } : others;
}

const copyKey = (key: string, n: number) => (n === 1 ? key : `${key}#${n}`);

/** Everything that goes on labels: the stickers to print, each as often as chosen (stickerCopies). For the sheet and the print files. */
export const sheetItems = computed<StickerItem[]>(() => {
  const copies = stickerCopies.value;
  if (!stickerItems.value.some((i) => (copies[i.key] ?? 1) > 1)) return stickerItems.value;
  return stickerItems.value.flatMap((i) => [i, ...Array.from({ length: (copies[i.key] ?? 1) - 1 }, (_, n) => ({ ...i, key: copyKey(i.key, n + 2), copyOf: i.key }))]);
});

// Taken off the sheet: a sticker put on it again later is there once.
effect(() => {
  const copies = stickerCopies.value;
  const keys = Object.keys(copies);
  if (!keys.length) return;
  const gone = keys.filter((k) => {
    if (k.startsWith('l:')) return !!looseStickers.value.find((l) => l.id === k.slice(2))?.off;
    if (k.startsWith('x:')) return !extraSelection.value.has(k.slice(2));
    return !selection.value.has(Number(k.slice(1)));
  });
  if (gone.length) stickerCopies.value = Object.fromEntries(Object.entries(copies).filter(([k]) => !gone.includes(k)));
});

export interface Placement {
  spots: Spot[];
  /** One array per sheet in slot order, null for an empty label. */
  pages: (StickerItem | null)[][];
  /** True when the stickers are not in their plain order. */
  moved: boolean;
}

/** Single pictures for a photo service have no sheet to move them on. */
const movable = computed(() => template.value.output !== 'images');

export const placement = computed<Placement>(() => {
  const items = sheetItems.value;
  const t = template.value;
  const used = usedSlots.value;
  const pins = movable.value ? stickerPins.value : null;
  const perSheet = slotsPerSheet(t);
  const keys = items.map((i) => i.key);
  const spots = place(keys, perSheet, used, pins);
  return { spots, pages: layOut(items, spots, perSheet), moved: !!pins && !sameSpots(spots, arrange(keys, perSheet, used)) };
});

/** Pins for the print files: none for single pictures. */
export const printPins = computed(() => (movable.value ? stickerPins.value : null));

/**
 * Puts the sticker on `from` onto `to` (moves or swaps). False when that
 * label cannot take it.
 */
export function placeSticker(from: Spot, to: Spot): boolean {
  if (!movable.value) return false;
  const keys = sheetItems.value.map((i) => i.key);
  const perSheet = slotsPerSheet(template.value);
  const pins = moveSticker(keys, placement.value.spots, from, to, perSheet, usedSlots.value);
  if (!pins) return false;
  stickerPins.value = movedOf(pins, perSheet, usedSlots.value);
  return true;
}

/**
 * Marks labels of the first sheet as gone (or free again). In their plain order all stickers move up or on, so the
 * sheet stays in order. Once moved by hand, every sticker keeps its label (Frank 14.11.2026: "Alle bleiben, nur einer
 * weicht"), only one on a label now gone goes to the next free one.
 */
export function setUsedSlots(next: number[]) {
  const t = template.value, n = slotsPerSheet(t);
  const items = sheetItems.value, now = placement.value.spots;
  batch(() => {
    keepLabels();
    if (!n || !items.length || !movable.value || !stickerPins.value || now.length < items.length) { usedSlots.value = next; return; }
    const gone = blockedSlots(n, next);
    const hit = (sp: Spot) => sp.sheet === 0 && gone.has(sp.slot);
    const taken = new Set(now.filter((sp) => !hit(sp)).map((sp) => sp.sheet * n + sp.slot));
    const spots = now.map((sp) => {
      if (!hit(sp)) return sp;
      let i = 0;
      while (taken.has(i) || (i < n && gone.has(i))) i++;
      taken.add(i);
      return { sheet: Math.floor(i / n), slot: i % n };
    });
    const keys = items.map((x) => x.key);
    usedSlots.value = next;
    stickerPins.value = movedOf(pinsOf(keys, spots), n, next);
  });
}

/* ------------------------------------------------------------------ the sheet after printing */

/** The last print (Fund 3 of 22.12.2026: its started sheet is used up). Kept on this computer by sheetStore.ts. */
export const printedSheet = signal<PrintedSheet | null>(null);

/** The labels gone were set by hand after printing: they stay with the next choice. */
function keepLabels() {
  const p = printedSheet.peek();
  if (p?.spent) printedSheet.value = { ...p, spent: false };
}

// Nothing on the sheet changes here: printed again right away, it is the same.
onPrinted(() => {
  const t = template.peek(), items = sheetItems.peek();
  if (!items.length || t.output === 'images') return;
  printedSheet.value = {
    templateId: t.id,
    card: catalog.peek()?.id ?? '',
    keys: items.map((i) => i.key),
    // Pictures for a photo service leave no labels behind.
    gone: t.output === 'pdf' ? goneAfterPrint(placement.peek().spots, slotsPerSheet(t), usedSlots.peek()) : null,
    spent: true,
  };
});

/** On to a new sheet: no label is gone on the paper printed last. */
export function leavePrintedSheet() {
  const p = printedSheet.peek();
  if (!p?.spent) return;
  batch(() => {
    printedSheet.value = { ...p, spent: false };
    if (p.templateId === template.peek().id) usedSlots.value = [];
    else usedByPaper.delete(p.templateId);
  });
}

effect(() => {
  if (startsNewSheet(printedSheet.value, catalog.value?.id ?? '', sheetItems.value.map((i) => i.key))) leavePrintedSheet();
});

/** „Weiter auf dem letzten Blatt ab Feld N“: the labels left on the sheet printed last; null when there are none or it is that sheet already. */
export const restOfSheet = computed<{ field: number; gone: number[] } | null>(() => {
  const p = printedSheet.value, t = template.value, used = usedSlots.value;
  if (!p?.gone || p.templateId !== t.id) return null;
  if (p.gone.length === used.length && p.gone.every((s) => used.includes(s))) return null;
  return { field: firstField(p.gone, slotsPerSheet(t)), gone: [...p.gone] };
});

/** Goes on with the labels left on the sheet printed last. The stickers fill them in the order they have. */
export function continueSheet() {
  const rest = restOfSheet.value;
  if (rest) batch(() => { keepLabels(); usedSlots.value = rest.gone; });
}

/** „Neues Blatt“: every label is free, the stickers move up in the order they have. */
export function startNewSheet() {
  batch(() => { keepLabels(); usedSlots.value = []; });
}

/**
 * Takes one copy off the sheet: exactly this one, the others keep their labels once stickers were moved.
 * False when the sticker is there only once: then it is taken off as a whole (removeFromSheet).
 */
export function removeCopy(item: Pick<StickerItem, 'key' | 'copyOf'>): boolean {
  const key = baseKey(item), n = copiesOf(key);
  if (n < 2) return false;
  batch(() => {
    if (stickerPins.value && movable.value) {
      const pins = { ...pinsOf(sheetItems.value.map((i) => i.key), placement.value.spots) };
      // The copies after it move up one number and take their labels along.
      const nr = item.copyOf ? Number(item.key.slice(key.length + 1)) : 1;
      for (let i = nr; i < n; i++) pins[copyKey(key, i)] = pins[copyKey(key, i + 1)];
      delete pins[copyKey(key, n)];
      stickerPins.value = movedOf(pins, slotsPerSheet(template.value), usedSlots.value);
    }
    setCopies(key, n - 1);
  });
  return true;
}

/**
 * Takes a sticker off the sheet (one copy of several, else as a whole) and gives back how to undo it: it returns as
 * often as before and onto its label while that is free. Not for own pictures there once, removing those deletes them.
 */
export function takeOff(item: Pick<StickerItem, 'key' | 'loose' | 'copyOf'>, whole = false): () => void {
  const key = baseKey(item), n = copiesOf(key), before = stickerPins.value;
  if (whole || !removeCopy(item)) removeFromSheet(item);
  const after = stickerPins.value;
  return () => batch(() => {
    const loose = looseIdOf(item), card = cardItems.value.find((c) => c.key === key);
    if (loose) setLooseSelected(true, loose);
    else if (card) setSelected(card, true);
    if (copiesOf(key) < n) setCopies(key, n);
    const now = stickerPins.value;
    if (!before) return;
    // Nothing changed since: just as it was. Else only this sticker goes back to its label, if that is free.
    if (now === after) { stickerPins.value = before; return; }
    if (!now) return;
    const taken = Object.values(now.pins);
    const mine = Object.entries(before.pins).filter(([k, s]) => (k === key || k.startsWith(`${key}#`)) && !now.pins[k] && !taken.some((x) => sameSpot(x, s)));
    stickerPins.value = { ...now, pins: { ...now.pins, ...Object.fromEntries(mine) } };
  });
}

/** Same labels gone? The signal gets a new array for every change. */
const sameGone = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((s, i) => s === b[i]);

/** One step on the sheet to take back (Strg+Z). */
export interface SheetStep {
  /** Is anything of the step still as it left it? Not after a new sheet, another paper or the same label set again. */
  left(): boolean;
  undo(): void;
}

/**
 * Notes how the sheet is now: how often each sticker is on it, the labels gone, where stickers were moved. The function
 * it gives back says what changed since, as one step to take back, or null. Asked again later, the step goes on
 * („Anzahl“: three clicks on + are one step). Undoing keeps what other steps changed meanwhile.
 */
export function watchSheet(): () => SheetStep | null {
  const paper = template.peek().id, copies = stickerCopies.peek(), used = usedSlots.peek(), pins = stickerPins.peek(), printed = printedSheet.peek();
  return () => {
    const after = { copies: stickerCopies.peek(), used: usedSlots.peek(), pins: stickerPins.peek(), printed: printedSheet.peek() };
    const keys = [...new Set([...Object.keys(copies), ...Object.keys(after.copies)])].filter((k) => copies[k] !== after.copies[k]);
    const gone = !sameGone(used, after.used), moved = pins !== after.pins;
    if (template.peek().id !== paper || (!keys.length && !gone && !moved)) return null;
    const keysLeft = () => keys.filter((k) => stickerCopies.peek()[k] === after.copies[k] && stickerItems.peek().some((i) => i.key === k));
    const goneLeft = () => gone && sameGone(usedSlots.peek(), after.used);
    const pinsLeft = () => stickerPins.peek() === after.pins;
    return {
      left: () => template.peek().id === paper && (!!keysLeft().length || goneLeft() || (moved && pinsLeft())),
      undo: () => batch(() => {
        const undoPins = pinsLeft(), back = goneLeft();
        for (const k of keysLeft()) setCopies(k, copies[k] ?? 1);
        if (back && !undoPins) setUsedSlots(used);
        else if (back) usedSlots.value = used;
        if (undoPins) stickerPins.value = pins;
        // The started sheet counts as used up by the print again, if it did.
        if (back && printedSheet.peek() === after.printed) printedSheet.value = printed;
      }),
    };
  };
}

export function resetPlacement() {
  stickerPins.value = null;
}

/** Stickers moved on each paper other than the one chosen now: back on that paper, they are where they were (audit R3 Sticker 3). */
const pinsByPaper = new Map<string, Moved>();
onPaperSwitch((from, to) => {
  const pins = stickerPins.peek();
  if (pins) pinsByPaper.set(from, pins);
  else pinsByPaper.delete(from);
  stickerPins.value = pinsByPaper.get(to) ?? null;
  pinsByPaper.delete(to);
});

// Once moved, every sticker keeps the label it has now: a new one, put into
// the first free label, stays there when another one is left out later.
// Filled anew in the plain order again, nothing counts as moved any more.
effect(() => {
  const moved = stickerPins.value;
  if (!moved || !movable.value) return;
  const now = placement.value;
  if (!now.moved) {
    stickerPins.value = null;
    return;
  }
  const keys = sheetItems.value.map((i) => i.key);
  const next = movedOf(pinsOf(keys, now.spots), slotsPerSheet(template.value), usedSlots.value);
  const pins = moved.pins;
  const same =
    next.perSheet === moved.perSheet &&
    next.blocked.join() === moved.blocked.join() &&
    Object.keys(next.pins).length === Object.keys(pins).length &&
    keys.every((k) => pins[k] && sameSpots([pins[k]], [next.pins[k]]));
  if (!same) stickerPins.value = next;
});
