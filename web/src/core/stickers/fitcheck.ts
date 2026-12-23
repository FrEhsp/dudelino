/**
 * "Sitzt es?" after the first print on a printer (Frank, 25.10.2026, TODO #128): instead of a test page
 * and a ruler, the user says where the printed sheet shows a white strip at the edge of the stickers
 * and about how wide it is; the whole print then moves that far the other way, through the printer
 * correction the test page also sets (calibration.ts). A white strip at the top of every sticker means
 * the print came out too low, so it moves up, and so on.
 *
 * Sides are those of the sheet as it lies in front of the user the way it came out of the printer,
 * printed side up and the hint line at the bottom (portrait stickers on it included).
 */
import { calibrationKey, normalizeCalibration, type Calibration } from './calibration';

export type FitSide = 'top' | 'bottom' | 'left' | 'right';

/** Where a white strip shows, on each axis at most one side; missing: none there. */
export interface FitAnswer {
  vertical?: { side: 'top' | 'bottom'; mm: number };
  horizontal?: { side: 'left' | 'right'; mm: number };
}

/** The widths to choose from, mm: from a hair to about a card's thickness three times over. */
export const FIT_AMOUNTS: readonly number[] = [0.5, 1, 1.5, 2, 3];

/** More than this one way, mm: the quick question is not enough, the test page measures it. */
export const FIT_MAX_MM = 3;

/**
 * The answer less the white margin the sheet was printed with (margin.ts): with a margin of 1 mm every
 * sticker is white 1 mm all round when it sits right, so only what is wider than that is the printer's
 * offset (Frank, 29.10.2026: "das sollte das Programm beachten, ob Rand oder nicht eingestellt ist").
 */
export function lessMargin(answer: FitAnswer, marginMm: number): FitAnswer {
  const m = Number.isFinite(marginMm) ? Math.max(0, marginMm) : 0;
  const out: FitAnswer = {};
  if (answer.vertical) out.vertical = { ...answer.vertical, mm: round2(Math.max(0, answer.vertical.mm - m)) };
  if (answer.horizontal) out.horizontal = { ...answer.horizontal, mm: round2(Math.max(0, answer.horizontal.mm - m)) };
  return out;
}

/** The correction after the answer, on top of the one the print was made with. */
export function correctionFor(current: Partial<Calibration> | null | undefined, answer: FitAnswer): Calibration {
  const c = normalizeCalibration(current);
  const dy = answer.vertical ? (answer.vertical.side === 'top' ? -1 : 1) * clampMm(answer.vertical.mm) : 0;
  const dx = answer.horizontal ? (answer.horizontal.side === 'left' ? -1 : 1) * clampMm(answer.horizontal.mm) : 0;
  const out: Calibration = { offsetXMm: round2(c.offsetXMm + dx), offsetYMm: round2(c.offsetYMm + dy) };
  if (c.scaleX !== 1) out.scaleX = c.scaleX;
  if (c.scaleY !== 1) out.scaleY = c.scaleY;
  return out;
}

/** Whether the answer moves anything. */
export function movesPrint(answer: FitAnswer): boolean {
  return (answer.vertical?.mm ?? 0) > 0 || (answer.horizontal?.mm ?? 0) > 0;
}

/** "Der Druck rückt 1,5 mm nach oben und 0,5 mm nach links." Empty when nothing moves. */
export function describeShift(answer: FitAnswer): string {
  const parts: string[] = [];
  const v = answer.vertical;
  const h = answer.horizontal;
  // White at the top: the print moves up into it.
  if (v && v.mm > 0) parts.push(`${mm(v.mm)} nach ${v.side === 'top' ? 'oben' : 'unten'}`);
  if (h && h.mm > 0) parts.push(`${mm(h.mm)} nach ${h.side === 'left' ? 'links' : 'rechts'}`);
  return parts.length ? `Der Druck rückt ${parts.join(' und ')}.` : '';
}

/** Key under which a printer counts as asked for one paper. */
export function fitKey(printer: string, templateId: string): string {
  return calibrationKey(printer, templateId);
}

function clampMm(v: number): number {
  return Number.isFinite(v) ? Math.min(Math.max(v, 0), 10) : 0;
}

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function mm(v: number): string {
  return `${String(round2(v)).replace('.', ',')} mm`;
}

/**
 * „Drucker einrichten“ (0.7, 07-entwuerfe 06-drucker-einrichten): the white
 * strip as one measures it on a printed label, for the correction kept now.
 * The inverse of `calibrationFromStrip`: a strip of the margin plus the shift,
 * on the side the print moves to. No shift on a side: none there.
 */
export function stripFromCalibration(current: Partial<Calibration> | null | undefined, marginMm: number): FitAnswer {
  const c = normalizeCalibration(current);
  const m = Number.isFinite(marginMm) ? Math.max(0, marginMm) : 0;
  const out: FitAnswer = {};
  if (c.offsetYMm) out.vertical = { side: c.offsetYMm < 0 ? 'top' : 'bottom', mm: round2(Math.abs(c.offsetYMm) + m) };
  if (c.offsetXMm) out.horizontal = { side: c.offsetXMm < 0 ? 'left' : 'right', mm: round2(Math.abs(c.offsetXMm) + m) };
  return out;
}

/**
 * The correction for the strip entered, in place of the one kept: what is
 * entered counts, it is not added to the old one (Frank, 29.10.2026). The
 * white margin of the stickers is taken off first; a printer scale from the
 * test page stays.
 */
export function calibrationFromStrip(current: Partial<Calibration> | null | undefined, answer: FitAnswer, marginMm: number): Calibration {
  const c = normalizeCalibration(current);
  return correctionFor({ offsetXMm: 0, offsetYMm: 0, scaleX: c.scaleX, scaleY: c.scaleY }, lessMargin(answer, marginMm));
}
