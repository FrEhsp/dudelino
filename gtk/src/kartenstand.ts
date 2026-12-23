// Merkt sich, welche Ordner der Box schon eine Karte haben (Kern: writtenStore.ts): fürs Regal, „Ohne Karte“.
import Gtk from 'gi://Gtk?version=4.0';
import { catalog } from '../../src/app/state';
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
