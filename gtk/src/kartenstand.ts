// Merkt sich, welche Ordner der Box schon eine Karte haben (Kern: writtenStore.ts): fürs Regal, „Ohne Karte“.
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import type { Fenster } from './main';
import { catalog, selection } from '../../src/app/state';
import { cardChangeLines, type CardChange } from '../../src/core/tonuino/movetracks';
import { extraSelection } from '../../src/features/cards/items';
import { folderName } from '../../src/core/tonuino/sd';
import { markWritten } from '../../src/features/cards/writtenStore';

export function karteGemerkt(...ordner: number[]) {
  const c = catalog.value;
  markWritten(c?.id, ordner.filter((n) => n >= 1 && n <= 99).map((n) => ({ folder: n, addedAt: c?.folders[folderName(n)]?.addedAt })));
}

/** Steht in der Fußleiste, wo eben noch der Knopf „… fertig“ war. */
export function fertigText(text: string) {
  const b = new Gtk.Box({ spacing: 6 });
  b.append(new Gtk.Image({ icon_name: 'object-select-symbolic', css_classes: ['success'] }));
  b.append(new Gtk.Label({ label: text }));
  return b;
}

/**
 * Titel haben andere Nummern bekommen: sagt, welche Karten neu beschrieben werden müssen, und öffnet sie auf Wunsch
 * gleich unter „Viele Karten auf einmal“. Kein Toast: der wäre weg, und die Karte spielte still das Falsche.
 * Liefert, ob es gleich ans Beschreiben geht.
 */
export function kartenNeu(f: Fenster, alle: readonly CardChange[]): Promise<boolean> {
  if (!alle.length) return Promise.resolve(false);
  // Zwei Reparaturen nacheinander: je Karte zählt der letzte Stand.
  const cards = [...new Map(alle.map((x) => [`${x.folder}/${x.id ?? ''}`, x])).values()];
  const titel = (n: number) => catalog.value?.folders[folderName(n)]?.title || `Ordner ${folderName(n)}`;
  const neu = cards.filter((x) => x.how !== 'gone' && x.now);
  const d = new Adw.AlertDialog({
    heading: cards.length === 1 ? 'Eine Karte passt nicht mehr' : `${cards.length} Karten passen nicht mehr`,
    body: `Die Titel haben andere Nummern. Schon beschriebene Karten spielen sonst das Falsche.\n\n${cardChangeLines(cards, titel).join('\n')}`,
  });
  d.add_response('nein', 'Später'); d.add_response('ja', neu.length ? (neu.length === 1 ? 'Karte beschreiben' : 'Karten beschreiben') : 'Karten ansehen');
  d.set_response_appearance('ja', Adw.ResponseAppearance.SUGGESTED);
  d.set_default_response('ja'); d.set_close_response('nein');
  return new Promise((ok) => {
    d.connect('response', (_d, r) => {
      if (r === 'ja') {
        selection.value = new Set(neu.filter((x) => x.id === undefined).map((x) => x.folder));
        extraSelection.value = new Set(neu.flatMap((x) => x.id ?? []));
        void import('./viele').then((m) => m.vieleKarten(f));
      }
      ok(r === 'ja');
    });
    d.present(f.win);
  });
}
