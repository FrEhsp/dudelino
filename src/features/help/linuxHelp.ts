/**
 * The help as the GTK app for Linux shows it. topics.ts is written for the web app; where the Linux app is used
 * differently (other buttons, other menus, no browser), the whole section stands here and takes the place of the one
 * with the same id. Everything else comes from topics.ts.
 *
 * Functions, not constants: topics.ts and this file import each other.
 */
import { RELEASES_URL, releasesHost } from '../../app/updatecheck';
import { filterHostLines } from './netHosts';
import { forumButton, SETTINGS, BUNDLED_ONLY, CAN_REPORT, PRIVACY_LOCAL, PRIVACY_ONLINE, PRIVACY_ONLINE_BUNDLED, PRIVACY_ONLINE_LOCAL, PRIVACY_REPORT, UPDATE_CHECK, LINUX_NFC_BLACKLIST, type HelpSection, type HelpTopic } from './topics';

/** Pages that only make sense in a browser. */
const DROPPED: readonly string[] = ['paket', 'browser', 'installieren'];

/** Where links and guessed ids of the dropped pages lead instead. */
export const LINUX_ALIASES: Readonly<Record<string, string>> = {
  paket: 'album-hinzufuegen',
  browser: 'was-die-app-kann',
  installieren: 'was-die-app-kann',
};

/** The help of the Linux app. */
export function linuxTopics(topics: readonly HelpTopic[]): HelpTopic[] {
  const own = new Map(linuxSections().map((s) => [s.id, s]));
  return topics.map((t) => ({ ...t, sections: t.sections.filter((s) => !DROPPED.includes(s.id)).map((s) => own.get(s.id) ?? s) }));
}

function linuxSections(): HelpSection[] {
  return [
  {
    id: 'geschenkt',
    title: 'Box geschenkt bekommen',
    summary: 'Was in der Box steckt, findet die App meist selbst heraus.',
    keywords: ['geschenkt', 'gebraucht', 'übernommen', 'was steckt drin', 'welche firmware', 'welche platine', 'wer hat die box gebaut', 'nichts aufgeschrieben', 'bedienkarte', 'tastenzettel', 'anleitung', 'bedienungsanleitung'],
    blocks: [
      { kind: 'p', text: 'Oft hat niemand aufgeschrieben, was in einer selbst gebauten Box steckt. Das macht nichts, die App fragt die Box selbst.' },
      {
        kind: 'steps',
        items: [
          'Box mit einem USB-Kabel, das Daten überträgt, an den Computer anschließen.',
          '[Box-Logbuch](#/werkstatt/logbuch) öffnen und die Box einschalten.',
          'Der [[Steckbrief]] zeigt jetzt [[Firmware]], [[Platine]], Tasten, ob [[Kartenleser]] und [[MP3-Player]] antworten und wie die Box eingestellt ist.',
        ],
      },
      {
        kind: 'p',
        text: 'Danach kennt [Box einstellen](#/werkstatt/einstellen) die Werte der Box. Was auf der SD-Karte ist, zeigt [Meine Box](#/), sobald die Karte im Computer steckt ([so kommt sie heraus](#/hilfe/sd-karte-herausnehmen)).',
      },
      { kind: 'bild', art: 'box-innen', caption: 'Ein Blick in eine typische Box: Strom, Kartenleser, MP3-Player mit der SD-Karte, ein kleiner Rechner, Lautsprecher und Tasten.' },
      {
        kind: 'p',
        text: 'Für alle, die mit der Box spielen: Der [Tastenzettel](#/werkstatt/tastenzettel) in der Werkstatt ist zum Ausdrucken. Er zeigt, was die Tasten der Box kurz und lang machen.',
      },
      { kind: 'p', text: 'Fremde Wörter wie TNG oder AiO erklärt das [Wörterbuch](#/hilfe/woerterbuch).' },
    ],
  },
  {
    // Causes and checks from the TonUINO forum: power and power banks, a box asleep after its standby
    // timer, volume 0, headphone jack, boards without firmware, FAT32 and file names, files copied one
    // by one, missing announcements, loose cables to the MP3 player, swapped speaker wires, clicking
    // from too little power, broken boards.
    id: 'box-bleibt-stumm',
    title: 'Die Box bleibt stumm',
    summary: 'Kein Ton, keine Ansagen, auch nicht beim Auflegen einer Karte.',
    forum: 14094,
    keywords: [
      'kein ton',
      'macht keinen ton',
      'ton fehlt',
      'still',
      'nichts zu hören',
      'hört nichts',
      'keine musik',
      'ohne ton',
      'ton ist weg',
      'kein sound',
      'box spielt nicht',
      'spielt nicht',
      'spielt nichts',
      'musik spielt nicht',
      'es kommt nichts',
      'sagt nichts',
      'spricht nicht',
      'box geht nicht an',
      'box geht nicht mehr an',
      'box startet nicht',
      'lautsprecher',
      'kopfhörer',
      'powerbank',
      'netzteil',
      'akku',
    ],
    blocks: [
      {
        kind: 'checks',
        items: [
          '**Strom:** Box aus- und wieder einschalten. Akku laden oder Netzteil mit 5\u00a0V und mindestens 2\u00a0A. Mit Powerbank: [Die Powerbank schaltet ab](#/hilfe/powerbank).',
          '**Lautstärke und Kopfhörer:** Ein paar Stufen lauter stellen. Steckt ein Stecker in der Kopfhörerbuchse, ist der Lautsprecher aus.',
          '**Schläft die Box?** Nach dem [[Standby-Timer]] wacht manche Box erst auf, wenn kurz der Strom weg war: [Die Box geht aus – oder nicht aus](#/hilfe/box-geht-aus).',
          '**SD-Karte:** In den Computer stecken, dann [SD-Karte prüfen](#/werkstatt/pruefen). Was dort steht, lässt sich meist gleich reparieren.',
          '**Wackelkontakt:** Klackt die Box nur, oder geht es mal und mal nicht: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).',
          '**Die Box fragen:** Im [Box-Logbuch](#/werkstatt/logbuch) zeigt der Steckbrief, ob der MP3-Player antwortet und wie viele Dateien er findet.',
        ],
      },
      {
        kind: 'note',
        tone: 'info',
        text: 'Spielt die Box Musik, schweigt aber beim Anlernen oder im Menü? Dann fehlen nur die [[Systemansagen]]. Sie kommen in der Werkstatt unter [Systemansagen](#/werkstatt/ansagen) drauf.',
      },
      { kind: 'mehr', title: 'Die SD-Karte: was „SD-Karte prüfen“ repariert' },
      {
        kind: 'list',
        items: [
          '**Format:** Der MP3-Player liest nur [[FAT32]], am besten mit höchstens 32\u00a0GB: [Die SD-Karte wird nicht erkannt](#/hilfe/sd-karte-geht-nicht).',
          '**Einzeln nachkopiert:** Liegen Dateien in der falschen Reihenfolge auf der SD-Karte, findet der MP3-Player manchmal keine Titel. Das zeigt [SD-Karte prüfen](#/werkstatt/pruefen), mit „Ordner neu ordnen“. Versteckte Dateien entfernt „Aufräumen“.',
          '**Hilft das nicht:** [Karte neu aufbauen](#/hilfe/karte-neu-aufbauen). Alles, was die Box abspielt, wird gesichert, die Karte formatiert und alles zurückgespielt. Alle Ordner behalten ihre Nummer.',
        ],
      },
      { kind: 'mehr', title: 'Für Bastler: Platine, Lautsprecher, Kabel' },
      {
        kind: 'list',
        items: [
          '**Neue Platine:** Meldet sich die Box auch im Logbuch nicht, ist vielleicht noch keine Firmware darauf: [Firmware aufspielen](#/werkstatt/firmware).',
          '**Lautsprecher:** Ein loses Kabel macht die Box stumm. Klingt sie sehr leise, sind die beiden Kabel vielleicht vertauscht. Eine falsch angeschlossene Kopfhörerbuchse schaltet den Lautsprecher immer aus.',
          '**Klacken statt Musik:** Der MP3-Player bekommt zu wenig Strom. Anderes Netzteil probieren, Stecker und Lötstellen prüfen.',
          '**Ein Licht auf der Platine wird beim Einschalten dunkler** und die Box meldet sich nicht: Die Platine ist vielleicht kaputt.',
        ],
      },
    ],
  },
  {
    id: 'box-spielt-nicht-richtig',
    title: 'Spielt nur den ersten Titel, hängt oder springt',
    summary: 'Die Box spielt, aber nur einen Titel, bleibt hängen, springt, leiert oder startet neu.',
    forum: 13455,
    keywords: [
      'spielt nur den ersten titel',
      'erster titel',
      'ersten titel',
      'hängt',
      'hängt sich auf',
      'hängen',
      'bleibt hängen',
      'neustart',
      'startet neu',
      'leiert',
      'zu schnell',
      'überspringt',
      'springt',
      'spielt nicht richtig',
      'titel spielt nicht',
      'lied spielt nicht',
    ],
    blocks: [
      {
        kind: 'checks',
        items: [
          '**So gewollt?** Bei „Hörspiel“ und „Einzel“ spielt eine Karte nur einen Titel, ebenso mit der Spezialkarte „Pause nach jedem Titel“: [Wie eine Karte spielt](#/hilfe/wiedergabearten).',
          '**Strom:** Ein schwacher Akku löst fast jeden dieser Fehler aus. Startet die Box beim Auflegen einer Karte oder laut neu, liegt es fast immer am Strom.',
          '**SD-Karte:** [SD-Karte prüfen](#/werkstatt/pruefen) findet versteckte, falsch benannte und leere Dateien, auch exFAT und Karten über 32\u00a0GB. Dann spielt die Box oft nur den ersten Titel.',
          '**Immer am selben Titel:** Titel auf der Seite des Ordners löschen und die Originaldatei neu hinzufügen. Sie wird dabei geprüft, mehr unter [Welche Dateien gehen?](#/hilfe/dateiformate)',
          '**Früher Dateien einzeln kopiert?** Dann hilft oft, [die Karte neu aufzubauen](#/hilfe/karte-neu-aufbauen).',
          '**An immer anderen Stellen:** Die SD-Karte ist vielleicht abgenutzt. „Gründlich prüfen“ unter [SD-Karte prüfen](#/werkstatt/pruefen) liest jede MP3 einmal ganz und findet kaputte Dateien und eine Karte, die schwächelt. „SD-Karte testen“ dort zeigt, ob sie noch alles behält. Oder eine Lötstelle am Kartenhalter wackelt: [Wackelkontakt](#/hilfe/wackelkontakt).',
        ],
      },
      { kind: 'mehr', title: 'Spielt bei jedem Einschalten denselben Titel' },
      {
        kind: 'list',
        items: [
          '**Das ist so eingestellt:** Hat die Box eine Kurzwahl „Beim Einschalten“, spielt sie bei jedem Start etwas, etwa einen Startton. Das steht unter [Box einstellen](#/werkstatt/einstellen).',
          '**Das liegt an der Technik:** Spielt sie ohne Kurzwahl bei jedem Start Titel 001 aus Ordner 01, hat sie vielleicht eine selbst gebaute Firmware mit SPECIAL_START_SHORTCUT, und am Anschluss A6 liegt Spannung. Ein Widerstand mit 100\u00a0kΩ von A6 nach GND verhindert das.',
        ],
      },
      { kind: 'mehr', title: 'Für Bastler: Kabel und nachgebaute Chips' },
      {
        kind: 'list',
        items: [
          '**Überspringt Titel:** Bei Boxen mit Arduino Nano sitzt oft ein Kabel zum MP3-Player locker. Das [Box-Logbuch](#/werkstatt/logbuch) meldet dann „Titelende nicht gemeldet“.',
          '**Springt nach einer Ansage weiter, spielt nur die Ansagen oder nur die Hörspiele:** Das machen manche [[nachgebauten MP3-Player-Chips|nachbau-chip]]: [Nachgebauter MP3-Player](#/hilfe/nachbau-chip).',
        ],
      },
    ],
  },
  {
    id: 'falsche-titel',
    title: 'Falscher Titel oder falsche Reihenfolge',
    summary: 'Die Box spielt andere Titel als gedacht, rauscht statt zu spielen oder bringt die Reihenfolge durcheinander.',
    forum: 13633,
    keywords: ['falsch', 'falsche titel', 'durcheinander', 'rauschen', 'fehler 6', 'versteckte dateien', 'mac', 'reihenfolge', 'falscher ordner', 'box spielt falsche titel', 'titel aus anderem ordner', 'spielt falschen ordner'],
    blocks: [
      {
        kind: 'checks',
        items: [
          '**SD-Karte prüfen:** [SD-Karte prüfen](#/werkstatt/pruefen) findet versteckte Dateien (etwa ._001.mp3 vom Mac), Lücken, doppelte Nummern und falsche Namen. Titel löscht es dabei nicht.',
          '**Reihenfolge auf der SD-Karte:** Manche MP3-Player spielen in der Reihenfolge, in der die Dateien auf die SD-Karte kamen. Die App prüft das nach dem Übertragen und bringt es in Ordnung. Sonst hilft [Karte neu aufbauen](#/hilfe/karte-neu-aufbauen).',
          '**Schon in der App falsch sortiert:** Auf der Seite des Ordners die Titel mit „Nach oben“ und „Nach unten“ an die richtige Stelle bringen: [Reihenfolge](#/hilfe/reihenfolge).',
          '**Ein ganz anderer Ordner:** Die Karte zeigt auf eine andere Nummer, etwa weil ein neues Album die Nummer eines gelöschten bekam. Die Karte braucht neue Daten. Sagt die Box „Eins“ oder wechselt der Fehler, liegt es am [MP3-Player](#/hilfe/titel-falsch-gezaehlt).',
        ],
      },
    ],
  },
  {
    id: 'keine-ansagen',
    title: 'Die Box spricht nicht oder Falsches',
    summary: '„Oh, eine neue Karte!“ fehlt, die Zahlen im Menü sind falsch, oder die Box reagiert nach der ersten Karte nicht mehr.',
    forum: 14941,
    keywords: [
      'stumm',
      'sagt nichts',
      'sagt falsches',
      'schweigt',
      'ansage fehlt',
      'ansagen',
      'systemansagen',
      'menü',
      'box spricht nicht',
      'falsche ansage',
      'mp3 ordner',
      'advert',
      'stimme',
      'sprache',
      'oh eine neue karte',
      '0262',
      'piepton',
      'fehler 6',
      'error 6',
      'reagiert nach der ersten karte nicht',
      'leere ansage',
      'menü ist stumm', 'menü stumm', 'admin-menü stumm', 'ansagen fehlen', 'musik geht aber keine ansagen',
    ],
    blocks: [
      {
        kind: 'p',
        text: 'Die Sätze der Box liegen als [[Systemansagen]] in den Ordnern mp3 und advert auf der SD-Karte und müssen zur [[Firmware]] passen. Spielt die Box auch keine Titel: [Die Box bleibt stumm](#/hilfe/box-bleibt-stumm).',
      },
      {
        kind: 'steps',
        items: [
          'SD-Karte einstecken und [Systemansagen](#/werkstatt/ansagen) öffnen. Dort steht, ob alle Ansagen da sind.',
          '„Systemansagen aufspielen“ oder „Ansagen erneuern“, dann „Herunterladen und aufspielen“.',
          'Geladen werden die Ansagen für die [Firmware der Box](#/einstellungen): TonUINO TNG oder TonUINO 2.1. Bei einer leeren SD-Karte stehen beide gleich beim Einrichten zur Wahl.',
        ],
      },
      { kind: 'note', tone: 'warning', text: 'Die Ordner mp3 und advert werden dabei ersetzt. Eigene Ansagen darin gehen verloren.' },
      { kind: 'mehr', title: 'Reagiert nach der ersten Karte nicht mehr, Piepton, leere Ansagen' },
      {
        kind: 'p',
        text: 'Fehlt bei TonUINO TNG der Piepton beim Auflegen (mp3/0262.mp3), spielt nur die erste Karte. Danach meldet das [Box-Logbuch](#/werkstatt/logbuch) „Datei fehlt auf der SD-Karte“ (Fehler 6). Das passiert mit alten Ansagen, die bei 0255 aufhören. Stört der Piepton, die Datei nicht löschen: Unter [Systemansagen](#/werkstatt/ansagen) › „Mehr“ lässt er sich ausschalten, dann liegt dort eine stille Datei.',
      },
      {
        kind: 'p',
        text: 'Ansagen mit 0 Byte oder ohne vierstellige Nummer (0001.mp3) zeigt [SD-Karte prüfen](#/werkstatt/pruefen). Es korrigiert die Namen, neu aufspielen ersetzt leere Dateien.',
      },
      { kind: 'mehr', title: 'Eigene Ansagen, zum Beispiel mit eigener Stimme' },
      {
        kind: 'p',
        text: 'Als ZIP-Datei wählen. Jede Datei braucht ihre Nummer am Anfang, etwa 0300.mp3 oder 300_neue_karte.mp3. Die App gibt jeder die vierstellige Nummer, die die Box braucht.',
      },
    ],
  },
  {
    id: 'album-hinzufuegen',
    title: 'So kommen Titel auf die Box',
    summary: 'Titel vom Computer auf die SD-Karte der Box, Schritt für Schritt.',
    forum: 13280,
    keywords: [
      'ordner auswählen',
      'dateien auswählen',
      'ziehen',
      'drag',
      'anhängen',
      'laufwerk',
      'microsd',
      'öffnen',
      'zugriff erlauben',
      'karte einlesen',
      'einlesen',
      'hochladen',
      'neu einlesen',
      'sd-karte auswählen',
      'befüllen',
    ],
    blocks: [
      {
        kind: 'steps',
        items: [
          'SD-Karte aus der Box nehmen ([so geht es](#/hilfe/sd-karte-herausnehmen)) und in den Computer stecken.',
          'Die App findet die Karte von selbst und zeigt sie unter [Meine Box](#/). Sonst „SD-Karte öffnen …“ und das Laufwerk der Karte wählen.',
          '[Titel hinzufügen](#/hinzufuegen): Dateien oder ganze Ordner auswählen oder hineinziehen. Daraus werden Alben. Titel und Reihenfolge prüfen.',
          '„Auf die SD-Karte übertragen“.',
        ],
      },
      {
        kind: 'bild',
        art: 'weg-der-karte',
        caption: 'Die SD-Karte steckt innen am MP3-Player. Box aufschrauben und die Karte gerade herausziehen, dann kommt sie in den Computer.',
      },
      {
        kind: 'p',
        text: 'Neue Alben kommen in den ersten freien Ordner, auch in die Nummer eines gelöschten Ordners. Vorhandene Ordner behalten ihre Nummer, denn die Karten zeigen auf sie. Danach kommt die Karte: [Karte einrichten: welcher Weg?](#/hilfe/vier-wege)',
      },
      { kind: 'mehr', title: 'Titel anhängen, neu einlesen' },
      {
        kind: 'list',
        items: [
          'Nach Änderungen außerhalb der App: „Neu einlesen“.',
          'Titel für einen vorhandenen Ordner: auf seiner Seite „Titel hinzufügen“. Sie kommen hinten an.',
        ],
      },
      {
        kind: 'mehr',
        title: 'Nummer eines Ordners ändern oder zwei Ordner tauschen',
        id: 'nummer-tauschen',
        keywords: ['nummer ändern', 'andere nummer', 'umnummerieren', 'tauschen', 'vertauschen', 'ordner tauschen', 'reihenfolge der ordner', 'ordner sortieren', 'ordner verschieben', 'ordnernummer', 'nummer', 'reihenfolge'],
      },
      {
        kind: 'p',
        text: 'Auf der Seite eines Ordners im Menü „Nummer ändern oder tauschen …“. Mit einer freien Nummer zieht der Ordner dorthin um. Mit der Nummer eines anderen Ordners tauschen die beiden ihre Nummern, etwa 05 und 12. Das geht auch, wenn alle 99 Nummern belegt sind. Alle anderen Ordner behalten ihre Nummer.',
      },
      {
        kind: 'p',
        text: 'Titel, Cover, Sticker, Folgen und weitere Karten ziehen mit. Schon beschriebene Karten kennen aber noch die alte Nummer. Nach einem Tausch spielt die alte Karte von 05 also den Ordner, der jetzt 05 heißt. Die Karten beider Ordner brauchen deshalb neue Daten: [Karte einrichten](#/karten).',
      },
      {
        kind: 'p',
        text: 'Ein Ordner rückt dabei nie zwischen andere, sonst bräuchten viele Karten eine neue Nummer. Wird der Tausch unterbrochen, etwa weil die Karte herausgezogen wurde, geht nichts verloren. Die Ordner kommen gleich wieder an ihren Platz, sonst mit [SD-Karte prüfen](#/werkstatt/pruefen) und „Dateien zurücklegen“.',
      },
      // features/box/trashRun.ts, core/tonuino/trash.ts (TRASH_DAYS, TRASH_MAX_BYTES).
      { kind: 'mehr', title: 'Gelöschtes zurückholen', id: 'geloeschtes-zurueckholen', keywords: ['gelöscht', 'gelöschter ordner', 'gelöschter titel', 'aus versehen gelöscht', 'zurückholen', 'rückgängig', 'papierkorb'] },
      {
        kind: 'p',
        text: 'Nach dem Löschen steht in der Meldung „Rückgängig“, später im Menü der Box „Gelöschtes zurückholen …“. Ordner und Titel bleiben dafür 30 Tage auf dem Computer, zusammen höchstens 2\u00a0GB. Ist die Nummer des Ordners inzwischen belegt, kommt er in einen freien Ordner. Seine Karten brauchen dann neue Daten.',
      },
    ],
  },
  {
    id: 'dateiformate',
    title: 'Welche Dateien gehen?',
    summary: 'Fast alle. Die App wandelt um, nummeriert und prüft.',
    keywords: ['mp3', 'm4a', 'm4b', 'aac', 'flac', 'ogg', 'opus', 'sprachnachricht', 'whatsapp', 'wma', 'wav', 'umwandeln', 'konvertieren', 'bitrate', 'kbit', 'qualität', 'audible', 'kopierschutz', 'drm', 'beschädigt', 'kaputt', 'zusammengesetzt', 'zusammengefügt'],
    blocks: [
      {
        kind: 'p',
        text: 'MP3 bleibt, wie es ist. M4A, M4B, AAC, FLAC, OGG, WAV, Sprachnachrichten (OPUS) und andere werden zu MP3. WMA und kopiergeschützte Dateien, etwa von Audible, lassen sich nicht öffnen. Was nicht geht, steht vor dem Übertragen da.',
      },
      {
        kind: 'p',
        text: 'Beim Hinzufügen wird geprüft, ob eine MP3-Datei kaputte Stellen hat oder aus mehreren Dateien zusammengesetzt ist. Dann wird sie neu erstellt, sonst bleibt die Box dort hängen. Nicht jeder Schaden fällt so auf. Hängt die Box weiter am selben Titel: [Spielt nur den ersten Titel, hängt oder springt](#/hilfe/box-spielt-nicht-richtig).',
      },
      {
        kind: 'bild',
        art: 'sd-ordner',
        caption: 'So sieht die Karte aus: Ordner 01 bis 99 mit 001.mp3, 002.mp3 …, dazu mp3 und advert für die Ansagen. Namen wie „02 Bibi“ findet die Box nicht.',
      },
      { kind: 'p', text: 'Nummern und Ordner verwaltet die App. Auf der SD-Karte besser nichts von Hand ändern.' },
      { kind: 'mehr', title: 'Die Reihenfolge der Titel', id: 'reihenfolge', keywords: ['sortieren', 'reihenfolge', 'tracknummer', 'umsortieren', 'nummer'] },
      {
        kind: 'p',
        text: 'Die Box spielt nach Nummer. Sortiert wird nach CD, dann nach der Titelnummer in der Datei, sonst nach dem Namen, so wie Menschen zählen: „Kapitel 2“ vor „Kapitel 10“. Später lassen sich Titel auf der Seite des Ordners mit „Nach oben“ und „Nach unten“ verschieben. Spielt die Box falsche Titel: [Falscher Titel oder falsche Reihenfolge](#/hilfe/falsche-titel).',
      },
      {
        kind: 'mehr',
        title: 'Titel zuschneiden',
        id: 'anfang-abschneiden',
        keywords: ['zuschneiden', 'abschneiden', 'anfang abschneiden', 'ende abschneiden', 'kürzen', 'trimmen', 'schneiden', 'intro', 'vorspann', 'abspann', 'titelmusik', 'titellied', 'ansage', 'stück herausschneiden', 'werbung', 'wellenform'],
      },
      {
        kind: 'p',
        text: 'Im Menü eines Titels steht „Zuschneiden …“. Das Wellenbild zeigt den ganzen Titel. Die Griffe am Anfang und am Ende lassen sich ziehen, sie rasten in Pausen ein. Ein Klick ins Bild setzt die Abspielmarke, die Leertaste spielt ab. „Anfang hier“, „Ende hier“ und „Stück herausschneiden“ schneiden an der Marke. Strg und Mausrad oder die Lupen vergrößern, Strg+Z nimmt den letzten Schritt zurück. Erst „Speichern“ schneidet die Datei.',
      },
      {
        kind: 'p',
        text: '„Bei allen Titeln des Ordners gleich“ schneidet jeden Titel des Ordners um dieselben Sekunden, etwa die Titelmusik vor jeder Folge.',
      },
      {
        kind: 'p',
        text: 'Das geht bei MP3-Dateien. Sie werden ohne Umwandeln geschnitten, am Ton ändert sich nichts. Das Original bleibt 30 Tage auf dem Computer: Nach dem Schneiden steht in der Meldung „Rückgängig“, und „Zuschneiden …“ bietet „Original zurückholen“ an.',
      },
      { kind: 'mehr', title: 'Grenzen der Box', id: 'grenzen', keywords: ['99', '255', 'maximal', 'höchstens', 'zu viele', 'voll', 'unterordner', 'limit'] },
      {
        kind: 'list',
        items: [
          '**99 Ordner**, dazu die Ordner „mp3“ und „advert“ mit den Ansagen der Box. Sind alle belegt: einen Ordner löschen oder Titel an einen vorhandenen anhängen.',
          '**255 Titel pro Ordner.** Hat ein Album mehr, wird es verteilt.',
          '**Keine Unterordner.**',
          '**Ein gelöschter Ordner** behält seine Nummer frei. Kommt dort ein neues Album hinein, spielen die alten Karten das neue Album.',
          '**Mehr als 99 Hörbücher?** Ab TonUINO TNG 3.3.3 passen mehrere in einen Ordner, mit Karten „Hörbuch von-bis“. Die Box merkt sich pro Ordner aber nur eine Stelle.',
        ],
      },
      {
        kind: 'mehr',
        title: 'Dateinamen, Ordnernamen und Infos in den Dateien',
        id: 'dateinamen',
        keywords: ['001.mp3', 'nummern', 'umlaute', 'tags', 'id3', 'titel-infos', 'titelinfos', 'interpret', 'titelnummer', 'genre', 'tags bearbeiten', 'titel im namen', 'titel 1', 'titelnamen', 'automatisch erkannt', 'großschreibung', 'player-chip', 'ordnername', 'ordner heißt', 'ordner umbenennen', 'advent', 'bilder im ordner', 'andere dateien', 'fremde dateien'],
      },
      {
        kind: 'p',
        text: 'Die Box findet nur Titel mit Nummer und nur Ordner, die genau 01 bis 99 heißen, dazu die Ordner „mp3“ und „advert“ mit ihren Ansagen. Bilder und Texte gehören nicht hinein. [SD-Karte prüfen](#/werkstatt/pruefen) benennt falsche Ordner um und räumt fremde Dateien weg.',
      },
      {
        kind: 'p',
        text: `Ist unter ${SETTINGS} „Nur Nummern als Dateinamen“ aus, heißt ein Titel zum Beispiel 001_Der_Hund.mp3. Manche [[nachgebauten MP3-Player|nachbau-chip]] spielen aber nur reine Nummern. Im Forum lief eine Box erst wieder, als aus „0007_Intro.mp3“ „0007.mp3“ wurde. Darum meldet „SD-Karte prüfen“ solche Namen. „Sicher umbenennen“ behält die Reihenfolge und schreibt die Wörter aus dem alten Namen in den Titel der Datei. Große Bilder und Zusatzinfos (Tags) in MP3s können den Player stolpern lassen: „Bilder und Zusatzinfos aus MP3s entfernen“ kürzt sie beim Kopieren, am Ton ändert sich nichts.`,
      },
      {
        kind: 'p',
        text: `Steht nur „Titel 1, Titel 2 …“ da, fehlen die Namen in den Dateien. „Im Internet suchen“ unter „Titel-Infos bearbeiten …“ holt sie bei iTunes und MusicBrainz und erkennt die Titel am Klang, wenn dort kein passendes Album steht. Solche und erratene Namen stehen als „automatisch erkannt“ da, ein Klick ändert sie. Fremde Zusätze im Namen fallen von selbst weg.`,
      },
      {
        kind: 'p',
        text: 'Titel, Interpret, Album und Nummer in den MP3-Dateien ändern sich auf der Seite des Ordners mit „Titel-Infos bearbeiten“: für einen Titel oder für alle auf einmal, Seltenes wie Jahr und Genre unter „Mehr“. Vorschläge stehen als „automatisch erkannt“ da. Dateinamen und Nummern auf der Karte bleiben, wie sie sind.',
      },
      { kind: 'mehr', title: 'Qualität beim Umwandeln' },
      {
        kind: 'p',
        text: `Wie viele Daten pro Sekunde umgewandelte Dateien bekommen, steht unter ${SETTINGS}. Für Hörspiele reichen 96\u00a0kbit/s, für Lieder besser 128\u00a0kbit/s oder mehr. Eine Stunde braucht mit 128\u00a0kbit/s etwa 58\u00a0MB.`,
      },
    ],
  },
  {
    id: 'lautstaerke',
    title: 'Gleiche Lautstärke für alle Alben',
    summary: 'Damit nach einem leisen Hörspiel das nächste Lied nicht alle erschreckt.',
    keywords: ['leise', 'laut', 'normalisieren', 'mp3gain', 'pegel', 'lautheit', 'übersteuern', 'leiser geblieben', 'alles gleich laut', 'lautstärke angleichen', 'schon auf der karte', 'kleiner machen', 'platz sparen', 'mono', 'einschlafen', 'schlafmusik', 'abends', 'ordner leiser', 'ordner lauter', 'zu laut zum einschlafen', 'mehrere ordner', 'alle ordner', 'viele ordner'],
    blocks: [
      {
        kind: 'p',
        text: 'Mit „Gleiche Lautstärke“ wird beim Hinzufügen gemessen, wie laut ein Album ist, und alle Alben kommen auf einen Wert. Leise Stellen im Album bleiben leise. Liegen Lieder aus verschiedenen Alben in einem Ordner, kommt jedes für sich auf den Wert. Nichts wird so laut, dass es übersteuert.',
      },
      {
        kind: 'p',
        text: 'Titel, die schon auf der SD-Karte sind: auf der Seite des Ordners im Menü „Lautstärke anpassen …“. MP3-Dateien ändern sich dabei ohne Qualitätsverlust. Dort steht auch „Kleiner machen …“: Die Titel werden in Mono oder mit weniger Qualität neu umgewandelt, damit mehr auf die SD-Karte passt.',
      },
      {
        kind: 'p',
        text: '**Mehrere Ordner auf einmal:** in „Meine Box“ mit gedrückter Strg-Taste anklicken, dann „Lautstärke anpassen“. Das läuft im Hintergrund und lässt sich oben im Fenster anhalten.',
      },
      {
        kind: 'p',
        text: '**Ein Ordner mit Absicht leiser oder lauter,** etwa Lieder zum Einschlafen: unter „Lautstärke anpassen“ „Leiser für die Nacht“, „Etwas leiser“, „Wie die anderen“ oder „Etwas lauter“. Mit „Genauer“ geht es in kleinen Stufen. Der Ordner merkt sich das: Spätere Titel bekommen dieselbe Lautstärke, und beim nächsten Angleichen bleibt er so. Lauter geht nur so weit, dass nichts übersteuert. Ändern geht nur, wenn die SD-Karte steckt.',
      },
      { kind: 'p', text: `„Gleiche Lautstärke“ steht unter ${SETTINGS}. Wie laut die Box höchstens wird, stellt die Box selbst ein: [Box einstellen](#/hilfe/box-einstellen).` },
      { kind: 'mehr', title: 'Leise Alben mit lauten Stellen' },
      {
        kind: 'p',
        text: `Ein leises Album mit einzelnen lauten Stellen wird nur so weit angehoben, dass diese nicht übersteuern. „Leise MP3-Dateien lauter machen“ unter ${SETTINGS} hebt so ein Album trotzdem an und dämpft die lauten Stellen etwas. Das geht meist ohne Umwandeln, nur sehr leise Alben werden neu umgewandelt. Ist der Schalter aus, steht da, welches Album leiser geblieben ist.`,
      },
      { kind: 'mehr', title: 'Dateien, die schon kratzen', id: 'uebersteuert', keywords: ['schon übersteuert', 'übersteuerte datei', 'kratzt am pc', 'clipping', 'abgeschnittene spitzen'] },
      {
        kind: 'p',
        text: 'Manche Dateien wurden schon zu laut gespeichert, bevor sie hier ankamen, oft bei Downloads. Die lautesten Stellen sind dann abgeschnitten. Das kratzt auf jedem Gerät, auch am PC, und leiser machen hilft dagegen nicht. Besser wird es nur mit einer besseren Quelle, zum Beispiel der CD. Bei WAV- und FLAC-Dateien fällt das beim Hinzufügen auf und steht nach dem Übertragen da. Bei MP3 und anderen Download-Formaten ist es nicht sicher zu erkennen: Kratzt die Datei schon am PC, liegt es an ihr.',
      },
      {
        kind: 'p',
        text: 'Was die App umwandelt, übersteuert nicht: Die Spitzen bleiben so weit unter der Grenze, dass auch die Box beim Abspielen nichts abschneidet.',
      },
    ],
  },
  {
    id: 'cover',
    title: 'Cover: die Bilder zu den Titeln',
    summary: 'Woher die Bilder für Meine Box und die Sticker kommen, auch für viele Ordner auf einmal.',
    keywords: ['bild', 'bilder', 'albumcover', 'itunes', 'musicbrainz', 'suchen', 'foto', 'kassette', 'kassettencover', 'mc', 'hochformat'],
    blocks: [
      {
        kind: 'list',
        items: [
          '**Aus den Dateien:** Viele MP3s enthalten ihr Cover, auch cover.jpg im selben Ordner zählt.',
          '**Im Internet suchen:** „Cover ändern …“ auf der Seite eines Ordners sucht nach dem Namen.',
          '**Eigenes Bild:** ein Foto oder ein gemaltes Bild, am besten quadratisch.',
        ],
      },
      { kind: 'note', tone: 'neutral', text: 'Cover sind geschützt: nur für eigene Karten, nicht weitergeben.' },
      {
        kind: 'mehr',
        title: 'Cover für viele Ordner auf einmal finden',
        id: 'cover-finden',
        keywords: [
          'Cover automatisch',
          'automatisch',
          'Original-Cover',
          'Hörspiel-Cover',
          'fehlende Cover',
          'alle Cover',
          'Cover suchen',
          'Cover laden',
          'Cover herunterladen',
          'herunterladen',
          'Coverbild',
          'Titelbild',
          'Albumcover',
          'Plattencover',
          'Apple',
          'Cover Art Archive',
        ],
      },
      {
        kind: 'steps',
        items: [
          '[Fehlende Cover suchen](#/werkstatt/cover) öffnen. Die Suche startet von selbst.',
          'Gute Treffer sind schon angehakt. Bei unsicheren selbst entscheiden.',
          '„Übernehmen“. Erst dann kommen die Bilder auf die SD-Karte.',
        ],
      },
      {
        kind: 'p',
        text: 'Die Bilder kommen von iTunes (Apple), von Deezer und von MusicBrainz mit dem Cover Art Archive. Namen wie „Ordner 05“ sind zu ungenau für die Suche.',
      },
      {
        kind: 'p',
        text: 'Fehlt einem Ordner das Cover, kommt es auch von selbst, wenn die SD-Karte steckt: zuerst aus den Dateien im Ordner, dann aus dem Internet, wenn der Name ein Hörspiel genau nennt. Sichere Treffer kommen gleich auf die Karte, unsichere warten unter „Fehlende Cover suchen“. Ein vorhandenes Cover wird nie ersetzt, ein entferntes nicht wieder geholt.',
      },
      // Forum 2109, 5972 (pictoselector): ARASAAC pictograms are CC BY-NC-SA 4.0, author Sergio Palao, owner the Government of Aragón.
      { kind: 'mehr', title: 'Freie Piktogramme für Bildkarten', id: 'piktogramme', keywords: ['piktogramme', 'arasaac', 'pictoselector', 'symbole', 'wortkarten', 'bildkarten', 'kita', 'ohne cover', 'lizenz'] },
      {
        kind: 'p',
        text: 'Für Wortkarten, eigene Aufnahmen oder Karten ohne Cover passen einfache Bilder. Der Sticker-Stil „Bildkarte“ malt selbst ein Bild, das zum Namen passt: einen Mond zu „Gute Nacht“, ein Stoppschild zu „Stopptanz“, eine Torte zu „Geburtstag“. Ein Piktogramm von [ARASAAC](https://arasaac.org), einer freien Sammlung mit vielen Tausend Bildern, kommt unter [Sticker drucken](#/sticker) mit „Wort + Piktogramm …“ dazu. Gesucht wird auf Deutsch, am besten mit einem einfachen Wort wie „Katze“ oder „schlafen“. Das gewählte Bild bleibt auf diesem Gerät. Das geht auch mit einer gemerkten Box ohne SD-Karte.',
      },
      {
        kind: 'p',
        text: 'Auf die Karte kommt das Piktogramm so, wie ARASAAC es zeichnet, auf einer weißen Fläche. Darunter steht klein die Quelle: „Piktogramm: Sergio Palao, ARASAAC (arasaac.org), CC BY-NC-SA“. Mit Rückseiten steht sie dort. Auf einem anderen Computer erscheint wieder das gemalte Bild, bis das Piktogramm dort neu gewählt ist.',
      },
      {
        kind: 'note',
        tone: 'neutral',
        text: 'Die Piktogramme von ARASAAC gehören der Regierung von Aragón, gezeichnet hat sie Sergio Palao. Sie stehen unter der Lizenz CC BY-NC-SA 4.0: für eigene Karten erlaubt, Verkauf nicht, die Quelle bleibt auf der Karte stehen. Veränderte Bilder nur unter derselben Lizenz, deshalb bleiben die Farben. Bilder aus anderen Sammlungen, etwa aus dem Programm [Pictoselector](https://www.pictoselector.eu/de), kommen auf der Seite eines Ordners unter „Cover ändern …“ mit „Eigenes Bild“. Sie haben eigene Regeln.',
      },
    ],
  },
  {
    // Forum 6249: the SD Card Formatter and its "Overwrite format".
    id: 'sd-karte-geht-nicht',
    title: 'Die SD-Karte wird nicht erkannt',
    summary: 'Der Computer oder die Box findet die Karte nicht, oder eine neue Karte soll eingerichtet werden.',
    forum: 6249,
    keywords: ['raspberry', 'partition', 'fat32', 'formatieren', '32 gb', '64 gb', 'exfat', 'ntfs', 'sd card formatter', 'schreibgeschützt', 'größe'],
    blocks: [
      {
        kind: 'checks',
        items: [
          '**Am Computer:** Eine eingesteckte Karte findet die App von selbst. Von Hand das Laufwerk der Karte selbst wählen, nicht einen Ordner darauf.',
          '**Schreibgeschützt:** [Schreiben auf die SD-Karte klappt nicht](#/hilfe/sd-karte-schreibrechte).',
          '**In der Box: das Format.** Der MP3-Player liest nur [[FAT32]], sicher bis 32\u00a0GB. [SD-Karte prüfen](#/werkstatt/pruefen) meldet ein falsches Format.',
          '**Falsches Format:** [Karte neu aufbauen](#/hilfe/karte-neu-aufbauen): sichern, formatieren, zurückspielen. Alle Ordner behalten ihre Nummer.',
          '**Die Karte war vorher in einem Raspberry Pi:** Dann hat sie oft mehrere Bereiche (Partitionen), und die Box findet vielleicht keine Titel. Abhilfe: die ganze Karte mit dem „SD Card Formatter“ formatieren, nicht nur einen Bereich. Dabei wird sie leer.',
          '**Liest die Box die Karte?** Das zeigt das [Box-Logbuch](#/werkstatt/logbuch). Sonst ist vielleicht der Kartenhalter locker: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).',
        ],
      },
      {
        kind: 'note',
        tone: 'warning',
        text: 'Am besten mit dem kostenlosen „SD Card Formatter“ formatieren, bei Ärger mit „Overwrite format“. Karten über 32\u00a0GB macht er aber immer exFAT, und das liest die Box nicht. Also höchstens 32\u00a0GB, das reicht für Hunderte Stunden.',
      },
      { kind: 'mehr', title: 'Wie die Karte formatiert ist', id: 'format-nachschauen', keywords: ['dateisystem', 'format nachschauen', 'exfat', 'ntfs', 'eigenschaften'] },
      {
        kind: 'checks',
        items: [
          '**Laufwerke:** Im Programm „Laufwerke“ die Karte anklicken. Dort steht es bei „Inhalt“.',
          '**Dateimanager:** Rechtsklick auf die SD-Karte und „Eigenschaften“.',
        ],
      },
      {
        kind: 'mehr',
        title: 'SD-Karte testen: gefälscht oder kaputt?',
        id: 'sd-karte-testen',
        keywords: ['gefälscht', 'fälschung', 'fake', 'kartentest', 'kaputt', 'defekt', 'behält nichts', 'titel verschwinden', 'dateien verschwinden', 'weniger speicher', 'billige karte', 'h2testw', 'f3'],
      },
      {
        kind: 'list',
        items: [
          'Manche SD-Karten speichern weniger, als draufsteht. Andere nehmen Dateien an, und nach dem Herausziehen sind sie weg. Beides findet „SD-Karte testen“ unter [SD-Karte prüfen](#/werkstatt/pruefen).',
          '**„Schnell“** dauert ein paar Minuten und zeigt, ob die SD-Karte etwas behält. **„Ganz“** füllt den freien Platz und findet auch gefälschte SD-Karten. Das kann Stunden dauern.',
          'Die Musik auf der SD-Karte bleibt. Nur bei einer gefälschten kann „Ganz“ Titel überschreiben, also vorher die Musik sichern.',
          'Fällt sie durch: eine andere SD-Karte nehmen.',
        ],
      },
      { kind: 'mehr', title: 'Eine neue SD-Karte einrichten', id: 'neue-sd-karte', keywords: ['leere karte', 'einrichten', 'erste mal', 'name der box', 'neue sd-karte', 'welche karte'] },
      {
        kind: 'steps',
        items: [
          'Eine leere microSD-Karte einer bekannten Marke, 8 bis 32\u00a0GB. Ersetzt sie eine alte: [Auf eine neue SD-Karte umziehen](#/werkstatt/umziehen) oder [Sicherung zurückspielen](#/werkstatt/zurueckspielen).',
          'Sonst einstecken und die [[Systemansagen]] aufspielen: [Systemansagen](#/werkstatt/ansagen).',
          'Dann [Titel hinzufügen](#/hilfe/album-hinzufuegen).',
        ],
      },
      { kind: 'mehr', title: 'Eine größere Karte trotzdem probieren' },
      {
        kind: 'p',
        text: 'In „Laufwerke“ beim Formatieren den Typ „FAT“ wählen. Ob die Box sie liest, zeigt nur ein Versuch.',
      },
    ],
  },
  {
    // Forum 13633: new folders were not played until the card was set up again.
    id: 'karte-neu-aufbauen',
    title: 'Die Karte komplett neu aufbauen',
    summary: 'Findet die Box Titel nicht, obwohl alles richtig aussieht? Sichern, formatieren, zurückspielen. Das meiste macht die App.',
    forum: 13633,
    keywords: ['komplett', 'neu aufbauen', 'umziehen', 'zurückspielen', 'backup', 'sicherung', 'sichern', 'sd-karte sichern', 'wiederherstellen', 'sd-karte tauschen', 'viel gelöscht', 'in stücken', 'fragmentiert', 'defragmentieren'],
    blocks: [
      {
        kind: 'p',
        text: 'Manche MP3-Player spielen Dateien in der Reihenfolge, in der sie auf die SD-Karte kamen. Wurde früher einzeln kopiert, findet die Box dann Titel nicht oder springt. Hilfe: sichern, formatieren, in der richtigen Reihenfolge zurückspielen. Alle Ordner behalten ihre Nummer.',
      },
      // core/tonuino/pieces.ts; forum 14803, 14907: sorting the entries alone did not help.
      {
        kind: 'p',
        text: 'Auch nach viel Löschen und Hinzufügen hilft das: Die Dateien liegen dann in Stücken auf der SD-Karte, manche Boxen stocken oder überspringen Titel.',
      },
      {
        kind: 'steps',
        items: [
          '[SD-Karte neu aufbauen](#/werkstatt/neu-aufbauen) öffnen, auch zu finden unter [SD-Karte prüfen](#/werkstatt/pruefen).',
          '**Sichern:** in einen Ordner auf dem Computer. Alles, was die Box abspielt, wird kopiert und geprüft.',
          '**Formatieren:** von Hand, mit Anleitung. Am gründlichsten mit dem „SD Card Formatter“ und „Overwrite format“.',
          '**Zurückspielen:** Karte wieder einstecken. Die App prüft, ob sie leer und mit FAT32 formatiert ist, und spielt alles der Reihe nach zurück.',
        ],
      },
      {
        kind: 'note',
        tone: 'warning',
        text: 'Die Sicherung bleibt auf dem Computer, bis die Box wieder spielt. Zu früh geschlossen? Leere Karte einstecken, dann [Sicherung zurückspielen](#/werkstatt/zurueckspielen). Für eine neue Karte: [Auf eine neue SD-Karte umziehen](#/werkstatt/umziehen).',
      },
      // core/tonuino/rebuild.ts (skipUnreadable), rebuildFlow.ts (unreadList).
      { kind: 'mehr', title: 'Titel, die sich nicht lesen lassen', id: 'sicherung-nicht-lesbar', keywords: ['nicht lesbar', 'unlesbar', 'lesefehler', 'unvollständig', 'titel fehlen', 'noch einmal lesen'] },
      {
        kind: 'p',
        text: 'Das Sichern läuft weiter, auch wenn sich einzelne Dateien nicht lesen lassen. Am Ende stehen sie mit Namen da, mit „Noch einmal lesen“. Manchmal liest ein anderer Kartenleser sie noch. Was in der Sicherung fehlt, ist nach dem Formatieren weg und muss aus der Originaldatei neu dazu. Die SD-Karte geht dann vermutlich kaputt: besser [auf eine neue umziehen](#/werkstatt/umziehen).',
      },
      // Forum 5972 (#32, #33): FAT Sorter and fatsort sort the entries in place; fatsort refuses a mounted card unless forced (man page, -f).
      { kind: 'mehr', title: 'Nur die Reihenfolge ordnen', id: 'ohne-formatieren', keywords: ['fat sorter', 'fatsort', 'fat sortieren', 'drivesort', 'yafs'] },
      {
        kind: 'p',
        text: 'Es gibt Programme, die die Reihenfolge auf der SD-Karte ordnen, ohne sie zu formatieren: FAT Sorter für Windows und [fatsort](https://fatsort.sourceforge.io/) für Linux und Mac. fatsort ist ein Befehl, die Karte darf dabei nicht geöffnet sein. Sie ändern direkt das Inhaltsverzeichnis der Karte. Geht dabei etwas schief, sind Dateien weg, also vorher sichern. Der Weg oben mit Sichern und Formatieren ist sicherer.',
      },
    ],
  },
  {
    id: 'sd-karte-herausnehmen',
    title: 'An die SD-Karte kommen',
    summary: 'Die Karte steckt im MP3-Player in der Box. Über das USB-Kabel der Box kommt der Computer nicht an sie heran.',
    keywords: [
      'usb',
      'herausnehmen',
      'rausnehmen',
      'rausholen',
      'schrauben',
      'aufschrauben',
      'kartenschlitz',
      'abgebrochen',
      'box öffnen',
      'an die sd-karte kommen',
      'sd-karte wechseln',
    ],
    blocks: [
      { kind: 'bild', art: 'sd-herausnehmen', caption: 'Box aufschrauben und die Karte gerade aus dem Schlitz am MP3-Player ziehen, nicht hebeln.' },
      {
        kind: 'steps',
        items: [
          'Box anhalten, ausschalten und aufschrauben.',
          'Karte gerade herausziehen. Nicht hebeln: Der Schlitz bricht leicht ab.',
          'Fertig am Computer? Auswerfen und genauso gerade zurückstecken.',
        ],
      },
      { kind: 'p', text: 'Der USB-Anschluss der Box ist für Firmware und das [Box-Logbuch](#/werkstatt/logbuch), nicht für die Karte.' },
      {
        kind: 'bild',
        art: 'weg-der-karte',
        caption: 'Die Karte steckt innen am MP3-Player, nicht in einem Schlitz außen an der Box. Je nach Box geht der Deckel oder die Rückwand ab.',
      },
      { kind: 'mehr', title: 'Die Karte sicher herausnehmen', id: 'sicher-entfernen', keywords: ['auswerfen', 'herausziehen', 'entfernen', 'sicher entfernen', 'fseventsd', 'spotlight', 'trashes', 'mac', 'versteckte ordner'] },
      {
        kind: 'p',
        text: 'Nie herausziehen, solange geschrieben wird. Vorher in [Meine Box](#/) „Auswerfen“.',
      },
      {
        kind: 'p',
        text: 'Ein Mac legt versteckte Ordner auf die SD-Karte (.fseventsd, .Spotlight-V100, .Trashes) und neben jede kopierte Datei eine „._“-Datei. Die Box zählt die „._“-Dateien in ihren Ordnern als Titel mit. Die App räumt das alles direkt vor dem Auswerfen weg und schaut danach nach, ob es wirklich weg ist. Beim nächsten Einstecken legt der Mac die Ordner wieder an, das stört die Box nicht.',
      },
    ],
  },
  {
    // The notice and the button: src/features/box/writeAccess.ts; the remount: src-tauri/src/volumes.rs (volume_fix_access).
    id: 'sd-karte-schreibrechte',
    title: 'Schreiben auf die SD-Karte klappt nicht',
    summary: 'Die Karte ist zu sehen, aber Löschen, Hinzufügen oder ein neuer Ordner klappen nicht.',
    keywords: ['alles wie vorher', 'änderungen weg', 'adapter', 'schreiben', 'darf nicht schreiben', 'Rechte', 'Berechtigung', 'Schreibschutz', 'Ordner anlegen', 'Schreibrechte', 'nur lesen', 'löschen geht nicht', 'root', 'Linux'],
    blocks: [
      {
        kind: 'checks',
        items: [
          '**Schreibschutz-Schalter:** Steht der kleine Schalter an der Seite der Karte oder des Adapters unten: nach oben schieben.',
          '**Neu einstecken:** Karte auswerfen, herausziehen, wieder einstecken.',
          '**Nach dem Einstecken ist alles wie vorher:** Dann nimmt der Adapter oder die Karte still nichts mehr an. Erst einen anderen Adapter oder Kartenleser probieren, dann eine andere Karte. So eine Karte ist am Ende: [Auf eine neue SD-Karte umziehen](#/werkstatt/umziehen).',
          '**Fremdes Konto:** Gehört die Karte einem anderen Konto, oft „root“, hilft der Knopf **Schreibrechte holen** in [Meine Box](#/). Der Computer fragt vielleicht nach dem Passwort.',
        ],
      },
      { kind: 'bild', art: 'schreibschutz', caption: 'Der kleine Schalter an der Seite: oben frei, unten geschützt.' },
      { kind: 'mehr', title: 'Unter Linux kommt es immer wieder' },
      {
        kind: 'p',
        text: 'Dann hat die Karte einen festen Eintrag im System. Abhilfe: in „Laufwerke“ bei der Karte „Einhängeoptionen bearbeiten“, „Vorgaben der Benutzersitzung“ wieder einschalten.',
      },
    ],
  },
  {
    id: 'vier-wege',
    title: 'Karte einrichten: welcher Weg?',
    summary: 'Drei Wege zur fertigen Karte: NFC-Leser, QR-Code fürs Handy oder WLAN.',
    keywords: ['wege', 'methode', 'womit', 'aufgedruckte nummer', 'karte beschreiben', 'vier wege'],
    blocks: [
      {
        kind: 'p',
        text: 'Eine Karte sagt der Box, welchen Ordner sie spielt und wie. In [Karte einrichten](#/karten) erst die Karte wählen, dann unter „Womit“ den Weg:',
      },
      {
        kind: 'list',
        items: [
          '**Mit dem NFC-Leser:** ein NFC-Leser am USB, z. B. der ACR122U. Am schnellsten, auch für [viele Karten auf einmal](#/werkstatt/viele).',
          '**QR-Code fürs Handy:** Ein Android-Handy mit NFC und der App „TonUINO NFC Tools“ liest den Code und schreibt die Karten.',
          '**WLAN an die Box:** für Boxen mit ESP32 und TNG. Die Box schreibt die Karte selbst.',
        ],
      },
      {
        kind: 'p',
        text: 'Die Karte merkt sich die Nummer des Ordners, nicht die Titel: Neue Titel spielt sie mit. Eine aufgedruckte Nummer spielt keine Rolle.',
      },
      { kind: 'bild', art: 'karte-ordner', caption: 'Auf der Karte stehen nur die Nummer des Ordners und wie sie spielt. Kommt ein Titel in den Ordner dazu, spielt die Karte ihn mit.' },
      { kind: 'mehr', title: 'QR-Code fürs Handy', id: 'handy', keywords: ['qr', 'qr-code', 'nfc tools', 'handy-app', 'f-droid'] },
      {
        kind: 'steps',
        items: [
          '„TonUINO NFC Tools“ auf einem Android-Handy mit NFC installieren. Die neueste Version gibt es bei F-Droid, bei Google Play nur eine ältere. iPhones können es nicht.',
          'Unter „Womit“ „QR-Code fürs Handy“ wählen. In der Handy-App „Liste eingeben“ und „QRCode einlesen“, dann den Code scannen.',
          '„Abarbeiten starten“ und die Karten nacheinander ans Handy halten.',
        ],
      },
      {
        kind: 'bild',
        art: 'handy-karte',
        caption: 'Die Karte flach an die Rückseite des Handys halten. Die beste Stelle ist bei jedem Handy anders. Während des Schreibens nicht bewegen.',
      },
      {
        kind: 'list',
        items: [
          'Erst mit einer einzigen Karte probieren. Mit manchen Handys, etwa dem Xiaomi Mi 6, waren Karten nach dem Schreiben unbrauchbar.',
          'Manche Karten kann die Handy-App schreiben, aber nicht auslesen, etwa „Hörbuch von-bis“ oder die Admin-Karte. Liest sie so eine, stürzt sie ab. Diese Karten stehen über den Codes.',
          'Spezialkarten zeigt die Handy-App unter anderen Namen, „Feuer, Wasser, Luft“ etwa beim Bearbeiten als „Sperre“.',
          'Meldet sie „Die App kann auf diese Art NFC Tag nicht schreiben“ mit „SAK: 08“, kann das Handy keine MIFARE-Classic-Karten. Dann gehen nur NTAG-Karten oder ein NFC-Leser.',
        ],
      },
      {
        kind: 'links',
        links: [
          { label: 'TonUINO NFC Tools bei F-Droid (neueste Version)', href: 'https://f-droid.org/packages/de.mw136.tonuino/' },
          { label: 'TonUINO NFC Tools bei Google Play', href: 'https://play.google.com/store/apps/details?id=de.mw136.tonuino' },
        ],
      },
      { kind: 'mehr', title: 'Mit dem NFC-Leser (z. B. ACR122U)', id: 'kartenleser', keywords: ['acr122u', 'leser', 'nfc-leser', 'kartenleser', 'usb', 'pcscd', 'viele karten', 'überschreiben', 'klack', 'auslesen', 'karte löschen', 'löschen', 'nachmachen', 'karte ändern'] },
      {
        kind: 'p',
        text: 'Leser einstecken, unter „Womit“ „Mit dem NFC-Leser“ wählen, dann „Karte einrichten“. Eine Karte nach der anderen auflegen. Ist eine fertig, macht es leise „Klack“, und sie wird zur Kontrolle wieder ausgelesen.',
      },
      {
        kind: 'list',
        items: [
          '**Schon beschrieben:** Steht auf einer Karte schon etwas, kommt vor dem Überschreiben eine Frage mit dem, was darauf steht.',
          '**Karte auf dem Leser:** Dort steht, was auf der aufgelegten Karte ist, dazu „Nachmachen“, „Ändern …“ und „Karte löschen …“. Eine gelöschte Karte ist leer, und die Box sagt wieder „Oh, eine neue Karte!“.',
          '**Viele Karten:** [Viele Karten auf einmal](#/werkstatt/viele) schreibt eine Liste nacheinander, eine Karte nach der anderen auflegen.',
        ],
      },
      { kind: 'p', text: 'Unter Linux braucht der Leser etwas Einrichtung. Wie das geht, steht gleich darunter.' },
      {
        kind: 'mehr',
        title: 'NFC-Leser unter Linux einrichten',
        id: 'nfc-linux',
        keywords: ['linux', 'ubuntu', 'debian', 'mint', 'pcscd', 'pcsc_scan', 'pcsc-tools', 'pn533', 'blacklist', 'sperren', 'treiber', 'libacsccid1', 'acr122u linux'],
      },
      {
        kind: 'p',
        text: 'Klappt es nicht, helfen diese Schritte. So lief es im Forum unter Ubuntu 24.04 und Debian.',
      },
      { kind: 'command', text: '1. Dienst für NFC-Leser, Treiber und Prüfwerkzeug installieren:', command: 'sudo apt install pcscd pcsc-tools libacsccid1' },
      { kind: 'command', text: '2. Den Linux-Treiber „pn533“ sperren. Er belegt sonst den Leser, und die App kommt nicht dran:', command: LINUX_NFC_BLACKLIST },
      { kind: 'command', text: '3. Computer neu starten. Dann prüfen: Der Leser muss erscheinen, und eine aufgelegte Karte auch. Beenden mit Strg+C.', command: 'pcsc_scan' },
      {
        kind: 'p',
        text: 'Fehlt „libacsccid1“ oder erscheint der Leser nicht: Linux-Treiber von der Seite des Herstellers ACS (acs.com.hk, Suchwort „ACR122U“), das Paket zur Ubuntu-Version, installieren und neu starten.',
      },
      { kind: 'command', text: 'Für andere NFC-Geräte am Computer die Sperre so zurücknehmen, danach neu starten:', command: 'sudo rm /etc/modprobe.d/blacklist-acr122u.conf' },
      {
        kind: 'mehr',
        title: 'Freie Ordnernummer, Zahlen und Bytes, TonUINO 2.0',
        id: 'mehr-karten',
        keywords: ['freie ordnernummer', 'ordnernummer', 'andere box', 'zahlen und bytes', 'bytes', 'hex', 'tonuino 2.0', '2.0', 'altes format', 'kartenformat'],
      },
      { kind: 'p', text: 'Das steht in [Viele Karten auf einmal](#/werkstatt/viele) unter „Mehr Karten“, dem Plus oben:' },
      {
        kind: 'list',
        items: [
          '**Karte mit freier Ordnernummer:** für einen Ordner von 1 bis 99, auch wenn er nicht auf dieser SD-Karte ist, etwa für eine zweite Box.',
          '**Zahlen und Bytes:** für Bastler. Jeder Wert, den die Karte speichert, ist zu sehen und zu ändern. Falsche Werte versteht die Box nicht.',
          '**Kartenformat für TonUINO 2.0:** nur für Boxen, die noch TonUINO 2.0 haben. Dann bekommen alle Karten das alte Format, und es gehen nur Karten für Ordner.',
        ],
      },
      { kind: 'mehr', title: 'Boxen mit WLAN (ESP32)', id: 'wlan', keywords: ['esp32', 'wifi', 'wlan', 'webseite der box', 'ip-adresse', 'adresse', '192.168.4.1', 'router'] },
      {
        kind: 'p',
        text: `Box und Computer müssen im selben WLAN sein. Bei „WLAN an die Box“ die Adresse der Box eingeben (im Router meist „tonuino“, im eigenen Netz der Box 192.168.4.1), „An die Box senden“ und die Karte auflegen. Die Adresse steht später unter ${SETTINGS}.`,
      },
    ],
  },
  {
    // Forum: families with a box at the grandparents' and siblings with a box each.
    id: 'mehrere-boxen',
    title: 'Mehrere Boxen',
    summary: 'Eine Box bei Oma, eine fürs Geschwisterkind: welche Karten wo spielen und wie Ordner kopiert werden.',
    keywords: ['großeltern', 'oma', 'opa', 'geschwister', 'andere sd-karte', 'zweite sd-karte', 'kopieren', 'mehrere boxen', 'gleiche karten'],
    blocks: [
      {
        kind: 'p',
        text: 'Karten laufen auf jeder Box, deren SD-Karte den Ordner mit derselben Nummer hat. Wo ein Hörbuch steht, merkt sich jede Box selbst.',
      },
      {
        kind: 'steps',
        items: [
          '[Auf eine andere SD-Karte kopieren](#/werkstatt/kopieren) öffnen.',
          'Ordner und Karte der anderen Box wählen. Jeder Ordner behält seine Nummer.',
          'Nur ein SD-Kartenleser: „Ordner auf dem Computer“. Danach den Inhalt dieses Ordners, nicht den Ordner selbst, auf die leere FAT32-Karte kopieren: zuerst die Ordner mp3 und advert, dann 01, 02 und so weiter.',
        ],
      },
      {
        kind: 'note',
        tone: 'warning',
        text: 'Die Ansagen kommen nur mit, wenn die andere Box dieselbe Firmware hat. Sonst dort unter [Systemansagen](#/werkstatt/ansagen) aufspielen.',
      },
      { kind: 'p', text: '**Großeltern ohne Computer:** Die SD-Karte hier fertig machen und hinschicken. Handy oder iPad reichen dafür nicht.' },
    ],
  },
  {
    id: 'sticker',
    title: 'Sticker drucken',
    summary: 'Sticker gestalten, das passende Papier wählen und genau drucken.',
    keywords: ['etiketten', 'aufkleber', 'drucken', 'bilder', 'pdf', 'stil', 'bildkarte', 'schrift', 'logo', 'titel', 'ordnernummer', 'hochformat', 'querformat', 'sticker gestalten', 'verschieben', 'tauschen', 'reihenfolge', 'drag and drop'],
    blocks: [
      {
        kind: 'steps',
        items: [
          '[Sticker drucken](#/sticker) öffnen und die Karten wählen. Ohne SD-Karte Bilder hineinziehen.',
          'Stil wählen und was draufsteht. Für Karten ohne Cover passt „Bildkarte“: ein gemaltes Bild und ein Wort. Papier, Schrift und Logo stehen darunter. „Sticker anpassen“ im Menü eines Ordners ändert seinen Sticker einzeln. Fehlt ein Bild: [Cover](#/hilfe/cover).',
          'Einen Sticker auf ein anderes Etikett ziehen: Auf ein freies wandert er, auf einen anderen Sticker tauschen die beiden. Druck, PDF und Rückseiten richten sich danach; „Reihenfolge zurücksetzen“ ordnet sie wieder der Reihe nach.',
          '„Drucken“, im Druckdialog „Tatsächliche Größe“ oder 100\u00a0%. Bei Etikettenbögen zuerst einmal auf Normalpapier drucken und das Blatt gegen den Bogen halten. „Als PDF speichern“ gibt es auch, etwa für einen anderen Computer.',
        ],
      },
      { kind: 'mehr', title: 'Welches Papier?', id: 'papier', keywords: ['herma', '5028', 'labelident', 'selphy', 'fotoabzug', 'folie', 'rund', 'etikettenbogen', 'vorlage', 'etiketten'] },
      { kind: 'papers' },
      {
        kind: 'p',
        text: 'Der Klassiker ist HERMA 5028 mit 10 Stickern pro Bogen. Fehlende Etiketten auf dem Blatt antippen; die Sticker lassen sie frei, auch beim Verschieben. Für einen Fotoabzug: 13\u00a0×\u00a018\u00a0cm ohne Rand.',
      },
      { kind: 'bild', art: 'stickerbogen', caption: 'Ein Bogen HERMA 5028: zwei Reihen mit je fünf Stickern. Ein Sticker ist etwas kleiner als die Karte, rundherum bleibt ein schmaler Rand frei.' },
      {
        kind: 'mehr',
        title: 'Genau drucken',
        id: 'drucken',
        keywords: ['pdf', 'tatsächliche größe', '100\u00a0%', 'versatz', 'kalibrieren', 'drucker ausrichten', 'testseite', 'daneben', 'größe'],
      },
      {
        kind: 'p',
        text: 'Im Druckdialog zählen vier Dinge: Papierformat A4, Größe 100\u00a0% oder „Tatsächliche Größe“, Papierart „Etiketten“ oder „dickes Papier“ und kein randloser Druck. Den Bogen einzeln einlegen und die Papierführung anschieben.',
      },
      {
        kind: 'p',
        text: 'Druckt der Drucker ein, zwei Millimeter daneben? „Drucker einrichten …“ unter „Papier“ druckt eine Testseite. Die 10-cm-Linie nachmessen und zwei Zahlen ablesen, dann wird es ausgeglichen.',
      },
      // margin.ts and PaperMore in StickerPage.tsx: "Weißer Rand", 0 to 3 mm by paper, 1 mm from the start on sheets without a gap.
      {
        kind: 'mehr',
        title: 'Sticker liegen daneben',
        id: 'verrutscht',
        keywords: ['verrutscht', 'daneben', 'rand', 'weißer rand', 'abstand', 'nachbar', 'überlappen', 'ungleichmäßig', 'papiereinzug', 'schief', 'zu klein', 'skalierung', 'an seite anpassen', 'probedruck', 'normalpapier'],
      },
      {
        kind: 'p',
        text: 'Erst auf normales Papier drucken. Das Blatt auf einen Etikettenbogen legen und gegen ein Fenster halten. Welche Sticker daneben liegen, zeigt die Ursache.',
      },
      { kind: 'bild', art: 'daneben', caption: 'Links liegen alle Sticker gleich verschoben. In der Mitte passt die Mitte, nach außen liegen sie immer weiter daneben. Rechts werden sie nach unten immer schiefer.' },
      {
        kind: 'list',
        items: [
          '**Alle gleich verschoben:** Der Drucker setzt den ganzen Bogen ein Stück daneben. Ausgleich unter „Papier“ mit „Drucker einrichten …“.',
          '**Mitte gut, außen daneben:** Die Größe stimmt nicht. Fast immer verkleinert der Druckdialog die Seite, mit „An Seite anpassen“, dem Papierformat Letter oder randlosem Druck. Richtig ist 100\u00a0% und A4. Die 10-cm-Linie auf der Testseite zeigt, ob es stimmt.',
          '**Nach unten immer schiefer:** Der Drucker zieht das Papier ungleichmäßig ein, das gleicht Ausrichten nicht aus. Hilft: Papierart „Etiketten“ oder „dickes Papier“, Bogen einzeln einlegen, Führung anschieben. Dazu hilft der weiße Rand.',
        ],
      },
      {
        kind: 'p',
        text: 'Der **weiße Rand** steht unter „Papier“, 1 bis 3\u00a0mm. Jedes Bild wird rundherum so viel kleiner gedruckt, und das Etikett bleibt dort weiß. Verrutscht ein Sticker um bis zu diese Breite, landet trotzdem nichts auf dem Nachbarn. Bei Bögen ohne Lücke zwischen den Etiketten, etwa HERMA 5028, ist 1\u00a0mm schon eingestellt. Der Rand gilt für jedes Papier einzeln.',
      },
      // Forum 13564: laser print on plain paper, packing tape on the printed side, soak, rub off, tape side down onto the card.
      // Not mirrored: you look at the toner through the tape from the side it was taped on, before and after.
      {
        kind: 'mehr',
        title: 'Karten direkt bedrucken, ohne Sticker',
        id: 'karten-bedrucken',
        keywords: ['tonertransfer', 'transfer', 'paketband', 'klebeband', 'direkt bedrucken', 'ohne sticker', 'laserdrucker', 'gespiegelt', 'spiegeln', 'spiegelverkehrt'],
      },
      {
        kind: 'steps',
        items: [
          'Unter „Papier“ das Papier „Ganze Karten zum Ausschneiden (A4)“ wählen und auf normales Papier drucken, mit einem **Laserdrucker**. Mit Tinte geht es nicht.',
          'Karten grob ausschneiden. Durchsichtiges Paketband ohne Blasen auf die bedruckte Seite kleben und mit einer Karte feststreichen.',
          'Ein paar Minuten in Wasser legen und das nasse Papier abrubbeln. Die Farbe bleibt am Kleber. Klebeseite kurz abspülen.',
          'Das Band nass mit der Klebeseite auf die Karte legen und das Wasser von der Mitte nach außen herausdrücken. Rand an der Kartenkante abschneiden.',
        ],
      },
      {
        kind: 'p',
        text: '**Nicht gespiegelt drucken:** Am Ende geht der Blick durch das Band auf die Farbe, genau wie beim Aufkleben auf das Papier. Die Schrift steht also richtig herum. Für eine ganze Karte muss das Band breiter sein als 54\u00a0mm, normales Paketband ist meist 48 oder 50\u00a0mm breit.',
      },
      { kind: 'links', links: [forumButton(13564, 'Anleitung im Forum')] },
      { kind: 'mehr', title: 'Sticker für die Tasten', id: 'tasten-sticker', keywords: ['tasten', 'knöpfe', 'arcade', 'symbole', 'tastensymbole', 'play', 'pause', 'lauter', 'leiser', 'tasten-sticker'] },
      {
        kind: 'p',
        text: 'Runde Sticker mit Zeichen für die Tasten der Box, also Play/Pause, vor, zurück, lauter und leiser, gibt es in der Werkstatt unter [Tasten-Sticker](#/werkstatt/tastensticker). Für 3 oder 5 Tasten, auf runden Stickern mit 25 oder 30\u00a0mm.',
      },
    ],
  },
  {
    // Forum 14745: getting the firmware onto the box again after years; "Com to DFPlayer broken" was a soldering fault.
    id: 'firmware',
    title: 'Firmware aufspielen',
    summary: 'Ein neues Programm auf die Box spielen: was es braucht, welche fertige Firmware passt und was Fehlermeldungen heißen.',
    forum: 14745,
    keywords: [
      'update',
      'updates',
      'aktualisieren',
      'aktualisierung',
      'flashen',
      'hex',
      'nano',
      'aio',
      'aio+',
      'every',
      'esp32',
      'platine',
      'tasten',
      'stk500_getsync',
      'not in sync',
      'resp=0x0a',
      '3020',
      'receivedata timeout',
      'ser_open',
      'zugriff verweigert',
      'programmer is not responding',
      'verification error',
      'avrdude',
      // How the box switches off decides whether the ready-made build fits.
      'ausschalten',
      'abschalten',
      'abschaltung',
      'geht aus',
      'geht sofort wieder aus',
      'geht gleich wieder aus',
      'schaltet sich aus',
      'schaltet sich nicht aus',
      'pololu',
      'trägerplatine',
      'cubiekid',
      'andere firmware', 'fremde firmware', 'eigene firmware', 'fork',
    ],
    blocks: [
      {
        kind: 'p',
        text: 'Die [[Firmware]] ist das Programm auf der Box. Läuft sie gut, ist nichts zu tun. Ein Update bringt neue Wiedergabearten und behebt Fehler. Karten für Ordner spielen danach weiter.',
      },
      {
        kind: 'steps',
        items: [
          'Ein USB-Kabel, das Daten überträgt.',
          '[Firmware aufspielen](#/werkstatt/firmware) öffnen, [[Platine]] und Tasten wählen, etwa 3, 5 oder das 3×3-Tastenfeld.',
          'Box verbinden und starten. Bei AiO und AiO+ dabei Play/Pause gedrückt halten, bis „Fertig“ erscheint.',
        ],
      },
      {
        kind: 'p',
        text: 'Meist bleiben die Einstellungen der Box. Nach dem Aufspielen liest die App ihren Start und zeigt, ob sie noch stimmen. Hat die Box wieder die Werte ab Werk, kommen die Grenzen unter [Box einstellen](#/werkstatt/einstellen) neu. Oft braucht sie danach neue [Systemansagen](#/werkstatt/ansagen).',
      },
      {
        kind: 'note',
        tone: 'warning',
        text: 'Hat jemand die Firmware der Box selbst angepasst, ist das danach weg. Karten von einer veränderten Firmware spielen dann vielleicht anders. „Alte Firmware vorher sichern“ lässt den Weg zurück offen.',
      },
      { kind: 'mehr', title: 'Wie die Box ausgeht: die Abschalt-Platine' },
      {
        kind: 'p',
        text: 'Beim Classic und beim ESP32 kommt die Frage, wie die Box ausgeht. Mit Schalter, Powerbank, AiO oder AiO+ passt die fertige Firmware immer.',
      },
      {
        kind: 'list',
        items: [
          '**TonUINO Classic (Arduino Nano):** Mit Pololu-Schalter passt sie. Für die CubieKid- oder Trägerplatine gibt es eine eigene Fassung, bei der die Abschaltung andersherum arbeitet. Sie ist in der App dabei.',
          '**ESP32 Nano:** Mit Pololu-Schalter passt sie. Mit CubieKid- oder Trägerplatine passt sie nicht.',
          '**ESP32 WROOM:** Mit CubieKid- oder Trägerplatine passt sie. Mit Pololu-Schalter passt sie nicht.',
        ],
      },
      {
        kind: 'p',
        text: 'Passt sie nicht, geht die Box gleich nach dem Einschalten wieder aus. Die passende Datei hat, wer die Box gebaut hat, beim ESP32 kommt sie über seine Webseite drauf. Andere Gründe: [Die Box geht aus – oder nicht aus](#/hilfe/box-geht-aus).',
      },
      {
        kind: 'mehr',
        title: 'Extras: Drehregler, Leuchtring und mehr',
        id: 'firmware-extras',
        keywords: [
          'extras',
          'drehregler',
          'drehgeber',
          'poti',
          'leuchtring',
          'led-ring',
          'neopixel',
          'ws2812',
          'leuchtende tasten',
          'kopfhörer-erkennung',
          'baukasten',
          'lautsprecher stumm',
          'knacken',
          'spkonoff',
          'wecker',
          'wecker-start',
          'special_start_shortcut',
          'mp3-chip',
          'mp3-player-chip',
          'mh2024k',
          'gd3200b',
          'lisp3',
        ],
      },
      {
        kind: 'p',
        text: 'Hat die Classic- oder AiO-Box einen Drehregler, ein Poti, einen Leuchtring, leuchtende Tasten oder eine Kopfhörerbuchse mit Schaltkontakt? Im Schritt **Extras** stehen sie in Listen: Knopf, Licht und Zusatzteile. Die Firmware hat dann genau das eingeschaltet, ohne Internet. Was gerade nicht zusammen geht, ist blass, mit dem Grund daneben. Danach fragt der Schritt **Verhalten** in Sätzen, wie sich die Box verhalten soll, und sagt bei jedem Satz, ob er in die Firmware kommt oder an der Box eingestellt wird. Wohin die Teile kommen, zeigt der [Lötplan](#/werkstatt/loetplan).',
      },
      {
        kind: 'p',
        text: 'Der Drehregler ändert beim Spielen die Lautstärke, in der Pause die Helligkeit des Leuchtrings. Der Leuchtring braucht beim Nano das neue Startprogramm (Bootloader). Mit dem alten kommt vorher ein Hinweis.',
      },
      {
        kind: 'p',
        text: '**Lautsprecher stumm beim Ein- und Ausschalten** (SPKONOFF) schaltet den Verstärker über D6 erst nach dem Start an: Das Knacken beim Ein- und Ausschalten ist weg. Dafür braucht die Box eine Schaltung an D6, darum geht es nicht zusammen mit leuchtenden Tasten.',
      },
      {
        kind: 'p',
        text: 'Unter „Mehr“ stehen zwei seltene Extras. **Anderer MP3-Player-Chip:** Reagieren die Tasten nach manchen Titeln nicht mehr, findet die Box in jedem Ordner so viele Titel wie in Ordner 01 oder überspringt sie nach einer Ansage einen Titel, hilft der Chip, der auf dem MP3-Player steht (MH2024K-24SS, GD3200B oder GD3200D, LISP3). **Wecker-Start** (nur Classic): Schaltet ein Wecker die Box ein und liegt dabei an A6 Spannung an, spielt sie gleich Titel 1 aus Ordner 01. Beide gibt es nur ohne Licht, „Lautsprecher stumm“ und Kopfhörer-Erkennung, und nicht miteinander.',
      },
      {
        kind: 'p',
        text: 'Bei einem Update mit „Alte Firmware vorher sichern“ wird die alte Firmware gelesen. Fehlen der neuen Extras der Box, etwa der Drehregler, kommt vor dem Aufspielen ein Hinweis.',
      },
      { kind: 'mehr', title: 'Fehlermeldungen aus anderen Programmen' },
      {
        kind: 'list',
        items: [
          '**stk500_getsync oder „not in sync“:** Die Box antwortet nicht. Falsche Platine gewählt, Play/Pause bei der AiO nicht gedrückt, oder das Kabel lädt nur.',
          '**ser_open oder „Zugriff verweigert“:** Ein anderes Programm wie die Arduino IDE belegt den Anschluss: [Die Box wird per USB nicht gefunden](#/hilfe/box-nicht-gefunden).',
          '**„verification error“ mittendrin:** Die Verbindung ist abgerissen, meist liegt es am Kabel.',
          '**„no matching function“ mit Mp3Notify oder OnPlayFinished** beim Kompilieren: eine alte Anleitung für TonUINO 2.x. Die fertige TNG-Firmware hier ist einfacher.',
          '**Nano Every** geht hier nicht, **ESP32** bekommt Updates über seine Webseite.',
        ],
      },
    ],
  },
  {
    // Forum 8112: the lowest volume too loud; the limits of the admin menu.
    id: 'box-einstellen',
    title: 'Box einstellen: Lautstärke, Standby-Timer, Sperre',
    summary: 'Wie laut die Box wird, wann sie ausgeht und wer das Admin-Menü öffnen darf. Mit jedem Tastendruck.',
    forum: 8112,
    keywords: [
      'lautstärke begrenzen',
      'maximale lautstärke',
      'kindersicherung',
      'sperren',
      'pin',
      'ausschalt-timer',
      'ausschalttimer',
      'standby-timer',
      'standby',
      'karte weg',
      'kurzwahl',
      'shortcut',
      'startton',
      'admin-menü',
      'einstellungen',
      'einstellungen ändern',
      'tastenbelegung',
      'startlautstärke',
      'einschaltlautstärke',
      'equalizer',
      'eq',
      'schlaftimer',
      'eeprom',
      'eeprom löschen',
      'werkseinstellungen',
      'geht nicht lauter', 'wird nicht lauter', 'lauter geht nicht', 'nur noch leiser', 'box zu leise', 'immer zu leise', 'höchste lautstärke',
    ],
    blocks: [
      {
        kind: 'p',
        text: 'Das geht im [[Admin-Menü]] der Box, mit ihren Tasten. [Box einstellen](#/werkstatt/einstellen) zeigt die Schritte. Ist die Box vorher im [Box-Logbuch](#/werkstatt/logbuch) ausgelesen, sind ihre Werte bekannt.',
      },
      { kind: 'bild', art: 'admin-tasten', caption: 'Ins Admin-Menü mit Zurück, Play/Pause und Vor auf einmal: drücken und halten, bis die Box spricht. Bei TNG mit 5 Tasten gehen auch Play/Pause, Lauter und Leiser. Mit PIN danach die PIN, bei 2.1 mit Rechenaufgabe die Lösung. Mit Admin-Karte geschützt öffnen nur die Admin-Karte es.' },
      {
        kind: 'list',
        items: [
          '**Lautstärke:** höchstens, mindestens und beim Start. Fürs Kinderzimmer etwa 20, 1 und 8. Ab Werk sind es 25, 5 und 15. Klingt sie oben kratzig: [Laut klingt es kratzig](#/hilfe/kratzig).',
          // Forum 2074: a child lowered the maximum below the start volume.
          '**Geht nur noch leiser, nicht lauter?** Dann ist „höchstens“ kleiner als die Lautstärke beim Start. „Höchstens“ höher stellen.',
          '**Standby-Timer:** aus nach 5 bis 60\u00a0Minuten ohne Musik. Ab Werk ist er aus. Mehr: [Die Box geht aus – oder nicht aus](#/hilfe/box-geht-aus).',
          '**Admin-Menü schützen:** mit Admin-Karte, PIN aus vier Tastendrücken oder bei 2.1 mit einer Rechenaufgabe.',
          '**Karte wegnehmen** (nur TNG): Die Box hält an, wenn die Karte weg ist.',
        ],
      },
      {
        kind: 'note',
        tone: 'warning',
        text: 'Vor dem Sperren eine [Admin-Karte](#/hilfe/spezialkarten) schreiben. Ohne sie hilft bei vergessener PIN nur, [alles zurückzusetzen](#/hilfe/anlernen-klappt-nicht).',
      },
      { kind: 'mehr', title: 'Tasten, Kurzwahl, Kopfhörer und Zurücksetzen' },
      {
        kind: 'list',
        items: [
          '**Kurzwahl:** Ein langer Tastendruck startet einen Ordner, wenn nichts läuft. Bei TonUINO TNG sind das Vor, Zurück oder beide zusammen, denn Play/Pause lang schaltet dort aus. Bei TonUINO 2.1 sind es Play/Pause, Vor und Zurück. Eine weitere Kurzwahl spielt beim Einschalten.',
          '**Lautstärke für Kopfhörer** (TNG mit Kopfhörer-Erkennung): eigene Grenzen, die nur gelten, solange ein Kopfhörer steckt. Ab Werk höchstens 25 und beim Einschalten 15: [Kopfhörer zu laut oder zu leise](#/hilfe/kopfhoerer).',
          '**Tastenzettel:** Was die Tasten der Box tun, gibt es in der Werkstatt als [Tastenzettel](#/werkstatt/tastenzettel) zum Drucken.',
          '**Alles zurücksetzen:** Werte ab Werk. Sperre, Kurzwahl und Hörbuch-Stellen sind weg.',
          '**Klang:** Normal, Pop, Rock, Jazz, Klassik oder Bass.',
        ],
      },
      { kind: 'mehr', title: 'TNG ausführlich im Forum', id: 'tng-nachlesen', keywords: ['admin-menü', 'funktionen', 'konfiguration', 'constants.hpp', 'tng anleitung', 'alle einstellungen'] },
      {
        kind: 'p',
        text: 'Jeden Punkt des Admin-Menüs von TonUINO TNG und alle Schalter der Firmware erklären zwei Beiträge im TonUINO-Forum ausführlich.',
      },
      { kind: 'links', links: [forumButton(13923, 'TNG: Admin-Menü und Funktionen'), forumButton(13947, 'TNG: Einstellungen der Firmware')] },
    ],
  },
  {
    id: 'loetplan',
    title: 'Lötplan: welches Kabel wohin',
    summary: 'Für den Selbstbau: ein großes Bild, welches Kabel wohin gehört.',
    keywords: ['lötplan', 'löten', 'verkabeln', 'kabel', 'schaltplan', 'anschließen', 'verdrahten', 'selbst bauen', 'zusammenbauen', 'spannungsteiler', 'akku-anzeige', 'akku-messung', 'akkuspannung', 'lautsprecher anschließen', 'lautsprecher an gnd', 'spk1', 'spk2', 'kartenleser falsch herum', 'kartenleser verdreht', 'rfid stecker', 'stecker verdreht'],
    blocks: [
      {
        kind: 'p',
        text: 'Im [Lötplan](#/werkstatt/loetplan) Platine und 3 oder 5 Tasten wählen. Nach dem Aufdruck auf den Teilen verbinden. Danach [Box testen](#/werkstatt/testen).',
      },
      { kind: 'plan', file: 'loetplan/TonUINO-Classic-Platine-3Tasten-Lautsprecher.png', caption: 'Classic-Platine mit 3 Tasten und Lautsprecher. Die anderen Platinen und Tasten stehen im Lötplan.' },
      {
        kind: 'p',
        text: 'Die ganze Bauanleitung mit Teileliste, Gehäuse und Fragen steht auf der Seite von Thorsten Voß, der TonUINO ins Leben gerufen hat.',
      },
      { kind: 'links', links: [{ label: 'Bauanleitung auf voss.earth', href: 'https://www.voss.earth/tonuino/' }] },
      { kind: 'bild', art: 'box-innen', caption: 'Was in einer Box steckt: Strom, Kartenleser, MP3-Player mit der SD-Karte, ein kleiner Rechner, Lautsprecher und Tasten.' },
      { kind: 'p', text: 'Wie eine gute Lötstelle aussieht: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).' },
      { kind: 'mehr', title: 'Extras und der Kartenleser' },
      { kind: 'plan', file: 'loetplan/TonUINO-Classic-5Tasten-Lautsprecher-Nano.png', caption: 'Selbst verkabelt mit Arduino Nano, 5 Tasten und Lautsprecher: Kartenleser, MP3-Player und Tasten einzeln angeschlossen.' },
      {
        kind: 'list',
        items: [
          '**Extras** wie Drehregler, Leuchtring oder ein Dauerlicht für die Powerbank stehen unter dem Plan. Die passende Firmware für Drehregler, Poti, Leuchtring, leuchtende Tasten und Kopfhörer-Erkennung steht unter [Firmware aufspielen](#/werkstatt/firmware) bei den Extras. Für Nano Every und AiO+ gibt es sie dort nicht.',
          '**SO und SI vor dem Löten nachsehen:** Mit dem Durchgangsprüfer muss SO zum Beinchen D12 des Nano piepen und SI zu D11. Vertauscht, findet die Box den Kartenleser nicht.',
          // Forum 1058, 1181, 1233, 14679: the reader plugged in the wrong way round.
          '**Kartenleser richtig herum:** Der Aufdruck am Leser (SDA, SCK, … 3.3V) muss zum Aufdruck auf der Platine passen. Verdreht findet die Box ihn nicht.',
          '**Lautsprecher nur an SPK1 und SPK2:** Kein Kabel vom Lautsprecher an GND, sonst kann der MP3-Player kaputtgehen.',
        ],
      },
    ],
  },
  {
    id: 'logbuch',
    title: 'Box-Logbuch und Box testen',
    summary: 'Was die Box per USB meldet: Firmware, Fehler, jede Taste und jede Karte.',
    keywords: ['log', 'konsole', 'serieller monitor', 'fehlermeldung', 'debug', 'forum', 'startet nicht', 'dfplayer', 'steckbrief', 'box testen', 'tr in folder', '0 tr in folder', 'missing onplayfinished', 'akku abgleichen', 'abgleichen', 'messgerät', 'korrekturwert', 'akkuspannung'],
    blocks: [
      {
        kind: 'p',
        text: 'Box per USB verbinden, [Box-Logbuch](#/werkstatt/logbuch) öffnen und die Box einschalten. Sie schreibt auf, welche Firmware läuft, ob Kartenleser und MP3-Player antworten und wie viele Dateien sie findet. Jede wichtige Zeile ist erklärt. Fürs Forum lässt sich das Logbuch kopieren.',
      },
      { kind: 'mehr', title: 'Box testen: Schritt für Schritt', id: 'tasten-testen', keywords: ['gelötet', 'taste testen', 'tastentest', 'teile testen', 'tasten und teile', 'box testen'] },
      {
        kind: 'p',
        text: '[Box testen](#/werkstatt/testen) geht Schritt für Schritt durch die Box: Verbinden, Tasten, Kartenleser, Ton, Kopfhörer, Extras wie LED-Ring, Lautstärke-Knopf oder Akku, und zum Schluss der Wackeltest. Eine Liste zeigt jedes Teil grün, wenn es geht, und rot bei einem Problem.',
      },
      {
        kind: 'list',
        items: [
          'Tut eine Taste nichts: „Passiert nichts“. Sie wird rot, und es geht weiter.',
          'Ob Ton kommt und ob der LED-Ring leuchtet, meldet die Box nicht, das kommt als Frage. Die AiO meldet auch keine Tastendrücke, dort kommt die Frage für jede Taste.',
          'Im Ergebnis steht bei jedem Problem die Lötstelle. Bei der Classic-Platine v1.7 ist sie im Lötplan rot umkreist. Nachlöten: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).',
          'Ist alles angekommen, klopft es zweimal leise.',
          'Nur die Tasten: [Tasten und Teile testen](#/werkstatt/tasten). Nur den Kartenleser: [Kartenleser testen](#/werkstatt/kartenleser).',
        ],
      },
      {
        kind: 'mehr',
        title: 'Was die Meldungen der Box heißen',
        id: 'fehlernummern',
        keywords: ['fehlernummer', 'com error', 'dfpl err', ...[1, 2, 3, 4, 5, 6, 7, 129, 130, 131, 132, 255].flatMap((n) => [`fehler ${n}`, `error ${n}`, `com error ${n}`, `dfpl err ${n}`])],
      },
      {
        kind: 'list',
        items: [
          '**„Com to DFPlayer broken“:** Der MP3-Player antwortet nicht. Zu prüfen: D2 und D3 am Nano, RX und TX am MP3-Player, steckt er richtig herum?',
          '**„DfPl Err“ oder „Com Error“ mit einer Nummer:** Der MP3-Player meldet einen Fehler. **1:** beschäftigt, oft findet er die SD-Karte nicht. **2:** Er schläft. **3, 4, 130, 131, 132:** Etwas kam gestört an: Kabel und Strom. **5, 6:** Den Titel gibt es auf der SD-Karte nicht. **7:** Eine Ansage kam, als nichts lief. **129:** keine Antwort.',
          '**„Com Error 255“:** So meldet alte Firmware, dass der MP3-Player nicht oder zu spät antwortet. Bei sehr vielen Titeln hilft die aktuelle Firmware, sonst SD-Karte, RX und TX prüfen.',
          '**„com to mfrc broken“:** Der Kartenleser antwortet nicht. Zu prüfen: 3V3 und GND, dann SDA, SCK, SI, SO und RST.',
          '**„hpJackDetect: 1“ ohne Kopfhörer:** An D8 ist nichts angeschlossen, die Box schaltet den Lautsprecher stumm.',
        ],
      },
      {
        kind: 'bild',
        art: 'nano-pins',
        caption: 'Wo die Anschlüsse sitzen, die Box testen nennt: am Nano D9 bis D13 für den Kartenleser, A0 bis A2 für die Tasten, D2 und D3 für den MP3-Player. D2 geht an TX, D3 über den Widerstand mit 1\u00a0kΩ an RX.',
      },
    ],
  },
  {
    id: 'was-die-app-kann',
    title: 'Was Dudelino kann',
    summary: 'Ein Überblick: Meine Box, Titel hinzufügen, Sticker, Karten und Werkstatt.',
    keywords: ['überblick', 'funktionen', 'erste schritte', 'start', 'einstieg'],
    blocks: [
      {
        kind: 'list',
        items: [
          '**Meine Box** zeigt die SD-Karte mit Namen und Bildern und repariert Fehler.',
          '**Titel hinzufügen** bringt Titel auf die SD-Karte, nummeriert, wandelt um und teilt lange Dateien.',
          ...(__SOURCES_ENABLED__
            ? ['**Entdecken** zeigt freie Hörspiele und Lieder: [Freie Inhalte entdecken](#/hilfe/entdecken).']
            : []),
          '**Sticker drucken** passt zu vielen Etikettenbögen.',
          '**Karte einrichten** mit dem NFC-Leser, per QR-Code fürs Handy oder über WLAN.',
          '**Werkstatt**: Firmware, Box einstellen, Tests, Ansagen, Lötplan und der Tastenzettel zum Ausdrucken.',
        ],
      },
      {
        kind: 'p',
        text: 'Dudelino ist ein unabhängiges Projekt und nicht das offizielle TonUINO-Projekt: [Über Dudelino](#/hilfe/ueber).',
      },
      // The texts of the settings page itself (src/features/settings/options.ts) are not searched.
      {
        kind: 'mehr',
        title: 'Die App einstellen',
        id: 'app-einstellen',
        keywords: ['dunkel', 'dunkelmodus', 'dark mode', 'nachtmodus', 'hell', 'darstellung', 'farben', 'pling', 'töne', 'ton', 'klack', 'klopfen', 'geräusch', 'qualität', 'kbit'],
      },
      {
        kind: 'p',
        text: 'Unter [Einstellungen](#/einstellungen): Hell, Dunkel oder Automatisch, wie Titel auf die SD-Karte kommen und unter „Werkstatt“ die Qualität beim Umwandeln.',
      },
    ],
  },
  {
    // The extras of the settings page (SETTINGS_SECTIONS "zusatzfunktionen"); each part is a place of its own in the search.
    id: 'zusatzfunktionen',
    title: 'Zusatzfunktionen',
    summary: 'Seltene Werkzeuge anderer TonUINO-Programme: Titel zusammenfügen, Hörspiele in Mono, mehr als 99 Alben, Sticker-Rückseiten, Titelansagen, selbst aufnehmen.',
    keywords: ['extras', 'zusatz', 'werkzeuge', 'toolbox', 'einschalten', 'freischalten', 'experte'],
    blocks: [
      {
        kind: 'p',
        text: `Unter ${SETTINGS} ganz unten bei „Zusatzfunktionen“.`,
      },
      { kind: 'mehr', title: 'Titel zusammenfügen', id: 'titel-zusammenfuegen', keywords: ['zusammenfügen', 'verbinden', 'mergen', 'kapitel', 'folge', 'eine karte pro folge', '99 ordner', 'aneinanderhängen', 'join'] },
      {
        kind: 'p',
        text: 'Auf der Seite eines Ordners im Menü „Titel zusammenfügen …“, Titel wählen, bestätigen. Der neue Titel steht an der Stelle des ersten, die Titel danach rücken nach vorn. So wird aus vielen Kapiteln eine Folge, und eine Karte „Einzel“ spielt genau diese Folge.',
      },
      {
        kind: 'p',
        text: 'MP3-Dateien im gleichen Format kommen ohne Umwandeln aneinander, ohne hörbare Naht. Sonst werden sie zusammen neu umgewandelt. Die alten Titel verschwinden erst, wenn der neue fertig auf der SD-Karte ist.',
      },
      { kind: 'mehr', title: 'Hörspiele in Mono speichern', id: 'mono-speichern', keywords: ['mono', 'stereo', 'platz sparen', 'kleiner', 'halb so groß', 'speicherplatz', 'dateigröße'] },
      {
        kind: 'p',
        text: 'Hörspiele und Hörbücher, die beim Hinzufügen umgewandelt werden, kommen dann in Mono mit halb so vielen Daten. Bei Sprache ist an der Box kein Unterschied zu hören. MP3-Dateien werden kopiert wie bisher, Lieder bleiben in Stereo.',
      },
      {
        kind: 'mehr',
        title: 'Mehr als 99 Alben',
        id: 'mehr-als-99',
        keywords: ['mehr als 99', '99 hörspiele', 'ordner voll', 'alle ordner belegt', 'folgen in einem ordner', 'mehrere hörspiele in einem ordner', 'von bis', 'von-bis', 'teil eines ordners', 'sammlung', 'anhängen', '255 titel'],
      },
      {
        kind: 'p',
        text: 'Die Box spielt nur 99 Ordner. Für mehr Alben kommen mehrere Folgen hintereinander in einen Ordner, und jede Folge bekommt eine Karte „von Titel … bis …“. Beim Hinzufügen kommen sie hinten an einen vorhandenen Ordner. Die Titel, die schon drin sind, behalten ihre Nummern, fertige Karten bleiben also richtig.',
      },
      {
        kind: 'p',
        text: 'Auf der Seite des Ordners steht, von welchem bis zu welchem Titel jede Folge geht. Das ergibt sich aus den Alben, aus denen die Titel kamen. Jede Folge bekommt eine eigene Karte und einen eigenen Sticker.',
      },
      {
        kind: 'p',
        text: 'Ein Ordner fasst höchstens 255 Titel. Mehr spielt die Box nicht ab, und auf einer Karte ist keine höhere Nummer möglich. Ab weniger als 25 freien Plätzen kommt eine Warnung. Viele kurze Kapitel lassen sich vorher mit „Titel zusammenfügen“ zusammenfügen.',
      },
      { kind: 'mehr', title: 'Sticker mit Rückseite', id: 'sticker-rueckseite', keywords: ['rückseite', 'beidseitig', 'duplex', 'titelliste', 'tracklist', 'inhalt', 'qr-code', 'rückseite drucken', 'zweiseitig'] },
      {
        kind: 'p',
        text: 'Unter „Sticker drucken“ bei „Papier“ steht die Rückseite: die Titelliste mit Nummern und Namen oder einen QR-Code, der die Liste auf dem Handy zeigt. Zu lange Namen werden gekürzt, bei sehr vielen Titeln stehen die ersten da und wie viele noch folgen.',
      },
      {
        kind: 'p',
        text: 'Im PDF folgt auf jeden Bogen der Bogen mit den Rückseiten, spiegelverkehrt angeordnet. Im Druckdialog „Beidseitig“ mit Wenden an der langen Kante (oft „Lange Kante“ oder „Bindung lange Seite“). Ohne Beidseitig-Druck: erst die ungeraden Seiten, Papier gewendet einlegen, dann die geraden. Erst mit einem Bogen Normalpapier gegen das Licht probieren.',
      },
      {
        kind: 'mehr',
        // Not "Titelansagen" as the title: a search for "Ansagen" means the box's own sentences first.
        title: 'Ansage vor jedem Titel',
        id: 'titelansagen',
        keywords: ['titelansagen', 'ansage vor jedem titel', 'vorlesen lassen', 'sprachausgabe', 'text to speech', 'tts', 'stimme', 'kann nicht lesen', 'espeak', 'sapi', 'ansage-skript'],
      },
      {
        kind: 'p',
        text: 'Vor jedem Titel sagt eine Stimme seinen Namen, so finden Kinder, die noch nicht lesen können, ihr Lied oder Kapitel. Auf der Seite eines Ordners im Menü „Titelansagen hinzufügen …“, mit einer Ansage zur Probe. Beim Hinzufügen lassen sich die Titel eines Albums gleich ansagen.',
      },
      {
        kind: 'p',
        text: 'Die Ansage steckt am Anfang jeder MP3-Datei. Die Box hat dafür keine eigene Funktion: Sie sagt nur Nummern an. So geht es mit jeder Box und ohne andere Firmware, und Karten wie „Einzel“ spielen weiter den richtigen Titel. Die Titel selbst werden dabei nicht umgewandelt.',
      },
      {
        kind: 'p',
        text: 'Es spricht die Stimme des Computers, ohne Internet und ohne Anmeldung: espeak-ng, espeak oder pico2wave. Fehlt sie: zum Beispiel das Paket „espeak-ng“ installieren.',
      },
      {
        kind: 'p',
        text: '„Titelansagen entfernen …“ im selben Menü schneidet die Ansagen wieder ab, genau dort, wo der Titel anfängt. Ein danach gekürzter oder zusammengefügter Titel bleibt, wie er ist.',
      },
      {
        kind: 'mehr',
        title: 'Selbst aufnehmen',
        id: 'selbst-aufnehmen',
        keywords: ['aufnehmen', 'aufnahme', 'mikrofon', 'vorlesen', 'oma liest vor', 'eigene stimme', 'eigene ansagen', 'sprachnachricht', 'record'],
      },
      {
        kind: 'p',
        text: 'Auf der Seite eines Ordners im Menü „Aufnehmen …“. Der Schalter dafür steht in den Einstellungen unter „Zusatzfunktionen“. Danach: anhören, bei Bedarf neu aufnehmen, Namen geben.',
      },
      {
        kind: 'p',
        text: 'Die Aufnahme kommt wie eine Datei auf die SD-Karte, als MP3 mit angeglichener Lautstärke. Aufnehmen braucht ein Mikrofon am Computer.',
      },
    ],
  },
  {
    // Every network use of the app, checked against the code: cover search (src/core/stickers/coversearch.ts),
    // ready-made firmware (src/core/firmware/flash.ts), sounds (src/core/tonuino/soundsinstall.ts), "Entdecken"
    // (src/core/sources/load.ts, download.ts), boxes over Wi-Fi (src-tauri/src/http.rs, home network only) and the
    // licence texts (src/features/help/licensefile.ts). A new one needs a line here.
    id: 'datenschutz',
    title: 'Datenschutz: Was bleibt auf dem Computer?',
    summary: 'Kein Konto, keine Anmeldung: was auf dem Computer bleibt und wann die App ins Internet geht.',
    keywords: ['daten', 'privatsphäre', 'internet', 'online', 'offline', 'tracking', 'cookies', 'speichern', 'ip-adresse', 'verbindung', 'hochladen', 'senden'],
    blocks: [
      {
        kind: 'p',
        text: 'Dudelino arbeitet auf dem Computer. Es gibt kein Konto und keine Anmeldung. Hörspiele, Bilder und Karten lädt die App nirgendwo hoch.',
      },
      { kind: 'h3', text: 'Was auf dem Computer bleibt' },
      {
        kind: 'list',
        items: [
          'die Einstellungen, wie die Sticker aussehen sollen, ein eigenes Sticker-Logo und die Korrektur für den Drucker,',
          ...(__SOURCES_ENABLED__ ? [PRIVACY_LOCAL] : []),
          // A list of half sentences: the last one ends it.
          'eine Kopie der Namen und Titel jeder SD-Karte. Damit stellt die App sie wieder her, falls die Datei auf der SD-Karte verloren geht.',
        ],
      },
      { kind: 'p', text: 'Beim Einlesen und Übertragen bleibt alles auf dem Computer.' },
      { kind: 'h3', text: 'Wann die App ins Internet geht' },
      { kind: 'p', text: 'Nur in diesen Fällen, und bis auf fehlende Cover immer erst, wenn selbst etwas geöffnet oder gestartet wird:' },
      {
        kind: 'list',
        items: [
          '**Cover-Suche:** Beim Öffnen von „Cover ändern …“ sucht die App gleich bei iTunes (Apple), Deezer und MusicBrainz, mit dem Namen des Hörspiels und, wenn bekannt, dem Interpreten. Die Bilder kommen von dort und vom Cover Art Archive. Diese Dienste sehen dabei den Suchbegriff und die IP-Adresse. Die App nennt ihnen ihren Namen und ihre Versionsnummer, wie MusicBrainz es verlangt.' +
            (__DESKTOP_BUILD__ ? ' Findet sie dort wenig, sucht sie auch bei YouTube nach Vorschaubildern. YouTube sieht dabei den Suchbegriff und die IP-Adresse.' : ''),
          '**Titelnamen:** Erst mit „Im Internet suchen“ bei „Titel-Infos bearbeiten …“ schickt die App den Namen des Ordners und, wenn bekannt, den Interpreten an iTunes (Apple) und MusicBrainz und lädt von dort die Titelliste des Albums. Diese Dienste sehen dabei den Namen und die IP-Adresse.',
          '**Titel am Klang erkennen:** Steht dort kein passendes Album oder ist „Am Klang erkennen“ gewählt, vergleicht die App den Klang auf diesem Gerät mit der Klangliste von Dudelino. Eine Anmeldung braucht das nicht. Der Titel und sein Fingerabdruck bleiben hier. Geladen werden nur kleine Stücke der Liste von GitHub (frehsp.github.io). GitHub sieht dabei die IP-Adresse und welche Stücke es sind. Kennt die Liste nur das Album, fragt die App damit bei iTunes (Apple) und MusicBrainz nach den Titeln. Die Liste beruht auf den Daten von [AcoustID](https://acoustid.org), Lizenz [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/deed.de), und steht unter derselben Lizenz. Titelnamen kommen zum Teil von MusicBrainz (CC0).',
          `**Fehlende Cover:** Fehlt einem Ordner das Cover, schaut die App zuerst in seine Dateien. Steckt dort kein Bild und nennt sein Name ein Hörspiel oder Album genau, sucht sie nach dem Einlesen und nach dem Hinzufügen von selbst danach, bei iTunes (Apple) und Deezer, wenn nötig auch bei MusicBrainz. Das Bild lädt sie von dort oder vom Cover Art Archive. Ist sie sich sicher, legt sie es gleich auf die SD-Karte. Diese Dienste sehen dabei den Namen und die IP-Adresse. Ganz aus geht das unter ${SETTINGS} mit „Fehlende Cover selbst suchen“.`,
          '**Cover für viele Ordner:** Erst mit „Fehlende Cover suchen“ schickt die App die Namen der Ordner in der Liste an iTunes (Apple) und Deezer, wenn nötig auch an MusicBrainz, mehrere zugleich. Die Vorschaubilder und die gewählten Bilder lädt sie von dort und vom Cover Art Archive. Diese Dienste sehen dabei die Namen und die IP-Adresse.',
          '**Piktogramme:** Erst mit „Suchen“ unter „Wort + Piktogramm …“ schickt die App das Suchwort an ARASAAC (api.arasaac.org, Regierung von Aragón, Spanien) und zeigt die Vorschaubilder von dort. Ein gewähltes Bild lädt sie einmal und behält es auf diesem Gerät; zum Drucken geht sie nicht wieder ins Internet. ARASAAC sieht dabei das Suchwort und die IP-Adresse.',
          '**Firmware:** Für Classic und AiO ist die fertige Firmware in der App, dafür geht sie nicht ins Internet. Nur für die AiO+ lädt die App sie von der Seite des Projekts TonUINO TNG (tonuino.github.io). Die Seite liegt bei GitHub, das dabei die IP-Adresse sieht.',
          ...(__DESKTOP_BUILD__
            ? [
                `**Von einer CD:** Liegt dort eine CD im Laufwerk, fragt die App MusicBrainz, welche es ist, und lädt das Cover vom Cover Art Archive. Dafür schickt sie nur, wo auf der CD die Titel beginnen. Diese Dienste sehen dabei auch die IP-Adresse. Ohne „Fehlende Cover selbst suchen“ unter ${SETTINGS} fragt sie erst bei „Titel bei MusicBrainz suchen“.`,
              ]
            : []),
          '**Systemansagen:** Auch die Ansagen kommen von tonuino.github.io.',
          ...(__SOURCES_ENABLED__ ? [(__DESKTOP_BUILD__ && __LOCAL_SOURCES__ ? PRIVACY_ONLINE_LOCAL : BUNDLED_ONLY ? PRIVACY_ONLINE_BUNDLED : PRIVACY_ONLINE) + (CAN_REPORT ? PRIVACY_REPORT : '')] : []),
          ...(UPDATE_CHECK
            ? [
                `**Neue Versionen:** Ist „Nach neuen Versionen suchen“ unter ${SETTINGS} an, fragt die App beim Start und danach einmal am Tag bei ${releasesHost(RELEASES_URL)} nach, ob es eine neue Version gibt. Die neue Version lädt sie von selbst von GitHub (github.com) und installiert sie beim Schließen. Ohne „Neue Versionen automatisch installieren“ tut sie das erst bei „Jetzt aktualisieren“. GitHub sieht dabei die IP-Adresse.`,
              ]
            : []),
          '**Links** zum Forum, zu Apps oder zu Lizenzen öffnen sich im Browser.',
        ],
      },
      {
        kind: 'p',
        text: 'Schriften und Symbole sind in der App enthalten, dafür lädt sie nichts nach. Mit Boxen über WLAN spricht die App nur im Heimnetz.',
      },
      { kind: 'h3', text: 'Was die App nicht verschickt' },
      {
        kind: 'p',
        text: 'Was auf der SD-Karte ist, schickt die App nirgendwohin: keine Hörspiele, keine Lieder, keine Liste der Ordner und Titel, keine Cover, Fotos oder Sticker und nichts über die Karten. Nur bei der Suche nach Covern, Titelnamen und Piktogrammen geht ein Suchbegriff hinaus, meist der Name des Hörspiels oder ein Wort.',
      },
      {
        kind: 'p',
        text: `Sonst schickt die App nichts ins Internet. Es gibt keine Werbung und keine Statistik. Die App sucht ${UPDATE_CHECK ? 'nur dann nach neuen Versionen, wenn es eingeschaltet ist' : 'auch nicht von selbst nach neuen Versionen'}.`,
      },
      {
        kind: 'p',
        text: `**Gemerkte Boxen:** Mit „Boxen auf diesem Gerät merken“ unter ${SETTINGS} behält die App von jeder geöffneten Box Ordnernummern, Namen, Titel, wie die Karten spielen, und kleine Cover. So zeigt „Meine Box“ sie auch ohne SD-Karte. Das bleibt auf diesem Gerät, Hörspiele und Lieder nicht. „Gemerkte Box vergessen“ löscht es wieder.`,
      },
      // The addresses come from the code that asks them (netHosts.ts).
      {
        kind: 'mehr',
        title: 'Internetfilter und Firewall: was die App erreichen muss',
        id: 'internetfilter',
        keywords: ['firewall', 'webfilter', 'internetfilter', 'filter', 'jugendschutz', 'pi-hole', 'opensnitch', 'proxy', 'freigeben', 'blockiert', 'adressen', 'whitelist', 'allowlist', 'webkitnetworkprocess'],
      },
      {
        kind: 'p',
        text: 'Bei einem Filter, zum Beispiel einem Jugendschutzfilter, einem Pi-hole oder der Firewall in Schule oder Büro, müssen diese Adressen frei sein. Sonst findet die App keine Cover und keine Piktogramme. Alles andere geht auch ohne Internet.',
      },
      { kind: 'list', items: filterHostLines({ sources: __SOURCES_ENABLED__, updates: UPDATE_CHECK ? releasesHost(RELEASES_URL) : undefined }) },
      ...(__SOURCES_ENABLED__ ? [{ kind: 'p' as const, text: 'Bei Entdecken kommen die Server der Radiosender dazu, von denen eine Folge ist. Welche das sind, steht bei jeder Reihe unter „Herkunft und Lizenz“.' }] : []),
      {
        kind: 'p',
        text: __DESKTOP_BUILD__
          ? `Die Verbindungen baut „gjs“ auf, das Programm, in dem die App läuft. Fragt die Firewall nach Programmen, zum Beispiel OpenSnitch: „gjs“ erlauben, für Boxen mit WLAN auch „tonuino-dienst“.`
          : 'Die Web-App braucht dazu ihre eigene Webseite. Die Verbindungen baut der Browser auf.',
      },
    ],
  },
  ];
}
