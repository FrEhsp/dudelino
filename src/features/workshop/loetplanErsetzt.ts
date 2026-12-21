/**
 * Wires of the base plan that a chosen extra replaces (Audit L1, LG1, TG1): its own wire list carries the new way, so
 * the base wire must not stand next to it as "geprüft" (who solders both bridges the extra). Used by the wire list and
 * the text steps of the web version (src/bs/loetplan.tsx).
 *
 * - "Kein Knacken" (lsaus) and "Kopfhörer erkennen" (hperkennung) take both speaker wires: their lists name + and −
 *   again ("wie bisher" for the one that stays).
 * - Pololu switch, battery and USB-C socket bring the power: the USB cable into the Nano goes.
 */
import type { ExtraId, LoetplanWahl } from './loetplan';
import type { ExtraPlan } from './loetplanVerdrahtung';
import { stufeVon, type BelegId, type Stufe } from './loetplanBelege';

export const LAUTSPRECHER_ERSETZT: readonly ExtraId[] = ['lsaus', 'hperkennung'];
export const STROM_ERSETZT: readonly ExtraId[] = ['pololu', 'akku', 'usbc'];

/** A wire of the base plan as both lists have it: aufbau() (Classic v1.7) and schema() (the other boards). */
export interface GrundKabel {
  belege: readonly BelegId[];
  von?: unknown;
  nach?: unknown;
  gruppe?: string;
}

const endeIst = (e: unknown, teil: string) => (Array.isArray(e) ? e[0] === teil : !!e && typeof e === 'object' && (e as { teil?: string }).teil === teil);

/** The extra (one of `extras`, chosen and drawn) that replaces this wire of the base plan, else undefined. */
export function ersetztDurch(w: LoetplanWahl, extras: readonly ExtraId[], k: GrundKabel): ExtraId | undefined {
  if (w.platine === 'aio' || w.platine === 'aioplus') return undefined;
  if (w.kh === 'keine' && endeIst(k.nach, 'ls')) return extras.find((x) => LAUTSPRECHER_ERSETZT.includes(x));
  if (k.belege.includes('usb') && (k.gruppe === 'strom' || endeIst(k.von, 'strom'))) return extras.find((x) => STROM_ERSETZT.includes(x));
  return undefined;
}

/** A line of a step's box: colour, from → to, level and proof. */
export interface Zeile {
  farbe: string | null;
  text: string;
  stufe: Stufe;
  belege: BelegId[];
  /** Not a wire: a pin that stays free (the list "Alle Drähte" and the count of places to check leave it out). */
  frei?: boolean;
}

/** The lines of an extra, from the same list as "Alle Drähte" (same colour, same level; Audit L2, LG2, LG3). */
export function zeilenVonExtra(x: ExtraPlan): Zeile[] {
  const out: Zeile[] = [];
  for (const [k, frei] of [...(x.plan?.kabel ?? []).map((k) => [k, false] as const), ...(x.plan?.frei ?? []).map((k) => [k, true] as const)]) {
    // The same line twice (two legs of one part to one place) is one line (Audit L14).
    if (out.some((z) => z.text === k.text && z.farbe === k.farbe)) continue;
    out.push({ farbe: k.farbe, text: k.text, stufe: stufeVon(k.belege), belege: [...k.belege], ...(frei ? { frei } : {}) });
  }
  return out;
}

/**
 * The lines of a base step of the drawing (loetplanBild listeVon) without those an extra replaces: the speaker step
 * with "Kein Knacken" or "Kopfhörer erkennen" (Audit L1). `von`/`nach` as listeVon gives them.
 */
export function grundZeileErsetzt(w: LoetplanWahl, extras: readonly ExtraId[], schritt: string, z: { nach: string }): ExtraId | undefined {
  if (schritt !== 'ton' || w.kh !== 'keine' || w.platine !== 'classic') return undefined;
  return /^Lautsprecher/.test(z.nach) ? extras.find((x) => LAUTSPRECHER_ERSETZT.includes(x)) : undefined;
}
