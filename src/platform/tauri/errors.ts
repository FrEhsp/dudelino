/**
 * Errors of the desktop bridge. Rust returns stable codes; here they become
 * Error objects with a `code` and a German message that says what
 * happened and what to do now.
 */

/**
 * Where an error happened, which decides its wording: fs = SD card or a
 * folder used like one, save = exporting a generated file, dialog = picking
 * or dropping files, remount = "Schreibrechte holen" (mounting the card
 * again for this user), app = everything else.
 */
export type ErrorArea = 'fs' | 'volume' | 'remount' | 'serial' | 'nfc' | 'audio' | 'http' | 'dialog' | 'save' | 'speech' | 'print' | 'cd' | 'app';

export interface HintInfo {
  id: string;
  /** German explanation. */
  text: string;
  /** Extra facts, e.g. the device path. */
  detail?: string;
  /** Command to paste into a terminal. */
  command?: string;
}

export class TauriPlatformError extends Error {
  readonly code: string;
  /** Technical detail from the backend, for logs and support. */
  readonly detail?: string;
  /** Follow-up advice (ids with German text). */
  readonly hints: HintInfo[];

  constructor(code: string, message: string, detail?: string, hints: HintInfo[] = []) {
    super(message);
    this.name = code === 'cancelled' ? 'AbortError' : 'TauriPlatformError';
    this.code = code;
    this.detail = detail;
    this.hints = hints;
  }
}

const AREA_MESSAGES: Record<string, string> = {
  'fs:not-found': 'Die Datei oder der Ordner wurde nicht gefunden.',
  'fs:permission':
    'Keine Schreibrechte für die SD-Karte oder den Ordner. Wie sie zu bekommen sind, steht unter „Meine Box“.',
  // macOS only: „Nicht erlauben“ when it asked for removable media, or switched off later.
  'fs:privacy': 'Der Mac lässt Dudelino nicht an die SD-Karte. Erlauben unter Systemeinstellungen › Datenschutz & Sicherheit › Dateien und Ordner › Dudelino, dann die App neu starten.',
  'fs:busy': 'Die Datei wird gerade von einem anderen Programm benutzt.',
  'fs:no-space': 'Auf der SD-Karte ist kein Platz mehr frei.',
  'fs:read-only': 'Die SD-Karte ist schreibgeschützt. Abhilfe: den kleinen Schalter an der Seite der Karte nach oben schieben, Karte neu einstecken.',
  'fs:exists': 'Es gibt schon eine Datei mit diesem Namen.',
  'fs:not-empty': 'Der Ordner ist nicht leer.',
  'fs:invalid-name': 'Der Name enthält Zeichen, die auf der SD-Karte nicht erlaubt sind.',
  'fs:io': 'Die SD-Karte antwortet nicht. Wurde sie herausgezogen?',
  'fs:not-a-file': 'Hier liegt ein Ordner statt einer Datei.',
  'fs:not-a-directory': 'Hier liegt eine Datei statt eines Ordners.',
  'fs:cross-device': 'Verschieben geht nur innerhalb derselben SD-Karte.',
  'fs:not-allowed': 'Auf diesen Ort darf Dudelino nicht zugreifen.',
  'fs:too-many-files': 'Der Ordner enthält zu viele Dateien.',
  'fs:source-changed': 'Die Quelldatei hat sich während des Kopierens verändert.',
  'volume:busy': 'Die SD-Karte wird noch benutzt.',
  'volume:unsupported': 'Diese SD-Karte lässt sich hier nicht auswerfen.',
  'volume:permission': 'Zum Auswerfen fehlt die Berechtigung.',
  'volume:not-found': 'Die SD-Karte ist nicht mehr da. Vielleicht wurde sie schon entfernt.',
  'remount:busy':
    'Die Karte wird gerade benutzt.',
  'remount:permission': 'Das System hat es nicht erlaubt.',
  'remount:unsupported': 'Das geht auf diesem Computer nicht.',
  'remount:unchanged':
    'Die Karte ist neu eingebunden, aber immer noch ohne Schreibrechte.',
  'remount:read-only': 'Die SD-Karte ist schreibgeschützt. Abhilfe: den kleinen Schalter an der Seite der Karte nach oben schieben, Karte neu einstecken.',
  'remount:not-found': 'Die SD-Karte ist nicht mehr da.',
  'remount:other': 'Das hat nicht geklappt.',
  'volume:not-allowed': 'Auf diesen Ort darf Dudelino nicht zugreifen.',
  'serial:permission': 'Kein Zugriff auf die Box.',
  'serial:busy': 'Die Box wird gerade von einem anderen Programm benutzt, zum Beispiel von der Arduino-IDE.',
  'serial:not-found': 'Die Box wurde nicht gefunden.',
  'serial:disconnected': 'Die Verbindung zur Box ist abgebrochen.',
  'serial:closed': 'Die Verbindung zur Box ist schon geschlossen.',
  'serial:cancelled': 'Die Einrichtung wurde abgebrochen.',
  'serial:unsupported': 'Das ist auf diesem System nicht nötig.',
  'nfc:pcsc-unavailable': 'Der Dienst für NFC-Leser läuft nicht.',
  'nfc:no-reader': 'Kein NFC-Leser gefunden.',
  'nfc:no-card': 'Keine Karte auf dem Leser.',
  'nfc:wrong-card': 'Inzwischen liegt eine andere Karte auf dem Leser. Nichts geschrieben.',
  'nfc:auth-failed': 'Die Karte ist gesperrt: Ihr Schlüssel wurde geändert, zum Beispiel von einer Handy-App.',
  'nfc:unsupported-card': 'Diese Karte passt nicht zur TonUINO-Box.',
  'nfc:write-failed': 'Die Karte ließ sich nicht beschreiben. Sie gehört flach, mittig und allein auf den Leser. Klappt es mit anderen Karten, ist diese schreibgeschützt oder kaputt.',
  'nfc:verify-failed': 'Beim Prüfen stand etwas anderes auf der Karte.',
  'nfc:read-failed': 'Die Karte ließ sich nicht lesen. Sie gehört flach, mittig und allein auf den Leser.',
  'nfc:busy': 'Der NFC-Leser wird gerade von einem anderen Programm benutzt.',
  'cd:busy': 'Das CD-Laufwerk wird gerade von einem anderen Programm benutzt.',
  'cd:permission': 'Dieses Benutzerkonto darf das CD-Laufwerk nicht benutzen.',
  'cd:no-space': 'Auf dem Computer ist kein Platz mehr frei.',
  'cd:io': 'Das CD-Laufwerk antwortet nicht.',
  'cd:disc-gone': 'Die CD ist nicht mehr im Laufwerk.',
  'cd:disc-changed': 'Im Laufwerk liegt jetzt eine andere CD.',
  'cd:unreadable': 'Der Titel ist nicht lesbar.',
  'audio:unsupported-format': 'Dieses Audioformat ist unbekannt.',
  'audio:decode-failed': 'Die Audiodatei ist beschädigt oder unvollständig.',
  'audio:not-found': 'Die Audiodatei wurde nicht gefunden. Wurde sie verschoben oder gelöscht?',
  'audio:closed': 'Die Audiodatei ist schon geschlossen.',
  'audio:no-audio': 'In dieser Datei ist kein Ton.',
  'audio:drm-protected':
    'Diese Datei ist kopiergeschützt (zum Beispiel von Audible oder iTunes). Solche Dateien lassen sich nicht öffnen.',
  'audio:io': 'Die Audiodatei konnte nicht gelesen werden.',
  'audio:permission': 'Die Audiodatei darf nicht gelesen werden.',
  'http:timeout': 'Die Box antwortet nicht.',
  'http:unreachable': 'Die Box ist nicht erreichbar.',
  'http:not-allowed': 'Diese Adresse liegt nicht im Heimnetz. Nur Boxen im eigenen WLAN sind erlaubt.',
  'http:bad-response': 'Die Box hat unverständlich geantwortet.',
  'http:invalid-argument': 'Die Adresse ist ungültig.',
  'audio:no-space': 'Auf dem Computer ist nicht genug Platz frei, um die Audiodatei zu bearbeiten.',
  'audio:source-changed': 'Die Audiodatei hat sich während des Lesens verändert.',
  'audio:no-device': 'Am Computer ist gerade kein Lautsprecher und kein Kopfhörer zu finden.',
  'audio:output-failed': 'Der Ton kommt gerade nicht beim Lautsprecher an.',
  'audio:device-lost': 'Kopfhörer oder Lautsprecher ist weg, darum angehalten.',
  'save:permission': 'Hier darf die Datei nicht gespeichert werden.',
  'save:read-only': 'Dieser Ort ist schreibgeschützt.',
  'save:no-space': 'Auf dem Laufwerk ist kein Platz mehr frei.',
  'save:busy': 'Die Datei ist gerade in einem anderen Programm geöffnet.',
  'save:not-found': 'Der Ordner wurde nicht gefunden.',
  'save:invalid-name': 'Der Dateiname enthält Zeichen, die hier nicht erlaubt sind.',
  'save:not-a-file': 'Unter diesem Namen gibt es schon einen Ordner.',
  'save:io': 'Das Laufwerk antwortet nicht.',
  'app:not-allowed': 'Diese Adresse lässt sich nicht öffnen.',
  'speech:no-voice': 'Auf diesem Computer ist keine Stimme für die Sprachausgabe eingerichtet.',
  'speech:failed': 'Die Stimme des Computers hat nichts gesagt.',
  'speech:timeout': 'Die Stimme des Computers hat zu lange gebraucht.',
  'speech:invalid-argument': 'Da ist nichts zum Ansagen.',
  'print:no-printer': 'An diesem Computer ist kein Drucker eingerichtet.',
  'print:failed': 'Der Drucker hat den Auftrag nicht angenommen.',
  'print:timeout': 'Der Drucker hat zu lange nicht geantwortet.',
  'print:no-space': 'Auf dem Computer ist nicht genug Platz frei für den Druck.',
  'dialog:other': 'Das Auswahlfenster ließ sich nicht öffnen.',
  'dialog:not-allowed': 'Diese Datei darf Dudelino nicht öffnen.',
  'dialog:not-found': 'Die gewählte Datei oder der Ordner ist nicht mehr da.',
  'dialog:permission': 'Die gewählte Datei darf nicht gelesen werden.',
  'dialog:too-many-files': 'Der Ordner enthält zu viele Dateien.',
};

const GENERIC_MESSAGES: Record<string, string> = {
  cancelled: 'Abgebrochen.',
  'not-allowed': 'Das darf Dudelino nicht.',
  'not-found': 'Das wurde nicht gefunden.',
  permission: 'Dafür fehlt die Berechtigung.',
  busy: 'Das wird gerade von einem anderen Programm benutzt.',
  unsupported: 'Das geht auf diesem System leider nicht.',
  'invalid-argument': 'Interner Fehler: ungültige Angabe.',
  'no-space': 'Der Speicher ist voll.',
  'read-only': 'Dieser Ort ist schreibgeschützt.',
  io: 'Das Gerät antwortet nicht.',
  timeout: 'Es kam keine Antwort.',
  other: 'Etwas ist schiefgelaufen.',
};

const HINT_TEXTS: Record<string, string> = {
  'linux-brltty':
    'Das Programm „brltty“ (für Braillezeilen) belegt den USB-Anschluss der Box. Ohne Braillezeile abschalten mit diesem Befehl, dann Box neu einstecken:',
  'linux-serial-permission':
    'Kein Zugriff auf USB-Seriell-Geräte. Einmalig einzurichten mit „USB-Zugriff einrichten“ oder mit diesem Befehl, danach neu anmelden:',
  'linux-modemmanager':
    'Der ModemManager prüft neue USB-Geräte und blockiert die Box dabei einige Sekunden. Die einmalige USB-Einrichtung der App verhindert das.',
  'linux-install-pcscd': 'Für den NFC-Leser fehlt der Dienst „pcscd“. Installieren mit diesem Befehl:',
  'linux-blacklist-pn533':
    'Ein Linux-Treiber (pn533) belegt den ACR122U-Leser. Sperren mit diesem Befehl:',
  'linux-install-ccid': 'Für den NFC-Leser fehlt der Treiber. Installieren mit diesem Befehl:',
  'linux-start-pcscd': 'Der Dienst für NFC-Leser ist nicht gestartet. Starten mit diesem Befehl:',
  'card-ndef-formatted':
    'Eine Handy-App hat die Karte „formatiert“ und dabei ihren Schlüssel geändert. Die TonUINO-Box kann sie so nicht lesen.',
  'card-keys-changed': 'Der Schlüssel der Karte wurde geändert. Die TonUINO-Box kann sie so nicht lesen.',
};

/**
 * Terminal commands for hints that arrive with an error (the diagnose
 * commands send their own, which take precedence). Same text as the backend.
 */
const HINT_COMMANDS: Record<string, string> = {
  'linux-brltty': 'sudo apt remove brltty',
  'linux-serial-permission': 'sudo usermod -aG dialout $USER',
  'linux-install-pcscd': 'sudo apt install pcscd libacsccid1',
  'linux-blacklist-pn533':
    "printf 'blacklist pn533_usb\\nblacklist pn533\\nblacklist nfc\\n' | sudo tee /etc/modprobe.d/blacklist-acr122u.conf && sudo modprobe -r pn533_usb pn533 nfc; sudo systemctl restart pcscd",
  'linux-install-ccid': 'sudo apt install libacsccid1',
  'linux-start-pcscd': 'sudo systemctl enable --now pcscd.socket',
};

export function messageFor(code: string, area: ErrorArea): string {
  const key = `${area}:${code}`;
  return AREA_MESSAGES[key] ?? GENERIC_MESSAGES[code] ?? GENERIC_MESSAGES.other;
}

export function hintText(id: string): string {
  return HINT_TEXTS[id] ?? id;
}

export function hintInfo(raw: { id: string; detail?: string | null; command?: string | null }): HintInfo {
  const command = raw.command ?? HINT_COMMANDS[raw.id];
  return {
    id: raw.id,
    text: hintText(raw.id),
    ...(raw.detail ? { detail: raw.detail } : {}),
    ...(command ? { command } : {}),
  };
}

export function platformError(code: string, area: ErrorArea, detail?: string, hintIds: string[] = []): TauriPlatformError {
  return new TauriPlatformError(code, messageFor(code, area), detail, hintIds.map((id) => hintInfo({ id })));
}

export function abortError(): TauriPlatformError {
  return platformError('cancelled', 'app', 'aborted');
}

/** What to throw for an aborted signal: its reason, like `signal.throwIfAborted()`. */
export function abortReason(signal: AbortSignal | undefined): unknown {
  return signal?.reason ?? abortError();
}

interface BackendError {
  code: string;
  detail?: string;
  hints?: string[];
}

function isBackendError(e: unknown): e is BackendError {
  return typeof e === 'object' && e !== null && typeof (e as { code?: unknown }).code === 'string';
}

/** Turns whatever `invoke` rejected with into a TauriPlatformError. */
export function toPlatformError(e: unknown, area: ErrorArea): TauriPlatformError {
  if (e instanceof TauriPlatformError) return e;
  if (isBackendError(e)) {
    return platformError(e.code, area, e.detail, Array.isArray(e.hints) ? e.hints : []);
  }
  const detail = e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e);
  return platformError('other', area, detail);
}
