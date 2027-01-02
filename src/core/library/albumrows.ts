/**
 * The album next to each title of a folder that holds several albums
 *: it shows at a glance which titles a card "von … bis …"
 * should play. A folder with one album needs no such line, and neither does
 * a mix in which nearly every title comes from another album.
 */

const key = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('de');

/** The album of a track worth noting beside the folder's name: undefined when it is missing or says the same. */
export function otherAlbum(album: string | undefined, folderTitle: string | undefined): string | undefined {
  const a = album?.replace(/\s+/g, ' ').trim();
  return a && key(a) !== key(folderTitle) ? a : undefined;
}

export interface AlbumRow {
  file: string;
  album?: string;
  /** Name of the episode: a folder with episodes lists them in a section of its own. */
  episode?: string;
}

/**
 * The album to show per file (lower-case name); empty when it would say
 * nothing. Titles of the album the folder is named after carry no label; they
 * and titles without a noted album count as one group.
 */
export function albumsToShow(rows: readonly AlbumRow[], folderTitle?: string): Map<string, string> {
  const out = new Map<string, string>();
  if (new Set(rows.map((r) => key(r.episode)).filter(Boolean)).size > 1) return out;
  const albums = rows.map((r) => otherAlbum(r.album, folderTitle));
  const groups = new Set(albums.map(key)).size;
  if (groups < 2 || rows.length < 2 * groups) return out;
  // A single title that happens to carry an album name says nothing about the folder.
  const named = albums.filter(Boolean).map(key);
  if (new Set(named).size === named.length) return out;
  rows.forEach((r, i) => {
    if (albums[i]) out.set(r.file.toLowerCase(), albums[i]);
  });
  return out;
}
