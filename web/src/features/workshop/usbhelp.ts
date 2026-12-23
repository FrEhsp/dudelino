/**
 * "Computer findet die Box nicht": the usual reasons why a computer does not see
 * a TonUINO box over USB, ordered for the system the app runs on. Plain
 * data, so the page stays thin and the choice of sections is tested.
 * A browser without USB access gets that one answer first; the fixes for the
 * system wait folded until a browser with USB access or the desktop app is
 * in use.
 */
import { CH340_DRIVER_URLS } from '../../core/firmware/variants';
import type { Platform } from '../../platform/types';
import type { RankedPort } from './ports';

export interface HelpStep {
  text: string;
  /** A command to paste into a terminal. */
  command?: string;
}

export type HelpAction = { kind: 'setup-access'; label: string } | { kind: 'link'; label: string; url: string };

export interface HelpSection {
  id: string;
  title: string;
  /** When this applies, in one or two sentences. */
  intro: string;
  steps: HelpStep[];
  action?: HelpAction;
  /** Only with commands in a terminal (Linux): the page folds it away behind the simple steps (Prüfrunde 1 B6). */
  terminal?: boolean;
}

export interface HelpContext {
  os: Platform['os'];
  kind: Platform['kind'];
  /** The browser or app can talk to USB serial devices at all. */
  serialSupported: boolean;
  /** The desktop app can set up USB access itself (Linux). */
  canSetupAccess: boolean;
  /** The browser first asks whether it may add an add-on for USB access (Firefox). */
  mayAskForAddon?: boolean;
  /** The Android app: the box hangs at the phone (USB-OTG). */
  phone?: boolean;
}

const SETUP_ACCESS: HelpAction = { kind: 'setup-access', label: 'USB-Zugriff einrichten' };

function browserSection(): HelpSection {
  return {
    id: 'browser',
    title: 'Dieser Browser kann nicht mit der Box sprechen',
    intro: 'Safari und ältere Firefox-Versionen erlauben Webseiten keinen Zugriff auf USB-Geräte. Handys und Tablets können das auch nicht.',
    steps: [
      { text: 'Dudelino am Computer in Firefox ab Version 151, Google Chrome oder Microsoft Edge öffnen.' },
      { text: 'Oder die Desktop-App für Windows und Linux.' },
    ],
  };
}

/** Firefox asks before the first USB access whether it may add an add-on of its own. */
function firefoxSection(ctx: HelpContext): HelpSection {
  const steps: HelpStep[] = [
    { text: 'Beim ersten Mal fragt Firefox nach einem Add-on. Firefox erzeugt es selbst, die Warnung kommt bei jeder Seite mit USB-Zugriff.' },
    { text: '„Installation fortsetzen“, „Hinzufügen“, „Erlauben“.' },
    {
      text: 'Nach „Nie erlauben“ kommt keine Frage mehr: Schloss links in der Adressleiste, Sperre bei den Berechtigungen entfernen, Seite neu laden.',
    },
    { text: 'Nach dem Neuladen der Seite die Box noch einmal wählen.' },
  ];
  if (ctx.os === 'linux') {
    steps.push(
      { text: 'Unter Linux zeigt Firefox nur Anschlüsse mit Zugriff. Siehe „Linux: Zugriff auf den USB-Anschluss fehlt“.' },
      { text: 'Firefox aus dem Snap-Paket (Ubuntu) sieht keine USB-Geräte, dort Chrome oder die Desktop-App nehmen.' },
    );
  }
  return {
    id: 'firefox',
    title: 'Fragt der Browser nach einem Add-on?',
    intro: 'Firefox ab Version 151 fragt einmal, ob diese Seite mit der Box sprechen darf.',
    steps,
  };
}

function linuxSections(ctx: HelpContext): HelpSection[] {
  const desktop = ctx.kind === 'desktop' && ctx.canSetupAccess;
  return [
    {
      id: 'linux-access',
      title: 'Linux: Zugriff auf den USB-Anschluss fehlt',
      intro: 'Unter Linux braucht der Zugriff auf USB-Seriell-Geräte eine einmalige Erlaubnis. Typische Meldung: „Kein Zugriff“ oder „Permission denied“.',
      steps: desktop
        ? [
            { text: '„USB-Zugriff einrichten“. Der Computer fragt nach dem Passwort.' },
            { text: 'Danach die Box neu einstecken.' },
            { text: 'Oder im Terminal, danach ab- und wieder anmelden:', command: 'sudo usermod -aG dialout $USER' },
          ]
        : [
            { text: 'Benutzerkonto im Terminal zur Gruppe „dialout“ hinzufügen:', command: 'sudo usermod -aG dialout $USER' },
            { text: 'Bei Arch Linux und Manjaro heißt die Gruppe „uucp“ statt „dialout“.' },
            { text: 'Danach ab- und wieder anmelden.' },
            // Snap confinement: Chromium has no serial-port plug (forum.snapcraft.io 31139); Firefox is covered in its own section.
            ...(ctx.kind === 'web' ? [{ text: 'Chromium aus dem Snap-Paket (Ubuntu) sieht keine USB-Geräte. Dort Google Chrome von google.com oder die Desktop-App nehmen.' }] : []),
          ],
      action: desktop ? SETUP_ACCESS : undefined,
      terminal: !desktop,
    },
    {
      id: 'linux-brltty',
      title: 'Linux: Die Box taucht auf und ist gleich wieder weg',
      intro: 'Unter Ubuntu und Linux Mint schnappt sich das Programm „brltty“ (für Braillezeilen) den USB-Chip CH340 vieler Boxen.',
      steps: [
        { text: 'Ohne Braillezeile das Programm entfernen:', command: 'sudo apt remove brltty' },
        // Pop!_OS: the desktop package depends on brltty, so apt would take the desktop along (Arduino help center).
        { text: 'Bei Pop!_OS nicht entfernen (sonst fehlt die Arbeitsoberfläche), nur abschalten:', command: BRLTTY_MASK },
        { text: 'Bei Fedora heißt der Befehl „sudo dnf remove brltty“.' },
        { text: 'Danach die Box neu einstecken.' },
      ],
      terminal: true,
    },
    {
      id: 'linux-modemmanager',
      title: 'Linux: Es klappt erst beim zweiten Versuch',
      intro: 'Der ModemManager prüft jedes neue USB-Gerät, ob es ein Modem ist, und blockiert es dabei einige Sekunden.',
      steps: desktop
        ? [{ text: 'Die einmalige USB-Einrichtung der App verhindert das.' }, { text: 'Sonst nach dem Einstecken etwa zehn Sekunden warten.' }]
        : [
            { text: 'Nach dem Einstecken etwa zehn Sekunden warten.' },
            { text: 'Ohne Mobilfunk-Modem den ModemManager abschalten:', command: 'sudo systemctl disable --now ModemManager' },
          ],
      action: desktop ? SETUP_ACCESS : undefined,
      terminal: !desktop,
    },
  ];
}

/** Keeps brltty's udev rules from running without removing the package (Pop!_OS); the same command as src-tauri/src/serial.rs. */
const BRLTTY_MASK = 'for f in /usr/lib/udev/rules.d/*brltty*.rules; do sudo ln -sf /dev/null "/etc/udev/rules.d/$(basename "$f")"; done; sudo udevadm control --reload-rules';

/** What to click on the WCH download page, which is in English. */
const WCH_PAGE = 'Auf der englischen Seite von WCH „Download“.';

function windowsSections(ctx: HelpContext): HelpSection[] {
  return [
    {
      id: 'windows-driver',
      title: 'Windows: Treiber für den USB-Chip CH340',
      intro: 'Viele Nano-Nachbauten und die AiO+ haben den USB-Chip CH340. Windows erkennt ihn oft erst mit dem Treiber des Herstellers WCH. Die AiO (Version 1) braucht keinen Treiber.',
      steps: [
        { text: `Unten „CH340-Treiber herunterladen“. ${WCH_PAGE}` },
        { text: '„CH341SER.EXE“ starten, „INSTALL“.' },
        { text: 'Danach die Box neu einstecken.' },
      ],
      action: { kind: 'link', label: 'CH340-Treiber herunterladen', url: CH340_DRIVER_URLS.windows },
    },
    {
      id: 'windows-device-manager',
      title: 'Windows: Im Geräte-Manager nachsehen',
      intro: 'Der Geräte-Manager zeigt, ob Windows die Box überhaupt sieht.',
      steps: [
        { text: 'Windows-Taste, „Geräte-Manager“ eingeben und öffnen.' },
        { text: '„Anschlüsse (COM & LPT)“ aufklappen. Beim Einstecken der Box erscheint dort etwa „USB-SERIAL CH340 (COM3)“.' },
        { text: 'Steht die Box unter „Andere Geräte“ mit gelbem Warnzeichen, fehlt der Treiber.' },
        { text: 'Erscheint gar nichts, liegt es meist am USB-Kabel.' },
      ],
    },
    {
      // The fix from the FAQ of the TonUINO forum (thread 13551): the newest CH340 driver needs SerEnum switched on.
      id: 'windows-open',
      title: 'Windows: Die Box ist da, lässt sich aber nicht öffnen',
      intro:
        'Der Geräte-Manager zeigt die Box unter „Anschlüsse (COM & LPT)“, aber Dudelino meldet, dass sich der Anschluss nicht öffnen lässt. Andere Seiten melden dann „Failed to open serial port“.',
      steps: [
        { text: 'Arduino IDE, andere Programme mit seriellem Monitor (auch Cura) und andere Browser-Tabs mit TonUINO-Seiten schließen.' },
        { text: 'Im Geräte-Manager unter „Anschlüsse (COM & LPT)“ doppelt auf „USB-SERIAL CH340“.' },
        {
          text: '„Anschlusseinstellungen“ › „Erweitert …“, Haken bei „Enabling the Serial Port Enumerator (SerEnum)“, „OK“.',
        },
        { text: 'Box ab- und wieder anstecken, noch einmal versuchen.' },
        { text: 'Fehlt der Haken: aktuellen CH340-Treiber installieren (siehe oben), Windows neu starten.' },
        ...(ctx.kind === 'web' ? [{ text: 'Sonst die Desktop-App von Dudelino nehmen.' }] : []),
      ],
    },
  ];
}

function macSections(): HelpSection[] {
  return [
    {
      id: 'macos-driver',
      title: 'Mac: Treiber auf älteren macOS-Versionen',
      intro: 'Neuere Macs erkennen den USB-Chip CH340 von selbst. Ältere macOS-Versionen brauchen einmalig den Treiber des Herstellers WCH.',
      steps: [
        { text: `Unten „CH340-Treiber für Mac herunterladen“. ${WCH_PAGE}` },
        { text: 'ZIP-Datei öffnen, Treiber installieren.' },
        { text: 'In den Systemeinstellungen erlauben, wenn macOS fragt („Datenschutz & Sicherheit“).' },
        { text: 'Mac neu starten, Box einstecken.' },
      ],
      action: { kind: 'link', label: 'CH340-Treiber für Mac herunterladen', url: CH340_DRIVER_URLS.macos },
    },
  ];
}

function commonSections(ctx: HelpContext): HelpSection[] {
  const sections: HelpSection[] = [
    {
      id: 'cable',
      title: 'Nur ein Ladekabel?',
      intro: 'Viele USB-Kabel laden nur und übertragen keine Daten. Dann passiert beim Einstecken gar nichts.',
      steps: [
        { text: 'Anderes Kabel nehmen, am besten eins, das schon Daten übertragen hat.' },
        { text: 'Kabel an beiden Enden fest einstecken.' },
      ],
    },
    {
      id: 'hub',
      title: 'USB-Hub oder Dockingstation',
      intro: 'Hubs und Dockingstationen liefern manchmal zu wenig Strom oder stören die Verbindung.',
      steps: [{ text: 'Box direkt am Computer einstecken.' }, { text: 'Anderen USB-Anschluss am Computer probieren.' }],
    },
    {
      id: 'busy',
      title: 'Ein anderes Programm benutzt die Box',
      intro: 'Die Box kann immer nur mit einem Programm sprechen.',
      steps: [
        { text: 'Arduino IDE und andere Programme mit seriellem Monitor schließen, auch Cura.' },
        { text: 'Andere Browser-Tabs und Fenster mit TonUINO-Seiten schließen.' },
      ],
    },
  ];
  if (ctx.kind === 'web' && ctx.serialSupported) {
    sections.push({
      id: 'chooser',
      title: 'Die Box fehlt im Auswahlfenster des Browsers',
      intro: 'Der Browser zeigt nur Geräte, die er gerade sieht. Manche USB-Chips vergisst er nach dem Abziehen.',
      steps: [
        { text: 'Box vor „Box verbinden …“ einstecken.' },
        { text: 'Nach neuem Einstecken die Box noch einmal wählen.' },
        { text: 'Sonst „Alle USB-Geräte zeigen“, dann Kabel und Treiber prüfen.' },
      ],
    });
  }
  return sections;
}

export interface UsbHelp {
  /** What helps here and now, most likely cause first. */
  sections: HelpSection[];
  /**
   * Fixes that matter only once the browser can talk to USB devices
   * (Chrome, Edge, Firefox from 151 or the desktop app). The page folds them away, so a
   * Firefox user does not start with Linux commands that cannot help.
   */
  later: HelpSection[];
}

/** The Android app: the box at the phone's USB socket (src/platform/tauri/androidUsb.ts). */
function phoneSections(): HelpSection[] {
  return [
    {
      id: 'otg',
      title: 'Box und Handy richtig verbinden',
      intro: 'Das Handy braucht ein Kabel oder einen Adapter, bei dem es selbst das USB-Gerät steuert (USB-OTG).',
      steps: [
        { text: 'Kabel von USB-C auf Micro-USB nehmen, oder einen Adapter von USB-C auf USB-A mit dem Kabel der Box.' },
        { text: 'Das normale Ladekabel des Handys geht meist nicht.' },
        // OxygenOS/ColorOS switch OTG off after ten idle minutes (XDA, OnePlus); Xiaomi has the switch under Weitere Einstellungen (techbone.de).
        { text: 'Manche Handys, etwa von OnePlus, Oppo, Realme und Xiaomi, brauchen dafür den Schalter „OTG“ in den Einstellungen. Bei manchen schaltet er sich nach einer Weile ohne Gerät von selbst wieder aus.' },
      ],
    },
    {
      id: 'allow',
      title: 'Das Handy fragt, ob es die Box benutzen darf',
      intro: 'Beim ersten Verbinden fragt Android, ob Dudelino auf das USB-Gerät zugreifen darf.',
      steps: [
        { text: '„Zulassen“ tippen.' },
        { text: 'Nach „Abbrechen“: Box aus- und wieder einstecken, neu verbinden.' },
      ],
    },
    {
      id: 'chip',
      title: 'Welche Boxen das Handy kennt',
      intro: 'Am Handy gehen die Chips CH340 und CH341, FTDI FT232R, CP2102 und Boxen mit eigenem USB.',
      steps: [{ text: 'Andere Chips: am Computer mit der Desktop-App oder in Chrome und Edge.' }],
    },
    {
      id: 'power',
      title: 'Zu wenig Strom',
      intro: 'Manche Handys geben über USB nur wenig Strom ab. Eine Box mit Lautsprecher und Lichtern startet dann immer wieder neu.',
      steps: [{ text: 'Box mit eigenem Akku oder Netzteil einschalten.' }],
    },
  ];
}

/** The sections for this system. */
export function usbHelp(ctx: HelpContext): UsbHelp {
  if (ctx.phone) {
    const cable = commonSections(ctx).filter((s) => s.id === 'cable');
    const all = [...phoneSections(), ...cable];
    return ctx.serialSupported ? { sections: all, later: [] } : { sections: [browserSection()], later: all };
  }
  const system: HelpSection[] = [];
  if (ctx.os === 'linux') system.push(...linuxSections(ctx));
  else if (ctx.os === 'windows') system.push(...windowsSections(ctx));
  else if (ctx.os === 'macos') system.push(...macSections());
  else system.push(...windowsSections(ctx), ...macSections());
  // The simple things first (cable, hub, another program), then the system's own; terminal commands last (Prüfrunde 1 B6).
  const all = [...(ctx.mayAskForAddon && ctx.serialSupported ? [firefoxSection(ctx)] : []), ...commonSections(ctx), ...system.filter((x) => !x.terminal), ...system.filter((x) => x.terminal)];
  return ctx.serialSupported ? { sections: all, later: [] } : { sections: [browserSection()], later: all };
}

/* ------------------------------------------------- empty port chooser */

export interface ChooserMissContext {
  os: Platform['os'];
  /** The chooser showed only devices with the USB ids of the selected board. */
  filtered: boolean;
  /** The box may have a CH340 (the selected board has one, or no board is selected). */
  ch340: boolean;
  /** Desktop app: there is no chooser, the list of ports stayed empty. */
  desktop?: boolean;
  /** The Android app: the box hangs at the phone. */
  phone?: boolean;
}

export interface ChooserMissHint {
  title: string;
  /** Short sentences, most likely cause first. */
  lines: string[];
  /** Point to „Alle USB-Geräte zeigen“: the box may have another USB chip than the board usually has. */
  showAll: boolean;
  more: { label: string; href: string };
}

/**
 * What the port picker says when the browser's chooser closed without a
 * box, or when the desktop app found no port for a while. Charge-only
 * cables are the usual cause (8107); the rest depends on the system.
 */
export function chooserMissHint(ctx: ChooserMissContext): ChooserMissHint {
  const lines = ctx.phone
    ? ['Meist liegt es am Kabel: Das Handy braucht ein OTG-Kabel oder einen OTG-Adapter, viele USB-Kabel laden nur.']
    : ['Meist liegt es am Kabel: Viele USB-Kabel laden nur.'];
  if (ctx.ch340 && ctx.os === 'windows') lines.push('Der Chip CH340 braucht unter Windows einen Treiber.');
  if (ctx.ch340 && ctx.os === 'linux') lines.push('Unter Ubuntu und Linux Mint schnappt sich manchmal das Programm „brltty“ den Chip CH340.');
  const showAll = !ctx.desktop && ctx.filtered;
  if (showAll) lines.push('Vielleicht ein anderer USB-Chip.');
  return {
    title: ctx.desktop ? 'Die Box taucht nicht auf?' : 'Keine Box im Auswahlfenster?',
    lines,
    showAll,
    more: { label: 'Mehr Hilfe', href: '#/werkstatt/usb' },
  };
}

/**
 * Ports that may be the box: USB devices and ports that fit the board. The
 * desktop app lists every port on Windows, also built-in COM ports and
 * Bluetooth links, which are never a box; counting them would hide the hint
 * on exactly the PCs where a missing CH340 driver keeps the box away.
 */
export function boxCandidates(ranked: readonly RankedPort[]): number {
  return ranked.filter((r) => r.fits || r.port.usbVendorId !== undefined).length;
}

/** How long the desktop app waits without a port that may be the box before it offers help. */
export const EMPTY_PORTS_HINT_MS = 15_000;

/** Whether the picker shows the hint, and whether the chooser it follows was filtered. */
export type ChooserMiss = { filtered: boolean } | null;

export type ChooserEvent =
  /** The browser's chooser closed; `chosen` when the user picked a port there. */
  | { kind: 'chooser-closed'; chosen: boolean; filtered: boolean }
  /** A port was chosen in the list, or the picker chose the obvious one. */
  | { kind: 'port-chosen' }
  /** Desktop app: the list has been empty this long. */
  | { kind: 'empty-for'; ms: number }
  /** The list of ports changed. */
  | { kind: 'ports'; count: number; desktop: boolean };

/** The hint comes after a chooser that closed without a box, or after a long empty list, and goes once a box is chosen or found. */
export function nextChooserMiss(state: ChooserMiss, event: ChooserEvent): ChooserMiss {
  switch (event.kind) {
    case 'chooser-closed':
      return event.chosen ? null : { filtered: event.filtered };
    case 'port-chosen':
      return null;
    case 'empty-for':
      return state ?? (event.ms >= EMPTY_PORTS_HINT_MS ? { filtered: false } : null);
    case 'ports':
      return event.desktop && event.count > 0 ? null : state;
  }
}
