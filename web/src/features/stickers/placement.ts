import { batch, computed, effect, signal } from '@preact/signals';
import { arrange, blockedSlots, layOut, moveSticker, movedOf, pinsOf, place, sameSpots, type Moved, type Spot } from '../../core/stickers/placement';
import { slotsPerSheet } from '../../core/stickers/slots';
import { stickerItems, type StickerItem } from './content';
import { onPaperSwitch, template, usedSlots } from './design';

/**
 * Stickers moved by hand on the sheet (core/stickers/placement.ts): null while
 * they fill the labels in order. Only for this visit, like the labels marked
 * as gone; kept when the selection changes. Another paper or labels marked as
 * gone or back fill the labels anew in the order the stickers had.
 */
export const stickerPins = signal<Moved | null>(null);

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
  const items = stickerItems.value;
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
  const keys = stickerItems.value.map((i) => i.key);
  const perSheet = slotsPerSheet(template.value);
  const pins = moveSticker(keys, placement.value.spots, from, to, perSheet, usedSlots.value);
  if (!pins) return false;
  stickerPins.value = movedOf(pins, perSheet, usedSlots.value);
  return true;
}

/**
 * Marks labels of the first sheet as gone (or free again) without the stickers sliding along (Frank 14.11.2026:
 * "Alle bleiben, nur einer weicht"): every sticker keeps its label, only one on a label now gone goes to the next free
 * one. As abgezogenSetzen in sticker.ts of the GTK app 0.4.38; also for "Erstes freies Feld".
 */
export function setUsedSlots(next: number[]) {
  const t = template.value, n = slotsPerSheet(t);
  const items = stickerItems.value, now = placement.value.spots;
  if (!n || !items.length || !movable.value || now.length < items.length) { usedSlots.value = next; return; }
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
  batch(() => { usedSlots.value = next; stickerPins.value = movedOf(pinsOf(keys, spots), n, next); });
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
  const keys = stickerItems.value.map((i) => i.key);
  const next = movedOf(pinsOf(keys, now.spots), slotsPerSheet(template.value), usedSlots.value);
  const pins = moved.pins;
  const same =
    next.perSheet === moved.perSheet &&
    next.blocked.join() === moved.blocked.join() &&
    Object.keys(next.pins).length === Object.keys(pins).length &&
    keys.every((k) => pins[k] && sameSpots([pins[k]], [next.pins[k]]));
  if (!same) stickerPins.value = next;
});
