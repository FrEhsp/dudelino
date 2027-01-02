// Dateien hineinziehen in der Desktop-App: dort kommen sie nicht als DOM-Ereignis an, sondern über die Plattform
// (plat().onFileDrop), für das ganze Fenster auf einmal. Wer Dateien nimmt (Fenster, „Titel hinzufügen“, Ablage in
// „Entdecken“, eigenes Cover), meldet sich hier an; wer zuletzt kam und gerade nimmt, bekommt sie. Im Browser tut
// ablegen() nichts, dort gelten die dragover/drop-Ereignisse der Seiten.
import { platform } from '../../../src/app/state';
import type { ByteSource } from '../../../src/platform/types';

export interface Ablage {
  /** Nimmt sie gerade Dateien? */
  nimmt: () => boolean;
  /** Die Dateien, und was unter dem Zeiger lag. */
  dateien: (q: ByteSource[], ziel: Element | null) => void;
  /** Dateien sind über dem Fenster (oder wieder weg). */
  drueber?: (ja: boolean) => void;
}

const ablagen: Ablage[] = [];
let ab: (() => void) | undefined;
let gezeigt: Ablage | undefined;
const dran = () => [...ablagen].reverse().find((a) => a.nimmt());
function zeige(a: Ablage | undefined) {
  if (gezeigt === a) return;
  gezeigt?.drueber?.(false);
  gezeigt = a;
  a?.drueber?.(true);
}

/** Meldet eine Ablage an; liefert die Abmeldung. */
export function ablegen(a: Ablage): () => void {
  const p = platform.peek();
  if (!p?.onFileDrop) return () => undefined;
  ablagen.push(a);
  ab ??= p.onFileDrop(
    (q, at) => { zeige(undefined); dran()?.dateien(q, at ? document.elementFromPoint(at.x, at.y) : null); },
    (ja) => zeige(ja ? dran() : undefined),
  );
  return () => {
    const i = ablagen.indexOf(a);
    if (i >= 0) ablagen.splice(i, 1);
    if (gezeigt === a) gezeigt = undefined;
    if (!ablagen.length) { ab?.(); ab = undefined; }
  };
}
