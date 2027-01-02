// Suchen, Sortieren und Anzeigen im Regal, dieselben Regeln wie in main.ts der Linux-App (sucheTrifft, zeigenAuswahl).
import { signal } from '@preact/signals';
import { CONTENT_KINDS, type ShelfItem } from '../../../src/core/tonuino/catalog';
import { folderCardData } from '../../../src/features/cards/items';
import { modeName } from '../../../src/features/cards/single';
import { matchesSearch } from '../../../src/features/stickers/summary';

const nr2 = (n: number) => String(n).padStart(2, '0');

/** Art und Spielweise eines Ordners, z. B. „Hörspiel“, „Hörspielmodus“. */
export function artUndSpiel(s: ShelfItem): string[] {
  const art = CONTENT_KINDS.find((k) => k.id === s.entry?.kind)?.label;
  const spiel = s.entry ? modeName(folderCardData(s.number, s.entry.card, s.entry.kind).mode) : undefined;
  return [...new Set([art, spiel].filter((x): x is string => !!x))];
}

/** Zahlen eines Texts ohne führende Nullen. */
const zahlenIn = (t: string) => (t.match(/\d+/g) ?? []).map((z) => z.replace(/^0+(?=\d)/, ''));

/**
 * Trifft die Suche diesen Ordner? Jedes Wort muss vorkommen, in beliebiger Reihenfolge. Eine Zahl zählt nur im Namen und
 * als Ordnernummer und trifft den Anfang einer Zahl („7“ findet Ordner 07 und „Folge 7“, nicht 17 und nicht jeden
 * Ordner mit sieben Titeln). Wörter wie in der Sticker-Liste: „Preussler“ findet Preußler, „Baer“ und „Bar“ finden Bär.
 */
export function sucheTrifft(q: string, s: ShelfItem): boolean {
  const zahlen = zahlenIn(`${s.number} ${s.title} ${s.entry?.artist ?? ''}`);
  const text = [nr2(s.number), s.title, s.entry?.artist, ...artUndSpiel(s), ...(s.entry?.tracks ?? []).map((t) => t?.title)].filter(Boolean).join(' ');
  const worte = q.trim().split(/\s+/), istZahl = (w: string) => /^\d+$/.test(w);
  return worte.filter(istZahl).every((w) => nr2(s.number).startsWith(w) || zahlen.some((z) => (w[0] === '0' ? z === zahlenIn(w)[0] : z.startsWith(w))))
    && matchesSearch(worte.filter((w) => !istZahl(w)).join(' '), text);
}

export type Sortierung = 'nummer' | 'name' | 'neu';
export const SORTIERUNGEN: [Sortierung, string][] = [['nummer', 'Nummer'], ['name', 'Name'], ['neu', 'Zuletzt hinzugefügt']];
export type Anzeigen = 'alle' | 'cover' | 'sticker' | 'karte';
export const OHNE: [Exclude<Anzeigen, 'alle'>, string][] = [['cover', 'Ohne Cover'], ['sticker', 'Ohne Sticker'], ['karte', 'Ohne Karte']];
/** Welche Ordner kein Cover, keinen Sticker, keine Karte haben; null: nicht bekannt, steht nicht zur Wahl. */
export type Ohne = Record<Exclude<Anzeigen, 'alle'>, Set<number> | null>;

/** Wie die Ansicht (shelfView.ts) in diesem Browser gemerkt. */
const SORTIERT = 'tonuino-studio:regal-sortierung';
function gemerkt(): Sortierung {
  try { const g = localStorage.getItem(SORTIERT); return SORTIERUNGEN.find(([k]) => k === g)?.[0] ?? 'nummer'; } catch { return 'nummer'; }
}
export const sortierung = signal<Sortierung>(gemerkt());
export function sortiereNach(k: Sortierung) {
  sortierung.value = k;
  try { localStorage.setItem(SORTIERT, k); } catch { /* gesperrt: nur bis die App zugeht */ }
}
/** Bis die App zugeht, auch über einen Wechsel des Reiters. */
export const anzeigen = signal<Anzeigen>('alle');

export function sortiere(regal: readonly ShelfItem[], nach: Sortierung): ShelfItem[] {
  const nr = (a: ShelfItem, b: ShelfItem) => a.number - b.number;
  if (nach === 'name') return [...regal].sort((a, b) => a.title.localeCompare(b.title, 'de', { numeric: true }) || nr(a, b));
  if (nach === 'neu') return [...regal].sort((a, b) => (b.entry?.addedAt ?? 0) - (a.entry?.addedAt ?? 0) || nr(a, b));
  return [...regal].sort(nr);
}
