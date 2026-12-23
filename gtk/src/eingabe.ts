// Adw.EntryRow mit Haken: übernimmt auch, wenn man das Feld verlässt oder die Seite schließt (Audit 2, 1.4).
import Gtk from 'gi://Gtk?version=4.0';

export function uebernehmen(row, tun: (text: string) => void) {
  let zuletzt = row.text;
  const los = () => { if (row.text === zuletzt) return; zuletzt = row.text; tun(row.text); };
  row.connect('apply', los);
  const fokus = new Gtk.EventControllerFocus();
  fokus.connect('leave', los);
  row.add_controller(fokus);
  row.connect('unmap', los);
  row._uebernehmen = los;
  return los;
}

/** Eine Zählweise für Spieldauern überall (Audit 2, 5.3): „57 Min.“, „7 Std. 27 Min.“. */
export function dauer(sec?: number): string {
  if (!sec) return '';
  const m = Math.max(1, Math.round(sec / 60));
  return m < 60 ? `${m} Min.` : `${Math.floor(m / 60)} Std.${m % 60 ? ` ${m % 60} Min.` : ''}`;
}
