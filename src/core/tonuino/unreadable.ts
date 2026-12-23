import type { Dir } from '../../platform/types';
import { CATALOG_FILE, COVERS_FILE } from './sd';

/**
 * App files on a card that were there but could not be read (the card reader
 * dropped off while writing, a half-written file). Such a file is never
 * overwritten or removed until a later reading works: the app would put an
 * empty or stale state over what may still be rescued (0.5.1, cover loss).
 */
const unreadable = new WeakMap<Dir, Set<string>>();

export class UnreadableCardFile extends Error {
  constructor(readonly file: string) {
    super(
      file === CATALOG_FILE
        ? 'Namen auf der SD-Karte nicht lesbar.'
        : 'Cover auf der SD-Karte nicht lesbar.',
    );
    this.name = 'UnreadableCardFile';
  }
}

/**
 * Der Zustand in einem Satz, für ein Banner über der Karte: was sich nicht lesen ließ.
 * `files` ist `card.value.unreadable` (app/state.ts). Leer: alles gelesen.
 */
export function unreadableNotice(files: readonly string[] | undefined): string | undefined {
  if (!files?.length) return undefined;
  const names = files.includes(CATALOG_FILE);
  const covers = files.includes(COVERS_FILE);
  if (names && covers) return 'Namen und Cover auf der SD-Karte nicht lesbar';
  if (covers) return 'Cover auf der SD-Karte nicht lesbar';
  return 'Namen auf der SD-Karte nicht lesbar';
}

/** Notes how reading an app file went; a later good reading lifts the block. */
export function noteRead(root: Dir, file: string, ok: boolean): void {
  const set = unreadable.get(root);
  if (ok) {
    set?.delete(file);
    return;
  }
  if (set) set.add(file);
  else unreadable.set(root, new Set([file]));
}

/** App files of this card that failed to read, in no particular order. */
export function unreadableFiles(root: Dir): string[] {
  return [...(unreadable.get(root) ?? [])];
}

/** Throws before a write over or a removal of an app file that failed to read. */
export function assertWritable(root: Dir, file: string): void {
  if (unreadable.get(root)?.has(file)) throw new UnreadableCardFile(file);
}

/** A deliberate full replacement (copy to another card): what failed to read there goes anyway. */
export function forgetUnreadable(root: Dir): void {
  unreadable.delete(root);
}

/**
 * The name a broken app file is kept under once it is set aside:
 * "tonuino-studio-kaputt-2026-11-13.json", with "-2", "-3" … when taken.
 */
export function asideName(file: string, taken: readonly string[], at = new Date()): string {
  const dot = file.lastIndexOf('.');
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const used = new Set(taken.map((t) => t.toLowerCase()));
  for (let i = 1; ; i++) {
    const name = `${file.slice(0, dot)}-kaputt-${day}${i > 1 ? `-${i}` : ''}${file.slice(dot)}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/**
 * Way out of an app file that keeps failing to read: it is renamed on the
 * card (asideName), so nothing in it is lost, and the block on it goes. The
 * app can write the file anew then. Returns each file with the name it is
 * kept under. Ask before: the names or covers in it no longer show.
 */
export async function setAsideUnreadable(root: Dir, at = new Date()): Promise<{ file: string; keptAs: string }[]> {
  const out: { file: string; keptAs: string }[] = [];
  const files = unreadableFiles(root).sort();
  if (!files.length) return out;
  const taken = (await root.list()).map((e) => e.name);
  for (const file of files) {
    if (!(await root.exists(file))) {
      noteRead(root, file, true);
      continue;
    }
    const keptAs = asideName(file, taken, at);
    await root.rename(file, keptAs);
    taken.push(keptAs);
    noteRead(root, file, true);
    out.push({ file, keptAs });
  }
  return out;
}
