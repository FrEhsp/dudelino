import { emptyEntry, type Catalog } from '../../core/tonuino/catalog';
import { otherAlbum } from '../../core/library/albumrows';
import { folderName } from '../../core/tonuino/sd';

/** A track row as the folder page shows it (see trackRows). */
export interface ShownRow {
  file: string;
  title: string;
  durationSec?: number;
  /** Album of the file, when the row knows it (rowsWithTags). */
  album?: string;
}

export { emptyEntry };

/**
 * Notes the rows shown now in the catalog. New tracks get the title and
 * length shown, swapped ones (`replaced`, file names) get them anew, since
 * the old title belonged to the old file. With `fill`, the other tracks keep
 * the title shown now too, even when it only came from the file name: needed
 * before the files get new names. "Übernehmen" and "Lücken schließen" both
 * use this, so closing a gap in a folder changed elsewhere takes over the new
 * state as well.
 */
export function applyShownRows(c: Catalog, folder: number, rows: readonly ShownRow[], opts: { replaced?: readonly string[]; fill?: boolean } = {}): void {
  const name = folderName(folder);
  const e = c.folders[name] ?? (c.folders[name] = emptyEntry(folder));
  const swapped = new Set((opts.replaced ?? []).map((x) => x.toLowerCase()));
  for (const r of rows) {
    const t = e.tracks.find((x) => x.file.toLowerCase() === r.file.toLowerCase());
    const album = otherAlbum(r.album, e.title);
    if (!t) e.tracks.push({ file: r.file, title: r.title, durationSec: r.durationSec, ...(album ? { album } : {}) });
    else if (swapped.has(r.file.toLowerCase())) {
      t.title = r.title;
      t.durationSec = r.durationSec;
      if (album) t.album = album;
      else delete t.album;
    } else if (opts.fill) {
      t.title ||= r.title;
      t.durationSec ??= r.durationSec;
      if (album) t.album ??= album;
    }
  }
}
