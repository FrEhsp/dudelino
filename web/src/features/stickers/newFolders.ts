/**
 * Picks the folders for the stickers on its own: on the first look at a card those never printed (or all), later the
 * ones that came to the card since, also while the app is open (core/stickers/newfolders.ts has the rule). What was
 * seen and printed is kept for each card on this computer. Started by restoreLooseStickers.
 */
import { batch, effect, signal, untracked } from '@preact/signals';
import { catalog } from '../../app/state';
import { firstSeen, pickNewFolders, printedChoice, type FolderMark, type NewFolderState } from '../../core/stickers/newfolders';
import { folderName } from '../../core/tonuino/sd';
import { kv } from '../../platform/web/idb';
import { cardItems, selectAll } from '../cards/items';
import { setLooseSelected, stickerItems } from './content';
import { asked } from './asked';
import { loadPrinted, neverPrinted, onPrinted, printedRecord } from './printedStore';
import { sheetRead } from './sheetStore';

const KEY = 'sticker-new:';

/** The state of the card at hand, once read back. */
const seen = signal<{ id: string; state: NewFolderState | null } | null>(null);
/** Cards looked at in this session: only the first look picks folders for an empty sheet. */
const looked = new Set<string>();
let writing: Promise<void> = Promise.resolve();
let started = false;

/** Resolves once the store holds the latest change. */
export function newFoldersSaved(): Promise<void> {
  return writing;
}

function keep(id: string, state: NewFolderState) {
  if (JSON.stringify(seen.peek()?.state) === JSON.stringify(state)) return;
  seen.value = { id, state };
  writing = writing.then(() => kv.set(KEY + id, state)).catch(() => undefined);
}

const folderMarks = (): FolderMark[] =>
  cardItems.value.flatMap((i) => (i.folder !== undefined && i.key === `f${i.folder}` ? [{ folder: i.folder, title: i.title, addedAt: catalog.value?.folders[folderName(i.folder)]?.addedAt ?? 0 }] : []));

const isState = (x: unknown): x is NewFolderState => !!x && typeof x === 'object' && !!(x as NewFolderState).known && typeof (x as NewFolderState).known === 'object';

/** Runs once, after the choice and the own pictures of the last visit are back. */
export async function followNewFolders(): Promise<void> {
  if (started) return;
  started = true;
  await loadPrinted();
  onPrinted(() => {
    const s = seen.peek();
    if (s?.state && s.id === catalog.peek()?.id) keep(s.id, printedChoice(s.state, stickerItems.peek().map((i) => i.key)));
  });
  effect(() => {
    const id = catalog.value?.id;
    if (!id || untracked(() => seen.value?.id) === id) return;
    seen.value = null;
    void kv
      .get<NewFolderState>(KEY + id)
      .catch(() => undefined)
      .then((s) => {
        if (catalog.peek()?.id === id) seen.value = { id, state: isState(s) ? s : null };
      });
  });
  effect(() => {
    const id = catalog.value?.id;
    const s = seen.value;
    // The choice of the last visit has to be back first (sheetStore).
    if (!id || s?.id !== id || sheetRead.value?.id !== id) return;
    const marks = folderMarks();
    if (!marks.length) return;
    untracked(() => batch(() => look(id, s.state, marks)));
  });
}

function look(id: string, state: NewFolderState | null, marks: FolderMark[]) {
  const folders = cardItems.value.filter((i) => i.folder !== undefined && i.key === `f${i.folder}`);
  const chosen = stickerItems.value.map((i) => i.key);
  const first = !looked.has(id);
  looked.add(id);
  const exactly = first && asked.card === id;
  asked.card = undefined;
  const next = state ? pickNewFolders(state, marks, chosen) : { state: firstSeen(marks), add: [], only: false };
  if (exactly) {
    // „Sticker drucken“ for certain folders: only these.
  } else if (first && !chosen.length) {
    selectAll(neverPrinted(printedRecord.value, id, folders) ?? folders, true);
  } else if (next.add.length) {
    if (next.only) {
      selectAll(cardItems.value, false);
      setLooseSelected(false);
    }
    const add = new Set(next.add);
    selectAll(folders.filter((i) => add.has(i.folder!)), true);
  }
  keep(id, next.state);
}
