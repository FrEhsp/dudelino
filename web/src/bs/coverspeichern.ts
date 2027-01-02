// Saving one folder's cover from the web dialogs: a folder the catalog does not know yet
// (copied onto the SD card by hand) gets its entry first, else setCovers leaves the picture unused and the dialog
// said „Cover gespeichert“ with no cover. When the cover still is not noted, this throws instead.
import { card, updateCatalog, type CoverChange } from '../../../src/app/state';
import type { CardKey } from '../../../src/app/cardkey';
import { setCoversAnywhere } from '../../../src/app/waiting';
import { emptyEntry } from '../../../src/features/box/shownRows';
import { folderName } from '../../../src/core/tonuino/sd';

/** Gives the folders the catalog of the open card does not know yet an entry, so a cover for them is noted (1b C1, CG2). */
export async function eintraegeAnlegen(folders: readonly number[], key?: CardKey): Promise<void> {
  const c = card.peek();
  const neu = c?.catalog ? folders.filter((f) => !c.catalog!.folders[folderName(f)]) : [];
  if (!neu.length) return;
  await updateCatalog((cc) => { for (const f of neu) cc.folders[folderName(f)] ??= emptyEntry(f); }, { touchFolders: neu, key });
}

export async function speichereCover(ch: CoverChange, key?: CardKey): Promise<void> {
  if (ch.data) await eintraegeAnlegen([ch.folder], key);
  const notiert = await setCoversAnywhere([ch], { key });
  if (!notiert.includes(ch.folder)) throw new Error('Die SD-Karte wurde inzwischen gewechselt.');
}

/** True when the browser can open the picture (a broken file or a text named .jpg: false) */
export async function bildGeht(blob: Blob): Promise<boolean> {
  try {
    (await createImageBitmap(blob)).close();
    return true;
  } catch {
    return false;
  }
}
