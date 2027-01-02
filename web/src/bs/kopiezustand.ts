// Die Arbeitskopie der SD-Karte auf dem Computer (arbeitskopie.tsx, nur Desktop-App), soweit die gemeinsamen Seiten sie
// zeigen: die Zeile über dem Regal und der Schalter in den Einstellungen. Im Browser bleibt beides leer.
import { signal } from '@preact/signals';

/** Der Schalter in den Einstellungen; null: gibt es hier nicht. */
export const arbeitskopie = signal<{ an: boolean; ordner: string; setzen: (an: boolean) => void } | null>(null);

/** Was sie gerade tut oder was auf die Karte wartet, mit einem Knopf. */
export const kopieZeile = signal<{ text: string; knopf?: string; tun?: () => void } | null>(null);

/** Das Laufwerk, als das die Kopie offen ist. */
export const kopieLaufwerk = signal<string | null>(null);
