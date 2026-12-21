/**
 * The folders of the open card (or the remembered box) without a cover, for
 * „Cover suchen“ wherever it is offered. On its own, so the card page can
 * ask without the code of the search dialog (BulkCoverDialog.tsx).
 */
import { useMemo } from 'preact/hooks';
import { coverlessFolders, type BulkTarget } from '../../core/stickers/bulkcover';
import { card, shownMemory } from '../../app/state';
import { CATALOG_FILE } from '../../core/tonuino/sd';

/**
 * Folders on the open card that have no cover yet (see coverlessFolders), with
 * the folders the app does not know yet.
 * `only` limits the list, e.g. to the folders picked for printing.
 */
export function coverlessOnCard(only?: readonly number[]): BulkTarget[] {
  const s = card.value;
  // The remembered box: the covers found wait on this device until its card is open again.
  const m = s ? null : shownMemory.value;
  if (m) return coverlessFolders(m.scan, m.catalog, m.coverUrls, only);
  if (s?.status !== 'ready' || !s.scan || !s.catalog) return [];
  // Folders without an entry too (audit R3 Cover 3, Audit 1b CG2), as „Name zu ungenau“; saving a
  // cover gives them their entry. Not while the tonuino-studio.json is unreadable: saving would
  // lay a new list over the old one.
  return coverlessFolders(s.scan, s.catalog, s.covers, only, !s.unreadable?.includes(CATALOG_FILE));
}

/** Folders on the open card without a cover, kept up to date for entry points like "Cover suchen". */
export function useCoverless(only?: readonly number[]): BulkTarget[] {
  const s = card.value;
  const m = shownMemory.value;
  const key = only?.join(',');
  return useMemo(() => coverlessOnCard(only), [s?.scan, s?.catalog, s?.covers, s?.status, m?.catalog, m?.coverUrls, key]);
}
