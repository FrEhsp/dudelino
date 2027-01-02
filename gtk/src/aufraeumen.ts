// Speicher aufräumen in GJS.
// GJS 1.80 (Linux Mint 22, Ubuntu 24.04): Bleibt ein schrittweiser GC mitten im Aufräumen stehen, verwirft GJS jeden
// Rückruf und jeden Klick, bis er fertig ist; und fertig wird er erst durch neue Arbeit in JS. Dann hängt alles.
// Ein voller GC, bevor der Speicher an die Grenze kommt, ab der ein schrittweiser beginnt, verhindert das.
// GJS sagt, wie weit die Grenze weg ist (0,2 ms), und er läuft, wenn die Hälfte des Platzes verbraucht ist.
import GLib from 'gi://GLib';
import System from 'system';

const text = new TextDecoder();
const lies = (p: string) => text.decode(GLib.file_get_contents(p)[1]);
/** Rechenzeit des Hauptfadens in ms; NaN, wenn sie sich nicht lesen lässt. */
const rechenzeit = () => { try { return parseInt(lies('/proc/self/schedstat')) / 1e6; } catch { return NaN; } };

/** Spätestens nach so viel Rechenzeit, was immer der Zähler sagt: GJS verrät nur den Speicher seines größten Bereichs. */
const RECHENZEIT_MAX = 500;
/** Bilder und Puffer zählt GJS nicht alle mit: Ist das Programm seit dem letzten GC um so viele Bytes gewachsen, läuft er auch. */
const ZUWACHS_MAX = 24 << 20;
/** Belegter Speicher des Programms in Bytes; NaN, wenn er sich nicht lesen lässt. */
const belegt = () => { try { return parseInt(lies('/proc/self/statm').split(' ')[1]) * 4096; } catch { return NaN; } };

const datei = GLib.build_filenamev([GLib.file_test('/dev/shm', GLib.FileTest.IS_DIR) ? '/dev/shm' : GLib.get_user_runtime_dir(), `dudelino-gc-${new Date().getTime()}-${GLib.random_int()}.json`]);
/** Platz bis zu den Grenzen [JS-Dinge, Puffer] in Bytes; null: GJS sagt es nicht. */
function platz(): [number, number] | null {
  try {
    (System as any).dumpMemoryInfo(datei);
    const s = lies(datei);
    const z = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)).zone;
    const p: [number, number] = [Math.min(z.gcAllocTrigger, z.gcTriggerBytes) - z.gcBytes, z.mallocTriggerBytes - z.mallocBytes];
    return p.every(Number.isFinite) ? p : null;
  } catch { return null; } finally { GLib.unlink(datei); }
}

let beimGc = NaN, zuletzt = NaN, belegtDanach = NaN, danach: [number, number] | null = null;
function gc() {
  System.gc();
  belegtDanach = belegt();
  danach = platz();
  beimGc = zuletzt = rechenzeit();
}
/** Alle 90 ms: Zwischen zwei Blicken liegen so höchstens 90 + 10 = 100 ms Rechenzeit. */
function blick() {
  const jetzt = rechenzeit();
  // Seit dem letzten GC nichts getan: Neuer Speicher entsteht nur durch Rechenzeit im Hauptfaden.
  if (jetzt - beimGc < 10) return true;
  // Gerade ist Ruhe: Was eben gebraucht wurde, gleich zurückgeben. Sonst nur, wenn es nötig ist.
  if (jetzt - zuletzt >= 2 && jetzt - beimGc < RECHENZEIT_MAX && belegt() - belegtDanach < ZUWACHS_MAX && danach) {
    zuletzt = jetzt;
    const p = platz();
    if (p && p[0] > danach[0] / 2 && p[1] > danach[1] / 2) return true;
  }
  gc();
  return true;
}
export function raeumeAuf() { GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, blick); }
