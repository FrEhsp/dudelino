// Merkt sich, welche Ordner der Box schon eine Karte haben (features/cards/writtenStore.ts), für „Ohne Karte“ auf
// „Meine Box“ (kartenstand.ts der GTK-App). Nur die eigene Karte eines Ordners zählt, keine Karte für einen Titel daraus.
import { catalog } from '../app/state';
import { folderName } from '../core/tonuino/sd';
import { markWritten } from '../features/cards/writtenStore';

export function karteGemerkt(...ordner: (number | undefined)[]) {
  const c = catalog.peek();
  markWritten(c?.id, ordner.filter((n): n is number => n !== undefined && n >= 1 && n <= 99).map((n) => ({ folder: n, addedAt: c?.folders[folderName(n)]?.addedAt })));
}
