// Eine Bauart für Anleitungen (Audit 0.4.5, L9): die Ziffer steht als Präfix vor der Zeile, nicht als „1.“ im Text.
// Abläufe zeigen dagegen „Schritt N von M: Titel“ als Überschrift.
// @ts-nocheck
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';

export const ziffer = (n: number) => new Gtk.Label({ label: String(n), css_classes: ['title-3', 'accent'], width_chars: 2, valign: Gtk.Align.CENTER });

/** Zeile einer Anleitung: Ziffer davor, Text darf umbrechen. */
export function anleitungZeile(n: number, titel: string, untertitel?: string, kl: string[] = []) {
  const z = new Adw.ActionRow({ title: titel, subtitle: untertitel ?? '', title_lines: 0, subtitle_lines: 0, use_markup: false, css_classes: kl });
  z.add_prefix(ziffer(n));
  return z;
}
