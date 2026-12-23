/**
 * One card at a time („Karte beschreiben“, 0.6): the folder, how the card
 * plays, and the one item the ways of writing take (ReaderPanel, BoxPanel,
 * QrPanel, UsbPanel, WifiPanel all take a list of CardItems).
 */
import type { TngRelease } from '../../core/tonuino/boxguide';
import type { CardData, FirmwareProfile } from '../../core/tonuino/card';
import { checkCardAgainstSd, describeCard, modeByCode } from '../../core/tonuino/modes';
import { folderName } from '../../core/tonuino/sd';
import { cardSummary, firmwareNeeds, supportProblem, type CardItem } from './items';

/**
 * The four ways a card plays that most cards need, in the firmware's own
 * names, the ones the box says in its menu and the forum uses (Frank
 * 2026-11-05: „einheitlich mit Begriffen der Firmware und Community“), in
 * the box's order. The sentence follows the box's own announcement.
 * Everything else is behind „Mehr Arten“. `box`: the name in the box's menu.
 */
export const FRONT_MODES: readonly { mode: number; name: string; text: string; box: string }[] = [
  { mode: 1, name: 'Hörspiel', text: 'Ein zufälliger Titel aus dem Ordner.', box: 'Hörspiel' },
  { mode: 2, name: 'Album', text: 'Der ganze Ordner der Reihe nach.', box: 'Album' },
  { mode: 3, name: 'Party', text: 'Der ganze Ordner gemischt.', box: 'Party' },
  { mode: 5, name: 'Hörbuch', text: 'Der ganze Ordner, die Box merkt sich den Titel.', box: 'Hörbuch' },
];

/** The name of how a card plays, as the box calls it. */
export function modeName(mode: number): string {
  return modeByCode(mode)?.name ?? `Modus ${mode}`;
}

/** Whether a card is one of the four in front: one whole folder, nothing more to set. */
export function isFrontCard(d: Pick<CardData, 'mode' | 'special' | 'special2'>): boolean {
  return FRONT_MODES.some((m) => m.mode === d.mode) && d.special === 0 && d.special2 === 0;
}

/** What is on the card, in one line: „Nr. 14 · Hörbuch“, „Nr. 03 · Einzel · Titel 4“. */
export function cardLine(d: CardData): string {
  const head = `Nr. ${folderName(d.folder)} · ${modeName(d.mode)}`;
  if (isFrontCard(d)) return head;
  const rest = cardSummary(d)
    .split(' · ')
    .slice(1)
    .filter((p) => !/^\d+ Titel$/.test(p));
  return [head, ...rest].join(' · ');
}

/** The folder after `n`, for „Nächste Karte“; none after 99. */
export function nextFolder(n: number): number | null {
  return n < 99 ? n + 1 : null;
}

/** The first free folder number from `from` on (not on the card and not waiting in the app), or null when all 99 are taken. */
export function firstFreeFolder(taken: ReadonlySet<number>, from = 1): number | null {
  for (let n = Math.max(1, from); n <= 99; n++) if (!taken.has(n)) return n;
  return null;
}

export interface SingleContext {
  /** The folder's name on the box, if the box is known. */
  title?: string;
  /** Tracks per folder on the open SD card; undefined without a card (nothing to check then). */
  trackCount?: (folder: number) => number | undefined;
  profile: FirmwareProfile;
  release?: TngRelease;
  /** Counts up for each card of a run, so the same card can be written twice (writeCards skips items it did). */
  copy?: number;
}

/** The one card to write, as the ways of writing take it. */
export function singleItem(data: CardData, ctx: SingleContext): CardItem {
  const tracks = ctx.trackCount?.(data.folder);
  return {
    key: `k${data.folder}-${data.mode}-${data.special}-${data.special2}#${ctx.copy ?? 0}`,
    folder: data.folder,
    title: ctx.title || `Nr. ${folderName(data.folder)}`,
    description: describeCard(data, ctx.profile),
    summary: cardSummary(data, tracks),
    data,
    problems: ctx.trackCount ? checkCardAgainstSd(data, ctx.trackCount) : [],
    unsupported: supportProblem(data, ctx.profile, ctx.release),
    needs: firmwareNeeds(data, ctx.profile, ctx.release),
  };
}

/** „Bei dir: …“ after „Spielt Ordner 3.“: its name, else what the card holds in it (Prüfrunde 1, bastler 16). */
export function folderWords(title: string | undefined, tracks: number | undefined): string {
  if (title) return `Auf der SD-Karte: ${title}`;
  if (tracks === undefined) return '';
  if (!tracks) return 'Der Ordner ist noch leer.';
  return `Auf der SD-Karte: ${tracks === 1 ? '1 Titel' : `${tracks} Titel`}, noch ohne Namen.`;
}
