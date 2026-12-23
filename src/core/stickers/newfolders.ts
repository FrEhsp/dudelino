/**
 * New folders are picked for the stickers on their own (Frank 20.12.2026: „Neue Ordner tauchen nicht auf“).
 *
 * After printing or saving the PDF the choice is done with: folders that come to the card then are the only ones
 * picked. A choice changed by hand since, or never printed at all, is kept and the new folders join it.
 *
 * Pure: the page keeps the state for each card (features/stickers/newFolders.ts).
 */

/** What tells a folder from another one under the same number. */
export interface FolderMark {
  folder: number;
  title: string;
  /** CatalogFolder.addedAt; 0 while the folder has no entry yet. */
  addedAt: number;
}

export interface NewFolderState {
  /** Every folder seen on this card so far, by its number. Kept when a folder goes: "Rückgängig" brings back no new one. */
  known: Readonly<Record<string, Omit<FolderMark, 'folder'>>>;
  /** The keys of the stickers printed last while their choice is still untouched by new folders; null: nothing printed. */
  done: readonly string[] | null;
}

export interface NewFolders {
  state: NewFolderState;
  /** Folders to pick now, by number; empty: nothing new. */
  add: number[];
  /** Only these: everything picked until now is printed. */
  only: boolean;
}

/** The new folders of a card and what they do to the choice. `chosen`: the keys of all stickers picked now. */
export function pickNewFolders(state: NewFolderState, folders: readonly FolderMark[], chosen: readonly string[]): NewFolders {
  const now = new Map(folders.map((f) => [String(f.folder), f]));
  const sameEntry = (a: Omit<FolderMark, 'folder'>, b: Omit<FolderMark, 'folder'>) => a.addedAt === b.addedAt && a.title === b.title;
  const add: number[] = [];
  for (const f of folders) {
    const old = state.known[String(f.folder)];
    // The same folder, renamed, or noted before it had an entry.
    if (old && (!old.addedAt || !f.addedAt || old.addedAt === f.addedAt || old.title === f.title)) continue;
    // Moved here from another number, which holds something else now.
    const moved = f.addedAt && Object.entries(state.known).some(([nr, k]) => nr !== String(f.folder) && sameEntry(k, f) && !(now.has(nr) && sameEntry(now.get(nr)!, k)));
    if (!moved) add.push(f.folder);
  }
  const known = { ...state.known };
  for (const f of folders) known[String(f.folder)] = { title: f.title, addedAt: f.addedAt };
  const only = add.length > 0 && !!state.done && sameKeys(state.done, chosen);
  return { state: { known, done: add.length ? null : state.done }, add, only };
}

/** A card seen for the first time: everything on it is known, nothing printed. */
export function firstSeen(folders: readonly FolderMark[]): NewFolderState {
  return pickNewFolders({ known: {}, done: null }, folders, []).state;
}

/** After printing or saving for printing: this choice is done with. */
export function printedChoice(state: NewFolderState, chosen: readonly string[]): NewFolderState {
  return { ...state, done: [...chosen].sort() };
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  const set = new Set(b);
  return set.size === new Set(a).size && a.every((k) => set.has(k));
}
