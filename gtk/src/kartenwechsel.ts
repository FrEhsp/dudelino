// Dialoge gehören zu der SD-Karte, für die sie geöffnet wurden (Prüfung 22.12.2026, R4, R7, N2). Verschwindet sie
// oder steckt eine andere, gehen sie zu; Dialoge mit eigener Arbeit bleiben offen und sperren nur ihren Knopf.
// Das ist die sichtbare Hälfte. Die andere: Jeder Schreibweg bekommt die Kennung der Karte mit (openCardKey, needCard
// in state.ts) und bricht ab, wenn sie nicht mehr passt.
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { effect, signal } from '@preact/signals';
import { card, openCardKey, shownMemory } from '../../src/app/state';
import { isCard, readingAgain, type CardKey } from '../../src/app/cardkey';
import { fixing } from '../../src/features/box/writeAccess';

export const HERAUSGEZOGEN = 'Die SD-Karte wurde herausgezogen.';

/**
 * Läuft bei jedem Wechsel, mit dem Grund oder null (Karte da). true: Der Dialog bleibt offen, weil ein Auftrag darin läuft
 * (er hält selbst an und sagt, was war; danach `kartePruefen()`) oder weil er eigene Arbeit enthält und nur seinen Knopf sperrt.
 */
type Bleibt = (grund: string | null) => boolean;
interface Eintrag { d: any; key: CardKey; f: any; bleibt?: Bleibt; umgebunden?: boolean }
const offene = new Set<Eintrag>();
/** Ein sichtbarer Dialog gehört zur offenen Karte. So lange wechselt die Arbeitskopie nicht von selbst zwischen SD-Karte und Kopie. */
export const dialogHaengt = () => [...offene].some((e) => e.d.get_root());
/** Zählt jeden, der zugeht: dann ist nachzuholen, was so lange wartete. */
export const dialogZu = signal(0);

/** null: die Karte ist da (oder wird gerade eingelesen), sonst der Satz dazu. */
export function grundFuer(key: CardKey): string | null {
  const s = card.peek();
  if (isCard(s, key) || readingAgain(s, key)) return null;
  // Die gemerkte Box ohne SD-Karte: dieselbe, solange keine andere gezeigt wird.
  if (!s) return !key.volumeId && shownMemory.peek()?.catalog.id === key.catalogId ? null : HERAUSGEZOGEN;
  if (s.status === 'scanning') return 'Die SD-Karte wird eingelesen …';
  if (s.status === 'error') return 'Die SD-Karte ist nicht lesbar.';
  return 'Jetzt steckt eine andere SD-Karte.';
}

function pruefe() {
  if (fixing.peek()) return; // „Schreibrechte holen“ bindet dieselbe Karte neu ein
  const s = card.peek();
  let sagen: (() => void) | null = null;
  for (const e of [...offene]) {
    // Nach „Schreibrechte holen“ liegt dieselbe Karte unter einem anderen Pfad.
    if (e.umgebunden && s?.catalog?.id === e.key.catalogId) e.key.volumeId = s.volume.id;
    if (s?.status !== 'scanning') e.umgebunden = false;
    if (!e.d.get_root()) continue; // noch nicht gezeigt
    const grund = grundFuer(e.key);
    // Wird gerade etwas eingelesen, steht noch nicht fest, welche Karte es ist.
    if (e.bleibt?.(grund) || !grund || s?.status === 'scanning') continue;
    offene.delete(e);
    // Einmal, auch wenn mehrere zugehen; gar nicht, wenn „Meine Box“ es schon als ganze Seite sagt.
    sagen = () => { if (!e.f.fehlerSeite?.get_mapped()) e.f.meldung(grund, { fehler: true }); };
    e.d.can_close = true;
    // Fragen antworten dabei mit „Abbrechen“; Dialoge ohne Rückfrage, zu retten ist ohne die Karte nichts.
    if (e.d instanceof Adw.AlertDialog) e.d.close(); else e.d.force_close();
  }
  // Erst wenn die Dialoge weg sind: Solange einer offen ist, landet die Meldung in ihm.
  if (sagen) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { sagen(); return GLib.SOURCE_REMOVE; });
}
let uhr = 0;
const bald = () => { uhr ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { uhr = 0; pruefe(); return GLib.SOURCE_REMOVE; }); };
effect(() => { void card.value; void shownMemory.value; if (fixing.value) for (const e of offene) e.umgebunden = true; bald(); });

/**
 * Der Dialog `d` gehört zur Karte, die jetzt offen ist. Liefert ihre Kennung für die Schreibwege (undefined: keine Karte offen).
 */
export function zurKarte(f: any, d: any, bleibt?: Bleibt): CardKey | undefined {
  const da = openCardKey();
  if (!da) return undefined;
  const key = { ...da };
  const e: Eintrag = { d, key, f, bleibt };
  offene.add(e);
  d.connect('closed', () => { offene.delete(e); dialogZu.value++; });
  return key;
}
/** Ein Auftrag in einem Dialog ist fertig: jetzt nachsehen, ob seine Karte noch da ist. */
export const kartePruefen = bald;
