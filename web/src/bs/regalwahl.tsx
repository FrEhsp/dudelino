// Mehrere Ordner im Regal auswählen, wie in main.ts der Linux-App (regalMarke, regalWahlZeigen, regalTaste): Strg+Klick
// dazu und weg, Umschalt+Klick der Bereich, am Finger lange drücken und dann tippen. Unten die Leiste mit dem, was mit
// allen zusammen geht.
import { effect, signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { card, openCardKey } from '../../../src/app/state';
import type { ShelfItem } from '../../../src/core/tonuino/catalog';
import { dialoge, leisteOffen, meldung, meldungZuruecknehmen, nachladen, offenesFach, schmal, seiten, stickerFuer, tab } from './fenster';
import { grundFuer } from './kartenwechsel';
import { Knopf, Menu, zeigeKontextMenue } from './ui';
import { fachWechseln, ordnerLoeschen, ordnerLoeschenMehrere } from './kartenteil';

interface RegalWahl {
  nrn: ReadonlySet<number>;
  /** Am Finger: ein Tippen wählt dazu oder weg, statt zu öffnen. */
  modus: boolean;
}
const LEER: RegalWahl = { nrn: new Set(), modus: false };
export const regalWahl = signal<RegalWahl>(LEER);
/** Zuletzt angeklickt: von hier bis zur nächsten Kachel wählt Umschalt. */
let anker: number | null = null;
export const regalWahlWeg = () => { regalWahl.value = LEER; };

// Eine andere SD-Karte: dieselben Nummern sind andere Ordner.
{
  let vorher: string | undefined;
  effect(() => { const id = card.value?.volume.id; if (id !== vorher) { vorher = id; regalWahlWeg(); anker = null; } });
}

/** Die gewählten Ordner, soweit sie gerade zu sehen sind (Suche, Filter). Ohne Auswahl keiner, auch wenn ein Ordner offen ist. */
export function regalGewaehlt(sichtbar: readonly ShelfItem[]): ShelfItem[] {
  const w = regalWahl.value;
  const l = sichtbar.filter((s) => w.nrn.has(s.number));
  return l.length > 1 || w.modus ? l : [];
}

const bereich = (sichtbar: readonly ShelfItem[], bis: number): number[] => {
  const alle = sichtbar.map((s) => s.number);
  const von = Math.max(0, alle.indexOf(anker ?? offenesFach.peek() ?? -1)), b = alle.indexOf(bis);
  return alle.slice(Math.min(von, b), Math.max(von, b) + 1);
};
function umschalten(nr: number, modus = regalWahl.peek().modus) {
  const w = regalWahl.peek();
  // Der offene Ordner ist schon markiert und zählt mit, wie in der Linux-App.
  const n = new Set(w.nrn.size || modus ? w.nrn : offenesFach.peek() !== null ? [offenesFach.peek()!] : []);
  if (!n.delete(nr)) n.add(nr);
  anker = nr;
  regalWahl.value = modus && !n.size ? LEER : { nrn: n, modus };
}

/** Klick auf eine Kachel oder Zeile: öffnen, mit Strg oder Umschalt (oder beim Auswählen am Finger) wählen. */
export function regalKlick(e: MouseEvent, s: ShelfItem, sichtbar: readonly ShelfItem[], onOpen: (s: ShelfItem) => void) {
  const strg = e.ctrlKey || e.metaKey, w = regalWahl.peek();
  if (e.shiftKey) { regalWahl.value = { ...w, nrn: new Set([...(strg || w.modus ? w.nrn : []), ...bereich(sichtbar, s.number)]) }; return; }
  if (strg || w.modus) { umschalten(s.number); return; }
  regalWahlWeg();
  anker = s.number;
  onOpen(s);
}
/** Strg+Leertaste: diese Kachel dazu oder weg, wie Strg+Klick. */
export const regalDazu = (nr: number) => umschalten(nr);
/** Langes Drücken mit dem Finger: diese Kachel ist gewählt, ab jetzt wählt jedes Tippen. */
export const regalLang = (s: ShelfItem) => { if (!regalWahl.peek().nrn.has(s.number) || !regalWahl.peek().modus) umschalten(s.number, true); };
/** Umschalt+Pfeil: die Auswahl bis zu dieser Kachel. */
export function regalBis(von: number, bis: number, sichtbar: readonly ShelfItem[]) {
  if (regalWahl.peek().nrn.size < 2) anker = von;
  regalWahl.value = { ...regalWahl.peek(), nrn: new Set(bereich(sichtbar, bis)) };
}

const istEntf = (e: KeyboardEvent) => e.key === 'Delete' || (e.key === 'Backspace' && /Mac|iPhone|iPad/.test(navigator.platform));
/** Tasten auf dem Regal: Strg+A wählt alle, Entf löscht (mit Rückfrage), F2 benennt um, Esc hebt die Auswahl auf. */
export function useRegalTasten(sichtbar: readonly ShelfItem[], umbenennen: (nr: number) => void) {
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.defaultPrevented || tab.peek() !== 'box' || seiten.peek().length || dialoge.peek().length || document.querySelector('.dropdown-menu.show')) return;
      const ziel = e.target as Element | null;
      if (ziel?.closest('.split-sidebar') || ziel?.matches('input, textarea, select')) return;
      const imRegal = !!ziel?.closest('.regal-inhalt'), frei = ziel === document.body && !leisteOffen.peek();
      const gewaehlt = regalGewaehlt(sichtbar), ohne = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      const tut = (f: () => unknown) => { e.preventDefault(); e.stopPropagation(); void f(); };
      if (ohne && e.key === 'Escape') { if (gewaehlt.length) tut(regalWahlWeg); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a' && (imRegal || frei) && sichtbar.length > 1) {
        tut(() => { regalWahl.value = { nrn: new Set(sichtbar.map((s) => s.number)), modus: regalWahl.peek().modus }; });
        return;
      }
      // Strg+Z auf dem Regal: „Rückgängig“ der Meldung, die gerade dasteht (gelöschte Ordner). Im offenen Ordner macht es fach.tsx.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z' && (imRegal || frei) && offenesFach.peek() === null) {
        if (meldungZuruecknehmen()) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
      // Ändern geht nur auf der eingesteckten SD-Karte, nicht an einer gemerkten Box.
      if (!ohne || card.peek()?.status !== 'ready') return;
      const nr = Number(ziel?.closest<HTMLElement>('[data-ordner]')?.dataset.ordner ?? NaN);
      if (istEntf(e) && (gewaehlt.length || imRegal)) {
        const was = gewaehlt.length ? gewaehlt : sichtbar.filter((s) => s.number === nr);
        if (was.length) tut(() => regalLoeschen(was));
      } else if (e.key === 'F2' && imRegal && nr && gewaehlt.length < 2) tut(() => fachWechseln(nr, () => umbenennen(nr)));
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [sichtbar]);
}

const regalLoeschen = async (was: ShelfItem[]) => { if (was.length > 1 ? await ordnerLoeschenMehrere(was) : await ordnerLoeschen(was[0])) regalWahlWeg(); };
const wahlDrucken = (gewaehlt: ShelfItem[]) => { const nrn = gewaehlt.map((s) => s.number); if (regalWahl.peek().modus) regalWahlWeg(); stickerFuer(nrn); };
const wahlLaut = (gewaehlt: ShelfItem[]) => void nachladen(() => import('./lautstaerke')).then((m) => m?.vieleAngleichen(gewaehlt));

/** Rechtsklick auf eine von mehreren gewählten Kacheln: was die Leiste unten kann. */
export function regalWahlMenue(gewaehlt: ShelfItem[], x: number, y: number, el: HTMLElement) {
  // Steckt inzwischen eine andere SD-Karte, meinen die Nummern dort andere Ordner.
  const key = openCardKey();
  const hier = (tun: () => void) => () => { const grund = grundFuer(key); if (grund) meldung(grund); else tun(); };
  zeigeKontextMenue(x, y, [
    { label: 'Sticker drucken', onClick: hier(() => wahlDrucken(gewaehlt)) },
    { label: 'Lautstärke anpassen …', onClick: hier(() => wahlLaut(gewaehlt)) },
    { divider: true },
    { label: `${gewaehlt.length} Ordner löschen`, danger: true, onClick: hier(() => void regalLoeschen(gewaehlt)) },
  ], el);
}

/** Ab zwei gewählten Ordnern (am Finger ab dem ersten): was mit allen zusammen geht. */
export function RegalLeiste({ gewaehlt, fest }: { gewaehlt: ShelfItem[]; /** gemerkte Box: nichts zu ändern */ fest?: boolean }) {
  if (!gewaehlt.length) return null;
  const laut = () => wahlLaut(gewaehlt);
  return (
    <div class="fach-leiste regal-leiste fuss-sicher" role="region" aria-label="Gewählte Ordner">
      <Knopf art="flat" icon="x-lg" label="Auswahl aufheben" onClick={regalWahlWeg} />
      <span class="heading flex-grow-1 min-w-0" aria-live="polite">{gewaehlt.length} Ordner gewählt</span>
      <div class="d-flex gap-2 ms-auto">
        <Knopf onClick={() => wahlDrucken(gewaehlt)}>Sticker drucken</Knopf>
        {/* Schmal passt nicht alles nebeneinander: dann steht das Seltene im Menü. */}
        {fest ? null : schmal.value ? <Menu label="Mehr" items={[{ label: 'Lautstärke anpassen …', onClick: laut }, { label: 'Löschen', onClick: () => void regalLoeschen(gewaehlt) }]} />
          : <><Knopf onClick={laut}>Lautstärke anpassen …</Knopf><Knopf onClick={() => void regalLoeschen(gewaehlt)}>Löschen</Knopf></>}
      </div>
    </div>
  );
}
