// Eine Bauart für Anleitungen (Audit 0.4.5, L9): die Ziffer steht als Präfix vor der Zeile, nicht als „1.“ im Text.
// Abläufe zeigen dagegen „Schritt N von M: Titel“ als Überschrift.
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';

export const ziffer = (n: number) => new Gtk.Label({ label: String(n), css_classes: ['title-3', 'accent'], width_chars: 2, valign: Gtk.Align.CENTER });

/** Ein Schritt an der Box (boxguide.ts). Was nur manche Boxen fragen, steht mit „?“ statt einer Nummer da, wie in „Box einstellen“. */
export function schritteAnDerBox(steps) {
  let n = 0;
  return steps.map((st) => {
    const sagt = st.hear && !st.text.includes(st.hear) ? `Box sagt: ${st.hear}` : '';
    const z = new Adw.ActionRow({ title: st.text, subtitle: [st.optional ? 'Nur falls die Box fragt' : '', sagt].filter(Boolean).join('\n'), title_lines: 0, subtitle_lines: 0, use_markup: false });
    const nr = ziffer(st.optional ? 0 : ++n);
    if (st.optional) { nr.label = '?'; nr.css_classes = ['title-3', 'dim-label']; }
    z.add_prefix(nr);
    return z;
  });
}

/** Zeile einer Anleitung: Ziffer davor, Text darf umbrechen. */
export function anleitungZeile(n: number, titel: string, untertitel?: string, kl: string[] = []) {
  const z = new Adw.ActionRow({ title: titel, subtitle: untertitel ?? '', title_lines: 0, subtitle_lines: 0, use_markup: false, css_classes: kl });
  z.add_prefix(ziffer(n));
  return z;
}
