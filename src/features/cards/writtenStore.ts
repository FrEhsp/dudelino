/**
 * Which folders of a box already have a card, kept on this computer like the
 * printed stickers (stickers/printedStore.ts), so the shelf can show the ones
 * "Ohne Karte". Per box (Catalog.id) the time each folder was added when its
 * card was written: a card only points at the folder's number, so a new name
 * changes nothing, but other content under the same number counts as without
 * a card.
 */
import { signal } from '@preact/signals';
import { kv } from '../../platform/web/idb';
import { decodeCard } from '../../core/tonuino/card';
import { modeByCode } from '../../core/tonuino/modes';
import { withPrinted, type PrintedRecord } from '../stickers/printedStore';

const KEY = 'cards-written';

/** A folder, and when its content came to the box (CatalogFolder.addedAt). */
export interface FolderWithCard {
  folder: number;
  addedAt?: number;
}

/** Box id → folder number → addedAt as text, empty when it was not known. */
export const writtenRecord = signal<PrintedRecord>({});

let loading: Promise<void> | null = null;
let writing: Promise<void> = Promise.resolve();

/** Reads the record of earlier cards once per start. */
export function loadWritten(): Promise<void> {
  loading ??= kv
    .get<PrintedRecord>(KEY)
    .then((stored) => {
      if (stored) writtenRecord.value = withPrinted(stored, writtenRecord.value);
    })
    // Without the store no folder has a remembered card, nothing worse.
    .catch(() => undefined);
  return loading;
}

/** These folders have a card now. */
export function markWritten(boxId: string | undefined, folders: readonly FolderWithCard[]): void {
  if (!boxId || !folders.length) return;
  writtenRecord.value = withPrinted(writtenRecord.value, { [boxId]: Object.fromEntries(folders.map((f) => [String(f.folder), String(f.addedAt ?? '')])) });
  // Not over earlier boxes: what the store holds is read first.
  writing = writing
    .then(loadWritten)
    .then(() => kv.set(KEY, writtenRecord.peek()))
    .catch(() => undefined);
}

/**
 * The folder a card read just now plays on this SD card; undefined when it
 * plays nothing here (empty, special card, other data, or a folder or title
 * this SD card does not have: then it belongs to another box).
 */
export function folderOfReadCard(data: Uint8Array, trackCount: (folder: number) => number | undefined): number | undefined {
  const d = decodeCard(data);
  if (d.kind !== 'tonuino') return undefined;
  const { folder, mode, special, special2 } = d.data;
  const params = modeByCode(mode)?.params;
  const tracks = folder >= 1 && folder <= 99 ? (trackCount(folder) ?? 0) : 0;
  if (!params || !tracks) return undefined;
  if (params === 'track' && (special < 1 || special > tracks)) return undefined;
  if (params === 'range' && (special < 1 || special2 < special || special2 > tracks)) return undefined;
  return folder;
}

/**
 * Of `folders`, those without a remembered card. Null when nothing is
 * remembered for this box: its cards may well be older than the record.
 */
export function withoutCard<T extends FolderWithCard>(record: PrintedRecord, boxId: string | undefined, folders: readonly T[]): T[] | null {
  const done = boxId ? record[boxId] : undefined;
  if (!done || !Object.keys(done).length) return null;
  return folders.filter((f) => {
    const at = done[String(f.folder)];
    return at === undefined || (at !== '' && f.addedAt !== undefined && at !== String(f.addedAt));
  });
}
