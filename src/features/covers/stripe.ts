/**
 * The colour of a folder's stripe on the shelf („Meine Box“) comes from its cover, as on the stickers; a folder without a cover keeps the fixed colour of its number. The colours are kept from start to
 * start under a key made of the picture's bytes, so the shelf shows them at once and a changed cover gets a new one.
 */
import { extractPalette, toHex } from '../../core/stickers/color';
import { stripeColor } from '../stickers/tape';

/** The picture is read at this size; the palette averages it down to 64, so the way it was shrunk hardly matters. */
export const STRIPE_PIXELS = 256;
const KEY = 'dudelino:streifen';
/** A card holds 99 folders; the colours of a few boxes stay. */
const KEEP = 400;

let known: Map<string, string> | undefined;

function colors(): Map<string, string> {
  if (known) return known;
  known = new Map();
  try {
    for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>)) if (typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v)) known.set(k, v);
  } catch {
    /* broken or blocked: measured again */
  }
  return known;
}

const keys = new WeakMap<Uint8Array, string>();
/** Length and samples of the bytes: the same picture read again has the same key. */
export function stripeKey(bytes: Uint8Array): string {
  let key = keys.get(bytes);
  if (!key) {
    let h = bytes.length;
    for (let i = 0; i < bytes.length; i += Math.max(1, bytes.length >> 8)) h = (h * 31 + bytes[i]) | 0;
    keys.set(bytes, (key = `${bytes.length}:${h}`));
  }
  return key;
}

/** The stripe's colour for this cover, or undefined when it has not been measured yet. */
export function knownStripe(bytes: Uint8Array): string | undefined {
  return colors().get(stripeKey(bytes));
}

/** Measures the cover's pixels (RGBA) and keeps the colour until the next saveStripes(). */
export function measureStripe(bytes: Uint8Array, rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): string {
  const color = toHex(stripeColor(extractPalette(rgba, width, height)));
  colors().set(stripeKey(bytes), color);
  return color;
}

/** Keeps the measured colours for the next start; the oldest go first. */
export function saveStripes(): void {
  const all = colors();
  for (const k of all.keys()) {
    if (all.size <= KEEP) break;
    all.delete(k);
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all)));
  } catch {
    /* blocked or full: measured again next time */
  }
}

/** Dark digits on a light stripe (yellow, light orange), white ones on every other. */
export function darkOnStripe(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36;
}
