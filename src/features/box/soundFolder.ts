import type { CatalogFolder } from '../../core/tonuino/catalog';
import type { SoundSuggestion } from '../../core/library/soundlookup';
import { isPlaceholderTitle } from '../../core/tonuino/series';

/** Writes the ticked titles into a folder's entry; its artist and its name only where there was none. */
export function soundIntoFolder(e: CatalogFolder, taken: readonly SoundSuggestion[], rows: readonly { file: string; durationSec?: number }[]): void {
  for (const v of taken) {
    const t = e.tracks.find((x) => x.file.toLowerCase() === v.file.toLowerCase());
    if (t) {
      t.title = v.title;
      delete t.titleAuto;
    } else e.tracks.push({ file: v.file, title: v.title, durationSec: rows.find((r) => r.file === v.file)?.durationSec });
  }
  // The same artist for every title is the folder's.
  const artist = taken[0]?.artist;
  if (!e.artist && artist && taken.length === rows.length && taken.every((v) => v.artist === artist)) e.artist = artist;
  const album = taken.find((v) => v.album)?.album;
  if (album && isPlaceholderTitle(e.title)) e.title = album;
}
