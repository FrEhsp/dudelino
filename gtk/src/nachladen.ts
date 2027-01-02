// Lädt die Teile des Programms, die der Start ausgelassen hat (baue.mjs), wenn gerade nichts zu tun ist.
// Danach geht das erste PDF oder der erste Import ohne Wartezeit los. Und die Dateien dürfen sich ändern: Spielt die
// Paketverwaltung bei offenem Fenster eine neue Fassung ein, sind die alten Teile weg, und das Programm fände sie nicht mehr.
import GLib from 'gi://GLib';
import { HIER } from './pfade';

/** So lange nach dem Start, und so viel Ruhe vor jedem Teil (ms). */
const WARTEN = 4000, RUHE = 250;

const rechenzeit = () => { try { return parseInt(new TextDecoder().decode(GLib.file_get_contents('/proc/self/schedstat')[1])) / 1e6; } catch { return 0; } };

function teile(): string[] {
  const aus: string[] = [];
  try {
    const ordner = GLib.Dir.open(HIER, 0);
    for (let n = ordner.read_name(); n; n = ordner.read_name()) if (/^teil-\w+\.js$/.test(n)) aus.push(n);
  } catch { /* dann eben erst bei Bedarf */ }
  return aus;
}

export function ladeNach() {
  GLib.timeout_add(GLib.PRIORITY_LOW, WARTEN, () => {
    const offen = teile();
    let cpu = rechenzeit();
    GLib.timeout_add(GLib.PRIORITY_LOW, RUHE, () => {
      const jetzt = rechenzeit(), ruhig = jetzt - cpu < 15;
      cpu = jetzt;
      // Jemand arbeitet gerade: später.
      if (!ruhig) return true;
      const teil = offen.pop();
      if (!teil) return false;
      void import(GLib.filename_to_uri(`${HIER}/${teil}`, null)).catch(() => undefined).then(() => { cpu = rechenzeit(); });
      return true;
    });
    return false;
  });
}
