/**
 * New folder numbers for a selection that waits while the card changes:
 * another card was put in, or another tab (or program) took a number
 * meanwhile. Only new folders move. Titles for a folder of a card, and the
 * rest of a transfer that stopped, belong to that card and stay as they are.
 */
import { card } from '../../app/state';
import { refillTargets, session, withoutDoubles, type ImportAlbum } from './session';

/** Makes a folder of its own on the card, one that is not begun yet. */
const isNew = (a: ImportAlbum) => !a.append && !a.resume;

/** The selection holds something that can only go onto the card it was made for: titles for one of its folders, or a rest. */
export function boundToCard(s: Pick<typeof session.value, 'forFolder' | 'albums'>): boolean {
  return !!s.forFolder || s.albums.some((a) => !isNew(a));
}

/**
 * The new folders go onto the card that is open now, with its next free
 * numbers. Titles left out because the other card had them come back.
 */
export function moveToOpenCard(): void {
  if (!card.peek()?.scan) return;
  const s = session.peek();
  session.value = { ...s, albums: s.albums.map((a) => (isNew(a) ? withoutDoubles({ ...a, target: 0, keep: [...new Set([...(a.keep ?? []), 'card' as const, 'target' as const])] }) : a)) };
  refillTargets();
}

/** New folders whose number is taken on the card by now get the next free one. Says which moved. */
export function leaveTakenNumbers(): { title: string; from: number; to: number }[] {
  const taken = new Set(card.peek()?.scan?.folders.map((f) => f.number));
  const s = session.peek();
  const moving = new Map(s.albums.filter((a) => isNew(a) && taken.has(a.target)).map((a) => [a.id, a.target]));
  if (!moving.size) return [];
  session.value = { ...s, albums: s.albums.map((a) => (moving.has(a.id) ? { ...a, target: 0 } : a)) };
  refillTargets();
  return session.peek().albums.flatMap((a) => (moving.has(a.id) ? [{ title: a.title, from: moving.get(a.id)!, to: a.target }] : []));
}
