import type { Catalog, CatalogTrack } from './catalog';

/**
 * How much the files on a card probably lie in pieces. People report boxes that stop, skip or never say that a title
 * ended after a lot of deleting and copying, and that formatting and copying everything in one go cured it
 * (forum 13623, 14803, 14907); sorting the folder alone did not.
 *
 * FAT fills a card from front to back: what is copied in one go lies in one piece. Only after something was deleted
 * are there holes, and a new file put into one goes on in the next where the hole is too small. Some systems look for
 * room from the front at every insert, others go on behind the last file and come back to the holes once the card's end
 * is reached; the app cannot see which. So it counts only what may have gone into holes: the files added after others
 * went, and never more than went. Titles added to a card nobody deleted from count nothing, and neither does deleting
 * alone: what is left still lies in one piece.
 *
 * The count is part of the card's list (Catalog.pieces) and is made where that list is saved (saveCatalog), by what the
 * list said before and says now. So every way to delete, add or rewrite titles counts, without knowing of it, also
 * when a run stopped and its rest is noted later. Renaming, sorting and moving a file leave its size and count nothing.
 */
export interface Pieces {
  /** Titles and bytes that went since the card was last filled in one go: the holes. */
  gone: number;
  goneBytes: number;
  /** Titles and bytes that came after that, at most as much as went. */
  filled: number;
  filledBytes: number;
}

/** From here on the card is offered to be rebuilt: so many titles … */
export const PIECES_TITLES = 30;
/**
 * … and this part of the music on the card. Each hole cuts about one file, so a folder swapped now and then leaves a
 * few pieces at most, on a card that holds hundreds of titles; a quarter of all the music takes many changes, or a
 * thorough clear-out. Both, so that neither many short songs nor two long audiobooks are enough.
 */
export const PIECES_PART = 0.25;

/** Tracks the app only got to know now: their files were on the card before (copied with another program), nobody knows since when. */
const found = new WeakSet<CatalogTrack>();
export function notePresent(t: CatalogTrack): void {
  found.add(t);
}

/** The count after the list changed from `before` to `after`; undefined while there is nothing to count. */
export function countPieces(before: Pick<Catalog, 'folders'> | null, after: Pick<Catalog, 'folders' | 'pieces'>): Pieces | undefined {
  if (!before) return after.pieces;
  const path = (folder: string, t: CatalogTrack) => `${folder}/${t.file.toLowerCase()}`;
  const old = new Map<number, number>();
  const unsized = new Set<string>();
  const names = new Set<string>();
  for (const [folder, f] of Object.entries(before.folders)) {
    for (const t of f.tracks) {
      names.add(path(folder, t));
      if (t.size === undefined) unsized.add(path(folder, t));
      else old.set(t.size, (old.get(t.size) ?? 0) + 1);
    }
  }
  let added = 0, addedBytes = 0, stayed = false;
  for (const [folder, f] of Object.entries(after.folders)) {
    for (const t of f.tracks) {
      if (names.has(path(folder, t))) stayed = true;
      if (t.size === undefined) { stayed = true; continue; }
      const n = old.get(t.size) ?? 0;
      if (n) {
        old.set(t.size, n - 1);
        stayed = true;
      } else if (!found.has(t) && !unsized.has(path(folder, t))) {
        added++;
        addedBytes += t.size;
      }
    }
  }
  // Nothing of before is left: the card was cleared, and there is no hole between files.
  if (names.size && !stayed) return undefined;
  let gone = 0, goneBytes = 0;
  for (const [size, n] of old) {
    gone += n;
    goneBytes += n * size;
  }
  const p = after.pieces ?? { gone: 0, goneBytes: 0, filled: 0, filledBytes: 0 };
  if (!gone && (!added || !p.gone)) return after.pieces;
  const sum = { gone: p.gone + gone, goneBytes: p.goneBytes + goneBytes };
  return { ...sum, filled: Math.min(sum.gone, p.filled + added), filledBytes: Math.min(sum.goneBytes, p.filledBytes + addedBytes) };
}

/** Whether rebuilding the card is worth offering. `onCard`: the bytes of all titles on it now. */
export function manyPieces(p: Pieces | undefined, onCard: number): boolean {
  return !!p && p.filled >= PIECES_TITLES && p.filledBytes > 0 && p.filledBytes >= onCard * PIECES_PART;
}

/** The count as kept in the list; what is no number there counts as never counted. */
export function parsePieces(v: unknown): Pieces | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const r = v as Record<string, unknown>;
  const n = (k: keyof Pieces) => (typeof r[k] === 'number' && Number.isFinite(r[k]) && (r[k] as number) >= 0 ? (r[k] as number) : NaN);
  const p: Pieces = { gone: n('gone'), goneBytes: n('goneBytes'), filled: n('filled'), filledBytes: n('filledBytes') };
  return Object.values(p).some(Number.isNaN) || !p.gone ? undefined : p;
}
