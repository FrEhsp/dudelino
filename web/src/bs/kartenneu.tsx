// Titel haben andere Nummern bekommen: welche Karten neu beschrieben werden müssen (kartenNeu in kartenstand.ts der
// Linux-App). Eine Frage und keine Meldung unten: die wäre weg, und die Karte spielte still das Falsche.
import { catalog, selection } from '../../../src/app/state';
import { cardChangeLines, type CardChange } from '../../../src/core/tonuino/movetracks';
import { folderName } from '../../../src/core/tonuino/sd';
import { extraSelection } from '../../../src/features/cards/items';
import { frage, nachladen } from './fenster';

/** Liefert, ob es gleich ans Beschreiben geht. */
export async function kartenNeu(alle: readonly CardChange[]): Promise<boolean> {
  if (!alle.length) return false;
  // Zwei Reparaturen nacheinander: je Karte zählt der letzte Stand.
  const cards = [...new Map(alle.map((x) => [`${x.folder}/${x.id ?? ''}`, x])).values()];
  const titel = (n: number) => catalog.peek()?.folders[folderName(n)]?.title || `Ordner ${folderName(n)}`;
  const neu = cards.filter((x) => x.how !== 'gone' && x.now);
  const ja = await frage({
    titel: cards.length === 1 ? 'Eine Karte passt nicht mehr' : `${cards.length} Karten passen nicht mehr`,
    text: <><p>Die Titel haben andere Nummern. Schon beschriebene Karten spielen sonst das Falsche.</p>{cardChangeLines(cards, titel).map((z) => <p key={z} class="mb-1">{z}</p>)}</>,
    ja: neu.length ? (neu.length === 1 ? 'Karte beschreiben' : 'Karten beschreiben') : 'Karten ansehen',
    nein: 'Später',
  });
  if (!ja) return false;
  selection.value = new Set(neu.filter((x) => x.id === undefined).map((x) => x.folder));
  extraSelection.value = new Set(neu.flatMap((x) => x.id ?? []));
  const m = await nachladen(() => import('./karte'));
  m?.vieleKarten();
  return true;
}
