import Gtk from 'gi://Gtk?version=4.0';

/**
 * Lange Arbeiten im Hintergrund (Frank 15.11.: „Könnt er so Sachen nicht im Hintergrund machen und man benutzt das
 * Programm weiter“): Sichern, Arbeitskopie. Oben in der Kopfleiste ein Knopf mit Kreisel, solange etwas läuft;
 * darin je Arbeit Titel, Balken und „Öffnen“ bzw. „Anhalten“.
 */

export interface Aufgabe {
  /** `sofort`: gleich zeichnen, etwa als Antwort auf einen Klick. */
  stand(anteil: number | null, text?: string, sofort?: boolean): void;
  /** Ab jetzt lässt sie sich nicht mehr anhalten. */
  ohneAnhalten(): void;
  fertig(): void;
}

interface Eintrag {
  titel: string;
  anteil: number | null;
  text: string;
  oeffnen?: () => void;
  anhalten?: () => void;
}

const laufend = new Set<Eintrag>();
let knopf: Gtk.MenuButton | null = null;
let liste: Gtk.Box | null = null;
let dreh: Gtk.Spinner | null = null;

/** Der Knopf für die Kopfleiste (einmal). */
export function hintergrundKnopf(): Gtk.MenuButton {
  if (knopf) return knopf;
  liste = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 14, margin_top: 10, margin_bottom: 10, margin_start: 10, margin_end: 10, width_request: 300 });
  const pop = new Gtk.Popover({ child: liste });
  dreh = new Gtk.Spinner({ spinning: false });
  knopf = new Gtk.MenuButton({ child: dreh, popover: pop, visible: false, tooltip_text: 'Läuft im Hintergrund', css_classes: ['flat'] });
  return knopf;
}

function zeichnen() {
  if (!knopf || !liste || !dreh) return;
  knopf.visible = laufend.size > 0;
  dreh.spinning = laufend.size > 0;
  if (!laufend.size) knopf.popdown();
  for (let k = liste.get_first_child(); k; k = liste.get_first_child()) liste.remove(k);
  for (const e of laufend) {
    const b = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
    b.append(new Gtk.Label({ label: e.titel, xalign: 0, css_classes: ['heading'], wrap: true }));
    const bar = new Gtk.ProgressBar({ fraction: e.anteil ?? 0 });
    if (e.anteil == null) bar.pulse();
    b.append(bar);
    if (e.text) b.append(new Gtk.Label({ label: e.text, xalign: 0, wrap: true, css_classes: ['caption', 'dim-label'] }));
    const knoepfe = new Gtk.Box({ spacing: 6, halign: Gtk.Align.END });
    if (e.anhalten) { const a = new Gtk.Button({ label: 'Anhalten' }); a.connect('clicked', () => e.anhalten?.()); knoepfe.append(a); }
    if (e.oeffnen) { const o = new Gtk.Button({ label: 'Öffnen' }); o.connect('clicked', () => { knopf?.popdown(); e.oeffnen?.(); }); knoepfe.append(o); }
    if (knoepfe.get_first_child()) b.append(knoepfe);
    liste.append(b);
  }
}

/** Eine Arbeit anmelden; `fertig()` meldet sie wieder ab. */
export function aufgabe(titel: string, opts: { oeffnen?: () => void; anhalten?: () => void } = {}): Aufgabe {
  const e: Eintrag = { titel, anteil: null, text: '', ...opts };
  laufend.add(e);
  zeichnen();
  let zuletzt = 0;
  return {
    stand(anteil, text = '', sofort = false) {
      e.anteil = anteil; e.text = text;
      // Nicht bei jeder Datei neu bauen: höchstens alle halbe Sekunde.
      const jetzt = Date.now();
      if (!sofort && jetzt - zuletzt < 500) return;
      zuletzt = jetzt;
      zeichnen();
    },
    ohneAnhalten() { e.anhalten = undefined; e.anteil = null; e.text = ''; zeichnen(); },
    fertig() { laufend.delete(e); zeichnen(); },
  };
}

/** Was gerade läuft, für „Wirklich schließen?“. */
export const laufendeTitel = () => [...laufend].map((e) => e.titel);
