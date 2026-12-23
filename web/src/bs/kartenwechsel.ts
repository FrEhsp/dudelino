// Dialoge gehören zu der SD-Karte, für die sie geöffnet wurden (Prüfung 22.12.2026, R4, R5, X2), wie gjs/src/kartenwechsel.ts
// der GTK-App. Verschwindet sie oder steckt eine andere, gehen sie zu (fenster.tsx, brauchtKarte); Dialoge mit eigener
// Arbeit (Titel hinzufügen, Titel-Infos, Zuschneiden, Aufnehmen) bleiben offen und sperren nur ihren Knopf: useGrund().
// Die andere Hälfte: Jeder Schreibweg bekommt die Kennung der Karte mit, die beim Öffnen da war (openCardKey, useKey).
import { useContext, useRef } from 'preact/hooks';
import { card, openCardKey, shownMemory } from '../app/state';
import { isCard, readingAgain, type CardKey } from '../app/cardkey';
import { EbenenKontext } from './fenster';

/** null: die Karte ist da (oder wird gerade neu eingelesen), sonst der Satz dazu. */
export function grundFuer(key: CardKey | undefined): string | null {
  const s = card.value;
  if (!key) return null;
  if (isCard(s, key) || readingAgain(s, key)) return null;
  // Die gemerkte Box ohne SD-Karte: dieselbe, solange keine andere gezeigt wird.
  if (!s) return !key.volumeId && shownMemory.value?.catalog.id === key.catalogId ? null : 'Die SD-Karte wurde herausgezogen.';
  if (s.status === 'scanning') return 'Die SD-Karte wird eingelesen …';
  if (s.status === 'error') return 'Die SD-Karte ist nicht lesbar.';
  return 'Jetzt steckt eine andere SD-Karte.';
}

/** Die Kennung der Karte, zu der dieser Dialog, diese Unterseite oder dieser Ordner gehört: die beim Öffnen. */
export function useKey(): CardKey | undefined {
  const e = useContext(EbenenKontext);
  const eigen = useRef(e?.key ?? openCardKey());
  return eigen.current;
}
/** Warum in diesem Dialog gerade nichts auf die Karte kann, oder null. */
export const useGrund = (): string | null => grundFuer(useKey());
