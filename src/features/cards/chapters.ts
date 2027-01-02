/**
 * „Das sieht nach Kapiteln aus“ on the card pages (core/tonuino/chapters.ts): the words, and the switch to the mode
 * that plays the story in order.
 */
import { card, catalog, profile, updateCatalog } from '../../app/state';
import type { CardKey } from '../../app/cardkey';
import type { FirmwareProfile } from '../../core/tonuino/card';
import type { Catalog, FolderCard } from '../../core/tonuino/catalog';
import { chapterCard, CHAPTERS_TEXT } from '../../core/tonuino/chapters';
import { folderName } from '../../core/tonuino/sd';
import { applyFolderCard, extraLabel, type CardItem } from './items';
import { modeName } from './single';

const fits = (i: CardItem, c: Pick<Catalog, 'folders'> | null) => (i.data.folder ? chapterCard(i.data, c?.folders[folderName(i.data.folder)]) : undefined);

/** What one card with this folder and way of playing should play instead; undefined when it is fine. */
export function chapterAdvice(folder: number, value: FolderCard): Required<FolderCard> | undefined {
  return chapterCard(value, catalog.value?.folders[folderName(folder)]);
}

/** „Hörbuch nehmen“. */
export const takeMode = (mode: number): string => `${modeName(mode)} nehmen`;

export interface ChapterHint {
  items: CardItem[];
  /** „Das sieht nach Kapiteln aus“ and the folders, each once, however many cards they have. */
  title: string;
  text: string;
  button: string;
}

const SHOWN = 6;

/** One hint for all of `items`; undefined when none of them plays one chapter by chance. */
export function chapterHint(items: readonly CardItem[], c: Pick<Catalog, 'folders'> | null = catalog.value): ChapterHint | undefined {
  const found = items.flatMap((i) => { const to = i.unsupported ? undefined : fits(i, c); return to ? [{ i, mode: to.mode }] : []; });
  if (!found.length) return undefined;
  const folders = [...new Set(found.map((x) => x.i.data.folder))].sort((a, b) => a - b);
  const names = folders.slice(0, SHOWN).map((n) => `${folderName(n)} ${c!.folders[folderName(n)].title}`).join(', ');
  const modes = new Set(found.map((x) => x.mode));
  return {
    items: found.map((x) => x.i),
    title: CHAPTERS_TEXT,
    text: folders.length > SHOWN ? `${names} und ${folders.length - SHOWN} weitere` : names,
    button: modes.size === 1 ? takeMode(found[0].mode) : 'In Reihenfolge spielen',
  };
}

/** Gives these cards the way of playing that fits, in the list of the box; a name the app made for a further card goes with it. */
export function setChapterCards(c: Catalog, items: readonly CardItem[], prof: FirmwareProfile): void {
  for (const i of items) {
    const to = fits(i, c), entry = c.folders[folderName(i.data.folder)];
    if (!to || !entry) continue;
    if (!i.extra) {
      applyFolderCard(entry, to);
      entry.updatedAt = Date.now();
      continue;
    }
    const x = c.extraCards.find((e) => e.id === i.extra!.id);
    if (!x) continue;
    const made = x.label === extraLabel(x, prof);
    Object.assign(x, to);
    if (made) x.label = extraLabel(x, prof);
  }
}

/** Only with the box's SD card open: the list of a remembered box is never changed. */
export const canTakeMode = (): boolean => !!card.value?.catalog;

export async function playInOrder(items: readonly CardItem[], key: CardKey | undefined): Promise<void> {
  await updateCatalog((c) => setChapterCards(c, items, profile.value), { key });
}
