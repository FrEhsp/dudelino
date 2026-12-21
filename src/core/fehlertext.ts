/**
 * Englische Fehlermeldungen von GStreamer, GLib, dem Betriebssystem und Rust (os error)
 * in kurzes Deutsch. Ohne Anrede. Was nicht erkannt wird, bleibt, wie es ist: lieber eine
 * englische Meldung als gar keine (Audit 0.4.5, T12).
 */

interface Regel {
  muster: RegExp;
  text: string;
}

/** Die erste passende Regel gewinnt; die genaueren stehen oben. */
const REGELN: Regel[] = [
  // GStreamer (GtkMediaFile): „Failed to pause“, „Failed to play“, „Internal data stream error“ …
  { muster: /\bfailed to (pause|play|preroll|start|change state)\b/i, text: 'Abspielen hat nicht geklappt.' },
  { muster: /\binternal data (stream|flow) error\b/i, text: 'Die Datei ließ sich nicht abspielen.' },
  { muster: /\bcould not determine type of stream\b/i, text: 'Unbekanntes Dateiformat.' },
  { muster: /\b(no (suitable )?(decoder|plugin|codec)|missing (plugin|decoder|element))\b/i, text: 'Zum Abspielen fehlt ein Teil von GStreamer.' },
  { muster: /\bcould not open resource for (reading|writing)\b/i, text: 'Die Datei ließ sich nicht öffnen.' },
  { muster: /\bresource not found\b/i, text: 'Die Datei ist nicht mehr da.' },
  { muster: /\b(output|audio) device\b.*\b(not|unavailable|busy|failed)\b|\bno (audio|output) device\b/i, text: 'Kein Lautsprecher oder Kopfhörer bereit.' },
  // Dateisystem (GLib, errno, Rust „(os error N)“)
  { muster: /\bno space left on device\b|\(os error 28\)/i, text: 'Auf der SD-Karte ist kein Platz mehr.' },
  { muster: /\bread-only file system\b|\(os error 30\)/i, text: 'Die SD-Karte ist schreibgeschützt.' },
  { muster: /\bpermission denied\b|\boperation not permitted\b|\(os error (1|13)\)/i, text: 'Keine Schreibrechte.' },
  { muster: /\bno such file or directory\b|\bfile not found\b|\(os error 2\)/i, text: 'Datei oder Ordner nicht gefunden.' },
  { muster: /\bno such device\b|\bdevice not configured\b|\(os error (6|19)\)/i, text: 'Das Gerät ist nicht mehr da. Steckt es noch?' },
  { muster: /\bdevice or resource busy\b|\(os error 16\)/i, text: 'Das Gerät ist gerade belegt, zum Beispiel von einem anderen Programm.' },
  { muster: /\binput\/output error\b|\bi\/o error\b|\(os error 5\)/i, text: 'Lesen oder Schreiben auf dem Gerät hat nicht geklappt. Sitzt die SD-Karte richtig?' },
  { muster: /\bfile exists\b|\(os error 17\)/i, text: 'Die Datei gibt es schon.' },
  { muster: /\bis a directory\b|\(os error 21\)/i, text: 'Das ist ein Ordner, keine Datei.' },
  { muster: /\bnot a directory\b|\(os error 20\)/i, text: 'Das ist kein Ordner.' },
  { muster: /\bdirectory not empty\b|\(os error 39\)/i, text: 'Der Ordner ist nicht leer.' },
  { muster: /\bfile name too long\b|\(os error 36\)/i, text: 'Der Dateiname ist zu lang.' },
  { muster: /\btoo many open files\b|\(os error 24\)/i, text: 'Zu viele Dateien gleichzeitig offen.' },
  // Netz
  { muster: /\b(error resolving|name or service not known|could not resolve|temporary failure in name resolution)\b/i, text: 'Keine Verbindung zum Internet.' },
  { muster: /\bnetwork is unreachable\b|\bno route to host\b/i, text: 'Keine Verbindung zum Internet.' },
  { muster: /\bconnection refused\b/i, text: 'Die Gegenstelle hat die Verbindung abgelehnt.' },
  { muster: /\bconnection (reset|closed)\b/i, text: 'Die Verbindung ist abgebrochen.' },
  { muster: /\b(timed out|timeout)\b/i, text: 'Keine Antwort, Zeit abgelaufen.' },
  { muster: /\b(certificate|tls|ssl)\b/i, text: 'Die sichere Verbindung ließ sich nicht aufbauen.' },
  // Sonstiges
  { muster: /\boperation was cancelled\b|\boperation cancelled\b/i, text: 'Abgebrochen.' },
];

/** Die deutsche Meldung, wenn eine Regel passt; sonst undefined. */
export function fehlerRegel(text: string): string | undefined {
  for (const r of REGELN) if (r.muster.test(text)) return r.text;
  return undefined;
}

/**
 * Ein Fehlertext für die Anzeige. Erkannte englische Meldungen kommen auf Deutsch;
 * ein Pfad aus der Meldung bleibt dabei stehen, damit klar ist, welche Datei gemeint ist.
 * Deutsche oder unbekannte Meldungen bleiben, wie sie sind.
 */
export function fehlerAufDeutsch(text: string): string {
  const t = String(text ?? '').trim();
  if (!t) return 'Unbekannter Fehler.';
  const de = fehlerRegel(t);
  if (!de) return t;
  const pfad = /(?:^|[\s'"„(])(\/[^\s'"“):]+)/.exec(t)?.[1];
  return pfad ? `${de} (${pfad})` : de;
}

/** Wie fehlerAufDeutsch, für alles, was als Fehler geworfen wird (Error, GLib.Error, Zeichenkette). */
export function fehlerMeldung(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return fehlerAufDeutsch(String((e as { message: unknown }).message));
  if (typeof e === 'string') return fehlerAufDeutsch(e);
  try {
    return fehlerAufDeutsch(JSON.stringify(e));
  } catch {
    return fehlerAufDeutsch(String(e));
  }
}
