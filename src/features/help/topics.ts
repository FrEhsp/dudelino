/**
 * The help centre as data: five topics (the categories of the start page),
 * each with its pages, and the words that lead to them. Every statement
 * describes what the code really does, so a change in behaviour needs a
 * change here as well; the places are named in tests/help/topics.test.ts
 * and in the comments below.
 *
 * One section is one short page. A problem page follows one pattern: a
 * sentence how you notice it (the summary), a checklist with the most
 * common cause first, what the app checks for you, then parts folded away
 * under "Mehr" (block `mehr`) for tinkerers, and at the very end at most
 * one thread of the forum (`forum`, see forumLinks.json).
 *
 * Texts use a tiny inline markup: **bold**, [label](href) and [[Wort]] or
 * [[Text|id]] for a word of the Wörterbuch (glossary.ts). Links starting
 * with "#/" stay in the app, "https://" links open in the browser. Every
 * topic, section and part id can be opened as #/hilfe/<id>, so ids are
 * unique across the whole help and never change once something links to
 * them; old ids live on in HELP_ALIASES.
 */

import { RELEASES_URL, releasesHost, updateCheckOffered } from '../../app/updatecheck';
import { MODIFIER_HOWTO } from '../../core/tonuino/modes';
import { CLASSIC21_SOUNDS_URL } from '../../core/tonuino/systemsounds';
import { isContactAddress } from '../sources/release';
import { DESKTOP_DOWNLOAD_URL } from './desktopapp';
import { DESK_ALIASES, deskTopics } from './desktopHelp';
import { LINUX_ALIASES, linuxTopics } from './linuxHelp';
import { forumLink } from './forum';
import { filterHostLines } from './netHosts';
import { glossaryEntry, type GlossaryEntry } from './glossary';
import type { HelpArtId } from './HelpArt';

/**
 * Locks the Linux driver that takes the ACR122U (the same command the desktop
 * app offers, src/platform/tauri/errors.ts 'linux-blacklist-pn533'; tested).
 */
export const LINUX_NFC_BLACKLIST =
  "printf 'blacklist pn533_usb\\nblacklist pn533\\nblacklist nfc\\n' | sudo tee /etc/modprobe.d/blacklist-acr122u.conf && sudo modprobe -r pn533_usb pn533 nfc; sudo systemctl restart pcscd";

export interface HelpLink {
  label: string;
  href: string;
}

export type HelpBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h3'; text: string }
  | { kind: 'steps'; items: string[] }
  | { kind: 'list'; items: string[] }
  /** A checklist to go through from the top: the most common cause first. At most six points. */
  | { kind: 'checks'; items: string[] }
  | { kind: 'note'; tone: 'info' | 'warning' | 'neutral'; text: string }
  /** A drawn picture (HelpArt.tsx); the caption says in words what it shows. */
  | { kind: 'bild'; art: HelpArtId; caption: string }
  /**
   * A screenshot of the app, cropped to what the step is about: a small
   * WebP in public/hilfe (HELP_PHOTOS), loaded only when its page is open.
   * The caption says in words what it shows.
   */
  | { kind: 'foto'; photo: HelpPhotoId; caption: string }
  /**
   * Folds away what follows, up to the next `mehr`, behind its title ("Für
   * Bastler", "Mit dem Handy" …). With an id, #/hilfe/<id> opens the page
   * with this part open, and the search lists it as a place of its own.
   */
  | { kind: 'mehr'; title: string; id?: string; keywords?: string[] }
  /** A sentence and a terminal command with a copy button. */
  | { kind: 'command'; text: string; command: string }
  /** Buttons to places in the app or on the web. */
  | { kind: 'plan'; file: string; caption: string }
  | { kind: 'links'; links: HelpLink[] }
  /** Generated from src/core/tonuino/modes.ts, so the list matches the app. */
  | { kind: 'modes' }
  | { kind: 'modifiers' }
  /** Generated from src/core/stickers/templates.ts. */
  | { kind: 'papers' }
  /** Generated from ./notices.ts. */
  | { kind: 'notices' }
  /** Generated from ./glossary.ts. */
  | { kind: 'glossary' }
  /** The version of the app and whether it runs in the browser or as desktop app. */
  | { kind: 'version' };

/**
 * The screenshots of the help, in public/hilfe. Width and height are those of the
 * file, so the page keeps its place while it loads.
 */
export const HELP_PHOTOS = {
  'karten-wege': { file: 'hilfe/karten-wege.webp', width: 730, height: 212 },
  'an-der-box': { file: 'hilfe/an-der-box.webp', width: 776, height: 588 },
  ablage: { file: 'hilfe/ablage.webp', width: 832, height: 312 },
  gesundheitscheck: { file: 'hilfe/gesundheitscheck.webp', width: 840, height: 242 },
} as const;

export type HelpPhotoId = keyof typeof HELP_PHOTOS;

export interface HelpSection {
  id: string;
  title: string;
  /**
   * One sentence under the title and in the list of the topic: how you
   * notice the problem, or what the page is about. Every page has one; only
   * SOURCES_HELP gets its own where the topic takes it in.
   */
  summary?: string;
  /** Search words that do not appear in the text, e.g. "leise" for the loudness section. */
  keywords?: string[];
  /**
   * Only for browsers that bring changes to the card in a Paket (Firefox,
   * Safari). Elsewhere the search lists it after every other page.
   */
  packageOnly?: boolean;
  /** The one thread of the forum to read on, as its number in forumLinks.json. */
  forum?: number;
  blocks: HelpBlock[];
}

export interface HelpTopic {
  id: string;
  title: string;
  /** The drawing on its tile on the start page. */
  art: HelpArtId;
  /** One sentence on the tile. */
  summary: string;
  keywords?: string[];
  sections: HelpSection[];
  /** One sentence under the list of pages, e.g. where to read on outside the app. Inline markup as in the texts. */
  footnote?: string;
}

/**
 * A thread of the forum as a button (block `links`), for threads to read on
 * in a part of a page; the one thread at the end of a page is `forum`. Every
 * thread is listed in forumLinks.json, so the check script sees its title.
 */
export function forumButton(id: number, label?: string): HelpLink {
  const f = forumLink(id);
  if (!f) throw new Error(`Forum thread ${id} is missing in forumLinks.json`);
  return { label: label ?? `Im Forum: „${f.title}“`, href: f.url };
}

/** A part of a page folded away under "Mehr" (see the block `mehr`). */
export interface HelpPart {
  id?: string;
  title: string;
  keywords?: string[];
  blocks: HelpBlock[];
}

/** The blocks shown open, and the parts folded away after them. */
export function sectionParts(section: HelpSection): { main: HelpBlock[]; parts: HelpPart[] } {
  const main: HelpBlock[] = [];
  const parts: HelpPart[] = [];
  for (const b of section.blocks) {
    if (b.kind === 'mehr') parts.push({ id: b.id, title: b.title, keywords: b.keywords, blocks: [] });
    else (parts.length ? parts[parts.length - 1].blocks : main).push(b);
  }
  return { main, parts };
}

/* ------------------------------------------------------------------ inline markup */

export type InlinePart =
  | { kind: 'text'; text: string }
  /** `inner`: the markup inside, when the bold text holds a link or a word of the Wörterbuch ("**Der [[Standby-Timer]]**"). */
  | { kind: 'strong'; text: string; inner?: string }
  | { kind: 'link'; text: string; href: string }
  /** A word of the Wörterbuch, shown with its explanation on a tap. */
  | { kind: 'term'; text: string; entry: GlossaryEntry }
  /** Kept on one line: an address such as is1-ssl.mzstatic.com, which must not break at its hyphen. Written `so`. */
  | { kind: 'nowrap'; text: string };

const INLINE = /\*\*(.+?)\*\*|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`/g;

/** Splits "Öffne [Titel hinzufügen](#/hinzufuegen) **jetzt**" into text, link, bold, Wörterbuch and one-line parts. */
export function parseInline(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let last = 0;
  const push = (p: InlinePart) => {
    const prev = parts[parts.length - 1];
    if (p.kind === 'text' && prev?.kind === 'text') prev.text += p.text;
    else parts.push(p);
  };
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) push({ kind: 'text', text: text.slice(last, at) });
    if (m[1] !== undefined) {
      const inner = parseInline(m[1]);
      push(inner.every((p) => p.kind === 'text') ? { kind: 'strong', text: m[1] } : { kind: 'strong', text: inner.map((p) => p.text).join(''), inner: m[1] });
    }
    else if (m[2] !== undefined) {
      const entry = glossaryEntry(m[3] ?? m[2]);
      push(entry ? { kind: 'term', text: m[2], entry } : { kind: 'text', text: m[2] });
    } else if (m[6] !== undefined) push({ kind: 'nowrap', text: m[6] });
    else push({ kind: 'link', text: m[4], href: m[5] });
    last = at + m[0].length;
  }
  if (last < text.length) push({ kind: 'text', text: text.slice(last) });
  return parts;
}

/** The text without markup, as people read it. */
export function plainText(text: string): string {
  return parseInline(text)
    .map((p) => p.text)
    .join('');
}

/** True for links that leave the app. */
export function isExternal(href: string): boolean {
  return /^https?:\/\//.test(href);
}


/* ------------------------------------------------------------------ content */

export const SETTINGS = '[Einstellungen](#/einstellungen)';

/**
 * The switch "Nach neuen Versionen suchen" (src/app/updatecheck.ts): only in
 * the desktop app of a build that names a release list. Only then the privacy
 * text speaks of it.
 */
export const UPDATE_CHECK = __DESKTOP_BUILD__ && updateCheckOffered('desktop', RELEASES_URL);

/* ------------------------------------------------------------------ parts that depend on the build */

/*
 * "Entdecken" (src/features/sources) is only in builds that offer it
 * (`__SOURCES_ENABLED__`, see src/features/sources/release.ts). The other
 * builds leave out its section, its lines in the privacy text and the link
 * to it.
 */

/** The section "entdecken" in the topic "musik"; the "Entdecken" page links here ("Woher kommen die Inhalte?"). */
export const SOURCES_HELP: HelpSection = {
  id: 'entdecken',
  title: 'Freie Inhalte entdecken',
  keywords: ['entdecken', 'kostenlos', 'gratis', 'podcast', 'ard sounds', 'ohrka', 'gemeinfrei', 'creative commons', 'lizenz', 'herunterladen', 'altersangabe', 'quellen', 'empfehlungen', 'tipps', 'gute hörspiele', 'hörspielserie', 'serie', 'drei fragezeichen', 'tkkg', 'benjamin blümchen', 'paw patrol', 'tonie', 'toniebox'],
  blocks: [
    {
      kind: 'p',
      text: 'Unter [Entdecken](#/entdecken) stehen Hörspiele, Hörbücher und Lieder für Kinder und Jugendliche, die legal und kostenlos zu haben sind. Die Liste ist von Hand zusammengestellt. Gesucht wird nur darin, nicht im ganzen Internet.',
    },
    { kind: 'p', text: 'Eigene CDs und gekaufte Hörbücher kommen über [Titel hinzufügen](#/hinzufuegen) auf die Box. Was dabei geht, steht unter [CDs, Streaming und gekaufte Hörbücher](#/hilfe/cd-und-streaming).' },
    { kind: 'h3', text: 'Was in der Liste steht' },
    {
      kind: 'list',
      items: [
        '**Podcasts von Radiosendern** mit Hörspielen für Kinder. Ihre Folgen lädt die App für die eigene Familie. Bei ihnen steht „nur privat“.',
        '**Geschichten und Lieder mit freier Lizenz** (Creative Commons), zum Beispiel von Global Storybooks. Die Lizenz steht bei jedem Titel.',
        '**Hörspiele, Hörbücher und Wissen von Sendern und Vereinen**, zum Beispiel aus ARD Sounds, von Deutschlandfunk Kultur oder von OHRKA. Am Computer lassen sich alle in der App anhören und auf die SD-Karte laden.',
      ],
    },
    { kind: 'h3', text: 'Wie ausgewählt wird' },
    {
      kind: 'p',
      text: 'Eine Quelle kommt erst in die Liste, wenn die Rechte geklärt sind, und wird regelmäßig wieder geprüft. Neue Folgen einer Quelle kommen von selbst dazu, aber nur nach festen Regeln: auf Deutsch, lang genug, mit einer passenden Altersangabe und ohne Warnwörter, zum Beispiel zu Grusel oder Gewalt. Folgen, bei denen das nicht klar ist, bleiben draußen. Verschwindet eine Folge beim Anbieter, verschwindet sie auch aus der Liste.',
    },
    {
      kind: 'p',
      text: 'Besonders Gutes ist als „Tipp“ markiert, jedes Hörspiel einzeln. Bekannte Serien wie „Die drei ???“, „TKKG“ oder „Bibi Blocksberg“ darf man nicht frei herunterladen, deshalb fehlen sie. Auch die Hörspiele auf Tonie-Figuren holt die App nicht.',
    },
    {
      kind: 'note',
      tone: 'neutral',
      text: 'Die Altersangaben sind Empfehlungen: vom Anbieter oder geschätzt. Jedes Kind ist anders. Vor dem Laden am besten selbst kurz reinhören.',
    },
    { kind: 'h3', text: 'So kommt eine Folge auf die Box' },
    {
      kind: 'steps',
      items: [
        'SD-Karte einstecken und [Entdecken](#/entdecken) öffnen.',
        'Quelle wählen, mit „Reinhören“ kurz reinhören, Folgen auswählen.',
        '„Zur Box hinzufügen“ antippen. Die Dateien kommen direkt vom Anbieter, danach öffnet sich die gewohnte Auswahl zum Prüfen und Übertragen.',
      ],
    },
    {
      kind: 'p',
      text: 'Am Computer lädt die App alles aus der Liste selbst. Folgen, die ein Sender nicht zum Herunterladen freigibt, stehen nicht in der Liste. Im Browser und auf dem Handy geht das Laden bei einigen Anbietern nur über ihre Webseite. Dann bei der Folge „Datei öffnen“ oder „Auf der Webseite öffnen“, die Datei auf dem Computer speichern und unten auf der Seite der Quelle mit „Datei auswählen …“ wählen oder dorthin ziehen. Die App erkennt die Folge und schreibt Herkunft und Lizenz dazu. Das Bild der Quelle kommt als Cover mit.',
    },
    ...(__DESKTOP_BUILD__
      ? [
          {
            kind: 'p' as const,
            text: 'In der Desktop-App schaut die App nach „Auf der Webseite öffnen“ 15\u00a0Minuten lang in den Download-Ordner. Eine Hördatei, die dort ankommt, übernimmt sie von selbst. Andere Dateien in dem Ordner öffnet sie nicht.',
          },
        ]
      : []),
    { kind: 'p', text: 'Was der Anbieter beim Reinhören und Laden sieht, steht unter [Datenschutz](#/hilfe/datenschutz).' },
    { kind: 'h3', text: 'Herkunft und Lizenz bleiben dabei' },
    {
      kind: 'p',
      text: 'Zu jeder Datei steht, woher sie kommt, wer sie gemacht hat und unter welcher Lizenz sie steht: in der Datei und in der Liste auf der SD-Karte. Erlaubt ein Anbieter keine Änderungen, kommt die Datei genau so auf die SD-Karte, wie sie geladen wurde. Dann stehen die Angaben nur in der Liste. Auf der Seite des Ordners steht alles unter „Herkunft und Lizenz“. Dort lässt sich auch eine Quellenliste der ganzen Box speichern.',
    },
    {
      kind: 'note',
      tone: 'info',
      text: 'Titel mit „nur privat“ sind nur für die eigene Familie: nicht weitergeben, nicht öffentlich abspielen, zum Beispiel nicht in der Kita oder in der Schule.',
    },
    { kind: 'h3', text: 'Etwas stimmt nicht?' },
    {
      kind: 'p',
      text: 'Passt eine Folge nicht zur Altersangabe, ist ein Link kaputt oder fehlt eine Angabe: „Melden“ unten auf der Seite oder bei der Folge. Folgen, die nicht passen, kommen aus der Liste.',
    },
  ],
};

/** "Melden" needs the contact address of the build; every release with "Entdecken" has one (release.ts). */
export const CAN_REPORT = isContactAddress(import.meta.env.VITE_SOURCES_CONTACT);

const REPORT_HEADING = 'Etwas stimmt nicht?';

/** The blocks of SOURCES_HELP to show: without a contact address for „Melden“ the part about it is left out. */
export function sourcesHelpBlocks(canReport: boolean): HelpBlock[] {
  const blocks = SOURCES_HELP.blocks;
  if (canReport) return blocks;
  const at = blocks.findIndex((b) => b.kind === 'h3' && b.text === REPORT_HEADING);
  return at < 0 ? blocks : [...blocks.slice(0, at), ...blocks.slice(at + 2)];
}

/** "Entdecken" in "Wann die App ins Internet geht" (privacy section). */
export const PRIVACY_ONLINE =
  '**Entdecken:** Beim Öffnen von [Entdecken](#/entdecken) lädt die App die Liste von ihrer eigenen Webseite. Auf Entdecken lädt sie außerdem die Coverbilder von den Servern der Quellen, für die Quellen-Übersicht gleich alle auf einmal im Hintergrund, und behält sie auf dem Computer, damit sie beim nächsten Mal sofort da sind. Und sie fragt bei archive.org und den anderen Anbietern, deren Dateien sie selbst lädt, kurz nach, ob die Titel noch da sind (je Titel höchstens einmal in der Woche). Titel, die es dort nicht mehr gibt, blendet sie aus. Auch diese Server sehen die IP-Adresse. Erst bei „Reinhören“ oder „Zur Box hinzufügen“ holt sie die Datei direkt beim Anbieter, zum Beispiel bei archive.org oder gitlab.com in den USA oder bei dem Radiosender, von dem die Folge ist. Der Anbieter sieht dabei die IP-Adresse. Bei Folgen, die nur über die Webseite des Anbieters zu laden sind, schickt der Browser beim Reinhören auch die Cookies dieses Anbieters mit: Wer dort angemeldet ist, kann erkannt werden. Bei „Anhören“ an einer Folge von ARD Sounds lädt die App den Player von ARD Sounds. Erst dann sieht ARD Sounds die IP-Adresse und kann Cookies setzen. Der Player lädt außerdem Dienste, mit denen die ARD die Nutzung misst (Google Tag Manager und Piano).';

/**
 * The same line for the desktop app, which builds the list itself
 * (src/core/sources/local.ts) instead of loading it from the web app.
 */
export const PRIVACY_ONLINE_LOCAL = PRIVACY_ONLINE.replace(
  'lädt die App die Liste von ihrer eigenen Webseite.',
  'stellt die App die Liste höchstens einmal am Tag selbst zusammen. Sie fragt dafür die Seiten und Feeds der Radiosender (zum Beispiel ARD Sounds, WDR, Deutschlandfunk Kultur) und die Seiten von OHRKA ab; diese Server sehen dabei die IP-Adresse.',
);

/**
 * The same line for a desktop app built with a list but without an address
 * for a newer one (no VITE_WEB_ORIGIN): it uses the list it came with.
 */
export const PRIVACY_ONLINE_BUNDLED = PRIVACY_ONLINE.replace(
  'lädt die App die Liste von ihrer eigenen Webseite.',
  'zeigt die App die Liste, die mit ihr gekommen ist; eine neuere Liste lädt sie nicht.',
);

/** The page "installieren" on the web page: the programs of the public repository (Linux, Windows, Mac), as its README says it. */
const INSTALL_WEB: Pick<HelpSection, 'summary' | 'keywords' | 'blocks'> = {
  summary: 'Die Desktop-App gibt es für Linux, Windows und Mac.',
  keywords: ['installieren', 'installation', 'herunterladen', 'download', 'deb', 'linux', 'ubuntu', 'linux mint', 'debian', 'windows', 'exe', 'mac', 'macos', 'dmg', 'trotzdem ausführen', 'dennoch öffnen'],
  blocks: [
    ...(DESKTOP_DOWNLOAD_URL ? [{ kind: 'links' as const, links: [{ label: 'Desktop-App herunterladen', href: DESKTOP_DOWNLOAD_URL }] }] : []),
    {
      kind: 'list',
      items: [
        '**Linux** (Mint ab 22, Ubuntu ab 24.04, Debian ab 13, 64 Bit): Dudelino-Linux.deb doppelt anklicken und „Paket installieren“ wählen.',
        '**Windows 10 und 11** (64 Bit): Dudelino-Windows.exe öffnen. Windows warnt, weil das Programm keine gekaufte Signatur hat. „Weitere Informationen“ und dann „Trotzdem ausführen“ wählen.',
        '**Mac** (Apple-Chip und Intel): Dudelino-Mac.dmg öffnen und Dudelino in den Ordner „Programme“ ziehen. Meldet macOS beim ersten Start, dass es das Programm nicht prüfen konnte: in den Systemeinstellungen unter „Datenschutz & Sicherheit“ ganz unten „Dennoch öffnen“ wählen.',
      ],
    },
    { kind: 'p', text: 'Neue Versionen lädt die Desktop-App von selbst und installiert sie beim Schließen, nie während des Schreibens auf die SD-Karte. Ausschalten geht unter [Einstellungen](#/einstellungen) mit „Neue Versionen automatisch installieren“. Dann, oder wenn es von selbst nicht klappt, steht oben „Jetzt aktualisieren“. Fehlt der Knopf: die neue Version genauso über die alte installieren.' },
    { kind: 'note', tone: 'info', text: 'Windows und Mac sind neu und noch nicht mit Kartenleser, NFC-Leser, Drucker und Box am USB-Kabel erprobt. Vor dem ersten Schreiben die SD-Karte sichern.' },
    { kind: 'command', text: 'Unter Linux im Terminal, im Download-Ordner:', command: 'sudo apt install ./Dudelino-Linux.deb' },
  ],
};

/** Desktop app with a list of its own and no address for a newer one. */
export const BUNDLED_ONLY = __DESKTOP_BUILD__ && __SOURCES_BUNDLED__ && !import.meta.env.VITE_WEB_ORIGIN?.trim() && !import.meta.env.VITE_SOURCES_INDEX_URL?.trim();

/** "Melden" in the same line, when the build has it. */
export const PRIVACY_REPORT = ' „Melden“ öffnet das E-Mail-Programm mit einer fertigen Nachricht. Abgeschickt wird sie nur von Hand.';

/** "Entdecken" in "Was auf dem Computer bleibt" (privacy section); the list goes on after it. */
export const PRIVACY_LOCAL = 'die zuletzt geladene Liste von „Entdecken“ und die Auswahl von Art und Alter dort,';


/** The heading in SOURCES_HELP of the steps that bring an episode onto the box: they stay open. */
const SOURCES_HOWTO = 'So kommt eine Folge auf die Box';

/**
 * "Entdecken" with only the way onto the box open and the rest (what is in
 * the list, how it is chosen, origin and licence, reporting) folded away
 * under "Mehr". The blocks are regrouped by their headings, so SOURCES_HELP
 * keeps its own order and any block a build adds inside a group.
 */
function foldSources(blocks: HelpBlock[]): HelpBlock[] {
  const groups: HelpBlock[][] = [[]];
  for (const b of blocks) {
    if (b.kind === 'h3') groups.push([]);
    groups[groups.length - 1].push(b);
  }
  const howTo = groups.findIndex((g) => g[0]?.kind === 'h3' && g[0].text === SOURCES_HOWTO);
  if (howTo < 0) return blocks;
  const rest = groups.filter((_, i) => i > 0 && i !== howTo).flat();
  return [...groups[0], ...groups[howTo], { kind: 'mehr', title: 'Was in der Liste steht, Herkunft und Lizenz' }, ...rest];
}

/** As written: for the web app and the Android app. */
export const ALL_TOPICS: readonly HelpTopic[] = [
  {
    id: 'probleme',
    title: 'Die Box macht Probleme',
    art: 'kat-probleme',
    summary: 'Stumm, Aussetzer, Geräusche, Tasten oder Karten: kurze Checklisten, das Häufigste zuerst.',
    keywords: ['fehler', 'geht nicht', 'hilfe', 'faq', 'problem', 'funktioniert nicht'],
    footnote: 'Noch mehr zur Fehlersuche, auch für Bastler: das [TonUINO-Kompendium](https://bluetchen.de/FSU/TonUINO_FSU.html) auf bluetchen.de, aus dem TonUINO-Forum.',
    sections: [
      {
        id: 'geschenkt',
        title: 'Box geschenkt bekommen',
        summary: 'Was in der Box steckt, kann die Box meist selbst melden.',
        keywords: ['geschenkt', 'gebraucht', 'übernommen', 'was steckt drin', 'welche firmware', 'welche platine', 'wer hat die box gebaut', 'nichts aufgeschrieben', 'bedienkarte', 'tastenzettel', 'anleitung', 'bedienungsanleitung'],
        blocks: [
          { kind: 'p', text: 'Was in einer selbst gebauten Box steckt, ist oft nirgends aufgeschrieben.' },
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
            text: 'Danach kennt [Box einstellen](#/werkstatt/einstellen) die Werte der Box. Was auf der SD-Karte ist, zeigt [Meine Box](#/), sobald die SD-Karte im Computer steckt ([SD-Karte herausnehmen](#/hilfe/sd-karte-herausnehmen)).',
          },
          { kind: 'bild', art: 'box-innen', caption: 'Ein Blick in eine typische Box: Strom, Kartenleser, MP3-Player mit der SD-Karte, ein kleiner Rechner, Lautsprecher und Tasten.' },
          {
            kind: 'p',
            text: 'Der [Tastenzettel](#/werkstatt/bedienkarte) in der Werkstatt unter „Tasten beschriften“ ist zum Ausdrucken. Er zeigt, was die Tasten der Box kurz und lang machen.',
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
          'gesundheitscheck',
        ],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**Strom:** Box aus- und wieder einschalten. Akku laden oder ein Netzteil mit 5\u00a0V und mindestens 2\u00a0A nehmen. Mit Powerbank: [Die Powerbank schaltet ab](#/hilfe/powerbank).',
              '**Lautstärke und Kopfhörer:** ein paar Stufen lauter stellen. Steckt ein Stecker in der Kopfhörerbuchse, ist der Lautsprecher aus.',
              '**Schläft die Box?** Nach dem [[Standby-Timer]] wacht manche Box erst auf, wenn kurz der Strom weg war: [Die Box geht aus – oder nicht aus](#/hilfe/box-geht-aus).',
              '**SD-Karte:** in den Computer stecken, dann [SD-Karte prüfen](#/werkstatt/pruefen). Was dort steht, lässt sich meist gleich reparieren.',
              '**Wackelkontakt:** Klackt die Box nur, oder geht es mal und mal nicht: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).',
              '**Box fragen:** Im [Box-Logbuch](#/werkstatt/logbuch) zeigt der Steckbrief, ob der MP3-Player antwortet und wie viele Dateien er findet.',
            ],
          },
          {
            kind: 'note',
            tone: 'info',
            text: 'Spielt die Box Titel ab, schweigt aber beim Anlernen oder im Menü? Dann fehlen nur die [[Systemansagen]]. Sie kommen in der Werkstatt unter [Systemansagen](#/werkstatt/ansagen) drauf.',
          },
          { kind: 'mehr', title: 'Die SD-Karte: was „SD-Karte prüfen“ repariert' },
          {
            kind: 'list',
            items: [
              '**Format:** Der MP3-Player liest nur [[FAT32]], am besten mit höchstens 32\u00a0GB: [Die SD-Karte wird nicht erkannt](#/hilfe/sd-karte-geht-nicht).',
              '**Einzeln nachkopiert:** Liegen Dateien in der falschen Reihenfolge auf der SD-Karte, findet der MP3-Player manchmal keine Titel. In Chrome, Edge und der Desktop-App zeigt das [SD-Karte prüfen](#/werkstatt/pruefen), „Ordner neu ordnen“ behebt es. Versteckte Dateien entfernt „Aufräumen“. In Firefox und Safari ist die Reihenfolge auf der SD-Karte nicht zu sehen.',
              '**Hilft das nicht:** [SD-Karte neu aufbauen](#/hilfe/karte-neu-aufbauen). Alles, was die Box abspielt, wird gesichert, die SD-Karte formatiert und alles zurückgespielt. Alle Ordner behalten ihre Nummer.',
            ],
          },
          { kind: 'foto', photo: 'gesundheitscheck', caption: 'Findet „SD-Karte prüfen“ etwas, steht es in Meine Box unter „Noch zu tun“. „Ansehen“ zeigt jeden Punkt einzeln.' },
          { kind: 'mehr', title: 'Für Bastler: Platine, Lautsprecher, Kabel' },
          {
            kind: 'list',
            items: [
              '**Neue Platine:** Meldet sich die Box auch im Logbuch nicht, ist vielleicht noch keine Firmware darauf: [Firmware aufspielen](#/werkstatt/firmware).',
              '**Lautsprecher:** Ein loses Kabel macht die Box stumm. Klingt sie sehr leise, sind die beiden Kabel vielleicht vertauscht. Eine falsch angeschlossene Kopfhörerbuchse schaltet den Lautsprecher immer aus.',
              '**Klacken statt Ton:** Der MP3-Player bekommt zu wenig Strom. Anderes Netzteil probieren, Stecker und Lötstellen prüfen.',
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
              '**SD-Karte:** [SD-Karte prüfen](#/werkstatt/pruefen) findet versteckte, falsch benannte und leere Dateien. Die Desktop-App meldet auch exFAT und SD-Karten über 32\u00a0GB, dann spielt die Box oft nur den ersten Titel.',
              '**Immer am selben Titel:** Titel auf der Seite des Ordners löschen und die Originaldatei neu hinzufügen. Sie wird dabei geprüft: [Welche Dateien gehen?](#/hilfe/dateiformate)',
              '**Früher Dateien einzeln kopiert?** Dann hilft oft: [SD-Karte neu aufbauen](#/hilfe/karte-neu-aufbauen).',
              '**An immer anderen Stellen:** Die SD-Karte ist vielleicht abgenutzt. „Gründlich prüfen“ unter [SD-Karte prüfen](#/werkstatt/pruefen) liest jede MP3 einmal ganz und findet kaputte Dateien und eine SD-Karte, die schwächelt. „SD-Karte testen“ dort zeigt, ob sie noch alles behält. Oder eine Lötstelle am Kartenhalter wackelt: [Wackelkontakt](#/hilfe/wackelkontakt).',
            ],
          },
          { kind: 'mehr', title: 'Spielt bei jedem Einschalten denselben Titel' },
          {
            kind: 'list',
            items: [
              '**Das ist so eingestellt:** Hat die Box eine Kurzwahl „Beim Einschalten“, spielt sie bei jedem Start etwas, etwa einen Startton. Ändern unter [Box einstellen](#/werkstatt/einstellen).',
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
        id: 'aussetzer',
        title: 'Die Box hört mittendrin auf',
        summary: 'Die Box hält mitten im Titel an, stottert oder fängt nach dem Auflegen gar nicht erst an.',
        forum: 14703,
        keywords: [
          'aussetzer',
          'stockt',
          'stottert',
          'stottern',
          'ruckelt',
          'ruckeln',
          'hakt',
          'unterbricht',
          'hält an',
          'pausiert',
          'musik fängt nicht an',
          'ton aber keine musik',
          'akku',
          'karte weg',
          'hört mitten im album auf', 'mitten im album', 'hört im ordner auf', 'geht nach dem titel nicht weiter', 'nummer fehlt', 'lücke',
        ],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**Akku laden:** Ein schwacher Akku ist der häufigste Grund.',
              '**Beim Anstoßen oder Hochheben:** ein Wackelkontakt: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).',
              '**Pausiert immer wieder:** Manche Boxen halten an, sobald die Karte weg ist. Liegt sie am Rand des Lesers, verliert die Box sie kurz. Karte mittig auflegen.',
              '**Mit Powerbank, in der Pause:** [Die Powerbank schaltet ab](#/hilfe/powerbank).',
              '**Immer an derselben Stelle:** Datei oder SD-Karte: [Spielt nur den ersten Titel, hängt oder springt](#/hilfe/box-spielt-nicht-richtig).',
              '**Nach einem Titel ist Schluss, obwohl noch welche kommen:** Vielleicht fehlt im Ordner eine Nummer, etwa 004.mp3. Dann schaltet sich die Box oft auch nicht aus. [SD-Karte prüfen](#/werkstatt/pruefen) findet Lücken.',
            ],
          },
          {
            kind: 'p',
            text: 'Ob die Box bei weggenommener Karte anhält, steht im Steckbrief des [Box-Logbuchs](#/werkstatt/logbuch). Wechseln sich dort „Karte weggenommen“ und „Karte aufgelegt“ ab, obwohl niemand die Karte anfasst, liegt es am Akku oder an der Lage der Karte.',
          },
          { kind: 'mehr', title: 'Ton, aber kein Titel' },
          { kind: 'p', text: 'Die Ursache ist nicht sicher bekannt. Akku laden, einen LED-Ring zum Test abstecken, Pause drücken und die Karte noch einmal auflegen.' },
        ],
      },
      {
        id: 'box-geht-aus',
        title: 'Die Box geht aus – oder nicht aus',
        summary: 'Die Box geht von selbst aus oder reagiert auf nichts mehr. Oder sie bleibt an, und der Akku wird leer.',
        forum: 13464,
        keywords: [
          'geht aus',
          'geht einfach aus',
          'schaltet sich aus',
          'nach kurzer zeit aus',
          'geht von selbst an',
          'von alleine',
          'schaltet ab',
          'tot',
          'eingefroren',
          'schläft',
          'sleep',
          'ausschalt-timer',
          'pololu',
          'ladekabel',
          'reagiert nicht',
          'geht nicht aus',
          'box geht nicht aus',
          'geht nie aus',
          'schaltet sich nicht aus',
          'schaltet nicht ab',
          'akku leer',
          'batterie',
          'läuft weiter',
          'schlafen',
        ],
        blocks: [
          {
            kind: 'p',
            text: '**Erst ein Blick auf das Licht am Kartenleser:** Ist es aus, hat die Box keinen Strom: Meist hat die Powerbank abgeschaltet, oder die Box hat sich mit dem Standby-Timer ganz ausgeschaltet. Leuchtet es, schläft ein Classic ohne Abschalt-Technik nach dem Timer nur. Ohne Timer, oder bei einer AiO, hängt sie vielleicht nach einem Fehler beim Abspielen: Aus- und einschalten, dann [SD-Karte prüfen](#/werkstatt/pruefen).',
          },
          { kind: 'h3', text: 'Sie geht von selbst aus' },
          {
            kind: 'checks',
            items: [
              '**In der Pause, mit Powerbank:** [Die Powerbank schaltet ab](#/hilfe/powerbank).',
              '**Nach 5, 15, 30 oder 60\u00a0Minuten ohne Wiedergabe:** Das ist der [[Standby-Timer]]: [Box einstellen](#/hilfe/box-einstellen).',
              '**Laut, mitten im Lied:** Bricht die Spannung ein, startet die Box neu: [Laut klingt es kratzig](#/hilfe/kratzig).',
              '**Gleich nach dem Einschalten, oft nach einem Update:** Die Firmware passt nicht zur Abschalt-Technik: [Firmware aufspielen](#/hilfe/firmware).',
              '**Lang auf Play/Pause gedrückt:** Mit TonUINO TNG schaltet das die Box aus, solange nichts läuft. TonUINO 2.1 kann das nicht.',
              '**Schlummerkarte:** Bei TNG schaltet sie die Box nach ihrer Zeit aus, bei 2.1 hält sie die Box nur an: [Spezialkarten](#/hilfe/spezialkarten).',
            ],
          },
          { kind: 'h3', text: 'Sie geht nicht von selbst aus' },
          {
            kind: 'checks',
            items: [
              '**Der Timer ist aus:** Ab Werk ist er aus, auch nach dem Zurücksetzen. Einschalten unter [Box einstellen](#/werkstatt/einstellen).',
              '**Ohne Abschalt-Technik:** AiO und AiO+ schalten sich ganz ab. Ein Classic schläft nur und braucht weiter etwa 30\u00a0mA, außer er hat einen [[Pololu-Schalter oder eine Abschalt-Platine|abschalt-technik]].',
              '**Spezialkarte:** Bei TonUINO TNG ab 3.3.2 schaltet die Spezialkarte „Standby-Timer aus“ den Timer ab, bis sie noch einmal aufgelegt wird.',
              '**Eine LED:** Eine LED, die die Powerbank in der Pause wach hält, hält sie auch nach dem Timer wach.',
            ],
          },
          { kind: 'mehr', title: 'Alte Firmware, Party-Karte, Ladekabel, geht von selbst an' },
          {
            kind: 'list',
            items: [
              'TonUINO 2.x startet den Timer nach einem Fehler beim Abspielen manchmal nicht wieder. SD-Karte prüfen und die aktuelle [Firmware](#/werkstatt/firmware) aufspielen.',
              'Bei TonUINO 2.x bleibt eine Party-Karte für einen Ordner mit nur einem Titel stehen, und der Timer startet nicht. [Karte einrichten](#/karten) warnt bei solchen Karten.',
              'Ein lockerer Stecker am Kartenleser kann die Box wach halten. Die Reset-Taste schaltet eine AiO sofort aus.',
              'Beim Ein- und Ausstecken des Ladekabels schalten manche Powerbanks kurz um, und die Box startet neu. Das ist harmlos.',
              'Geht die Box von selbst an, vermutet man einen Wackler an der Powerbank, lange Tastenkabel bei Pololu-Schalter oder ein Handy daneben.',
            ],
          },
        ],
      },
      {
        // Forum: 6179#1 (30-60 s, no reliable list), 14675#1/#5 (wake with the button or by
        // plugging in again), 14305#2/#11 (about 28 mA in standby, a switch LED about 15 mA), 14761#4
        // (a lit switch kept it on), 14321#4-#8 (red LED: 100 Ω kept it on, 220 Ω not, about 20 mA),
        // 6179#23 (capacitor). TNG has no keep-alive function, only the standby timer and the shutdown pin.
        id: 'powerbank',
        title: 'Die Powerbank schaltet ab',
        summary: 'Die Box geht in der Pause aus, oder sie startet mit der Powerbank gar nicht erst.',
        forum: 14761,
        keywords: ['powerbank schaltet ab', 'geht in der pause aus', 'pause', 'mindeststrom', 'zu wenig strom', 'dauerlast', 'dauer-led', 'led', 'keep alive', 'wach halten', 'ruhemodus', 'durchladen', 'akkupack'],
        blocks: [
          {
            kind: 'p',
            text: 'Viele Powerbanks schalten nach 20 bis 60\u00a0Sekunden ab, wenn kaum Strom fließt, und eine pausierte Box braucht sehr wenig. Die [[Firmware]] kann dagegen nichts tun. Eine Funktion, die die Powerbank wach hält, hat sie nicht.',
          },
          {
            kind: 'checks',
            items: [
              '**Wecken:** Knopf an der Powerbank drücken oder das Kabel neu einstecken. Manche lassen sich nur so wecken.',
              '**Eine LED, die immer leuchtet:** Ein beleuchteter Schalter oder eine Dauer-LED braucht etwa 15 bis 20\u00a0mA und hält viele Powerbanks wach. Den Anschluss zeigt der [Lötplan](#/werkstatt/loetplan).',
              '**Eine andere Powerbank:** Eine verlässliche Liste gibt es nicht, nur Ausprobieren hilft. Sie muss laden und dabei die Box versorgen können.',
              '**Dauerhaft:** Ein [[Pololu-Schalter]] trennt den Strom ganz, und eine AiO mit eigenem Akku braucht keine Powerbank.',
            ],
          },
          {
            kind: 'note',
            tone: 'neutral',
            text: 'Mit Dauer-LED geht die Box nach dem [[Standby-Timer]] nicht mehr ganz aus: [Die Box geht aus – oder nicht aus](#/hilfe/box-geht-aus).',
          },
          { kind: 'mehr', title: 'Für Bastler: wie viel Strom?' },
          {
            kind: 'p',
            text: 'Ein schlafender Classic braucht etwa 28\u00a0mA. Im Forum blieb eine Powerbank mit einer roten LED und 100\u00a0Ω an 5\u00a0V an, mit 220\u00a0Ω nicht (etwa 20\u00a0mA). Hängt die LED am Ausgang des Pololu-Schalters, geht sie mit dem Timer aus. Liefert die Powerbank nach dem Aufwachen zu wenig, hilft ein Elko mit 100 bis 1000\u00a0µF.',
          },
        ],
      },
      {
        // Forum: 13047 (dropouts from a loose button), 12704 (thin jumper wires), 13425#3
        // (breadboard only for testing), 10057#9 (flux left over: phantom presses, numbers read out),
        // 14806#3 (MP3 player pins touching the SD holder look like an SD fault), 14745 ("Com to DFPlayer broken").
        id: 'wackelkontakt',
        title: 'Wackelkontakt und schlechte Lötstellen',
        summary: 'Aussetzer beim Anstoßen, Knacken, eine Taste geht mal und mal nicht, die Box startet neu.',
        forum: 13047,
        keywords: [
          'wackelkontakt',
          'wackler',
          'lötstelle',
          'lötstellen',
          'kalte lötstelle',
          'nachlöten',
          'löten',
          'gelötet',
          'kabel locker',
          'lose',
          'anstoßen',
          'umwerfen',
          'wackeltest',
          'holzstäbchen',
          'steckbrett',
          'dupont',
          'lötwasser',
          'flussmittel',
          'kurzschluss',
        ],
        blocks: [
          { kind: 'p', text: 'Bei selbst gebauten Boxen einer der häufigsten Fehler. Die Stelle ist meist in ein paar Minuten gefunden.' },
          {
            kind: 'checks',
            items: [
              '**Wackeltest:** Box spielen lassen, mit einem Holzstäbchen Kabel, Stecker und Platinen antippen. Setzt der Ton aus, knackt es oder startet die Box neu, sitzt der Fehler dort. Schritt für Schritt: [Box testen](#/werkstatt/testen).',
              '**Steckkabel:** Gesteckte und dünne Kabel vom Steckbrett machen oft Ärger. Stecker festdrücken oder Kabel anlöten.',
              '**Lötstellen ansehen:** Eine gute glänzt wie ein kleiner Vulkan um den Draht. Eine [[kalte Lötstelle]] ist matt und kugelig: nachlöten.',
              '**Reste von Lötwasser** leiten ein wenig Strom. Dann drückt die Box Tasten von selbst oder sagt Zahlen an. Abwischen, zum Beispiel mit Isopropanol.',
              '**Der MP3-Player darf den Halter der SD-Karte nicht berühren.** Ein Kurzschluss dort sieht aus wie ein Fehler der SD-Karte.',
            ],
          },
          { kind: 'bild', art: 'loetstelle', caption: 'Links eine gute Lötstelle: glänzend, wie ein kleiner Vulkan um den Draht. Rechts eine kalte: matt und kugelig, der Kupferring schaut noch heraus.' },
          { kind: 'mehr', title: 'So geht der Wackeltest' },
          { kind: 'bild', art: 'wackeltest', caption: 'Die Box spielt, ein Holzstäbchen tippt die Kabel an. Wo es aussetzt oder knackt, sitzt der Fehler.' },
          {
            kind: 'p',
            text: 'Karte auflegen und abspielen lassen. Mit einem Holzstab, etwa dem Stiel eines Kochlöffels, sanft auf Platinen, Kabel und Lötstellen klopfen, zuerst beim Strom. Ist die Box per USB verbunden, macht [Box testen](#/werkstatt/testen) das als letzten Schritt und schreibt sofort auf, was ausfällt. Vor dem Löten die Box ausschalten.',
          },
          {
            kind: 'list',
            items: [
              '**Die Box startet neu:** Der Strom war kurz weg. 5V und GND, USB-Kabel und Powerbank prüfen.',
              '**Der Titel hört auf, als wäre die Karte weg:** Kabel oder Lötstelle am Kartenleser.',
              '**„Com to DFPlayer broken“ oder der MP3-Player hakt:** die Leitungen D2 und D3 zum MP3-Player.',
            ],
          },
        ],
      },
      {
        // Forum: 5476 (noise from the lines to the MP3 player and the chip), 11116 (rattling when knocked over).
        id: 'stoergeraeusche',
        title: 'Es knackt, rauscht oder brummt',
        summary: 'Aus dem Lautsprecher kommt Knacken, Knattern, Rauschen, Brummen oder ein Pling, das nicht zum Titel gehört.',
        forum: 5476,
        keywords: ['knackt', 'knacken', 'knattert', 'knattern', 'rauscht', 'rauschen', 'brummt', 'brummen', 'zirpt', 'fiept', 'pfeift', 'tackern', 'knistert', 'knistern', 'knackgeräusche', 'summt', 'störgeräusche', 'geräusch', 'pling', 'ping', 'piept immer wieder', 'piepton'],
        blocks: [
          { kind: 'p', text: 'Das kommt fast immer vom Strom oder von Kabeln, kaum von der SD-Karte. Formatieren oder eine neue Firmware hilft dann nicht.' },
          {
            kind: 'checks',
            items: [
              '**Bei schwachem Akku oder beim Laden:** Akku laden. Rauscht es nur beim Laden: anderes Ladegerät probieren.',
              '**Nur laut:** [Laut klingt es kratzig](#/hilfe/kratzig).',
              '**Beim Anstoßen, oder immer:** Kabel zum Lautsprecher und Lötstellen: [Wackelkontakt](#/hilfe/wackelkontakt).',
              '**Nur bei bestimmten Titeln:** Dann steckt es in der Datei. Rauscht die Box statt zu spielen: [Falscher Titel](#/hilfe/falsche-titel).',
              '**Ein kurzer Pling, immer wieder:** So warnt eine Firmware mit Akku-Messung, dass der Akku fast leer ist. Das [Box-Logbuch](#/werkstatt/logbuch) zeigt dann „Akku fast leer“. Beim Einschalten und Auflegen ist der Ton nur die Bestätigung.',
              '**Tackern, nachdem die Box aus ist:** Die Akkus sind leer: gleich laden.',
            ],
          },
          { kind: 'mehr', title: 'Was harmlos ist' },
          {
            kind: 'p',
            text: 'Leises Zirpen in leisen Stellen macht der MP3-Player selbst. Eine Platine, an der noch nichts hängt, pfeift oft leise. Klacken statt Ton gehört zu [Die Box bleibt stumm](#/hilfe/box-bleibt-stumm).',
          },
        ],
      },
      {
        // Forum: 9928#1 (a 4-Ω speaker stable up to 20, others to 26), 9928#2 (PC USB:
        // crashes and rattling; 5 V/2 A fine), 7829 (4-8 Ω, 8 Ω spares the amplifier), 12670 (2 Ω distorts),
        // 11116 (rattling at the top volume). That the bass setting adds to it is a guess.
        id: 'kratzig',
        title: 'Laut klingt es kratzig',
        summary: 'Auf den obersten Stufen knattert, kratzt oder scheppert die Box, leiser klingt sie gut.',
        forum: 11116,
        keywords: ['kratzig', 'kratzt', 'verzerrt', 'übersteuert', 'übersteuern', 'scheppert', 'klirrt', 'knattert laut', 'höchste lautstärke', 'maximale lautstärke', 'volle lautstärke', '4 ohm', '8 ohm', 'verstärker'],
        blocks: [
          { kind: 'p', text: 'Der kleine Verstärker im [[MP3-Player]] schafft die obersten Stufen oft nicht sauber, und ganz oben bricht leicht die Spannung ein.' },
          {
            kind: 'checks',
            items: [
              '**Höchste Lautstärke begrenzen:** etwa 20 bis 24 statt 30. [Box einstellen](#/werkstatt/einstellen) schlägt einen Wert vor.',
              '**Strom:** ein Netzteil mit 5\u00a0V und 2\u00a0A statt des USB-Anschlusses am Computer, und ein geladener Akku.',
              '**Klang „Normal“** statt „Bass“. Vermutlich macht Bass das Kratzen schlimmer.',
              '**Laut aufgenommene Dateien:** [Gleiche Lautstärke für alle Alben](#/hilfe/lautstaerke) macht nichts so laut, dass es übersteuert. Kratzt ein Titel auch am PC, liegt es an der Datei: [Dateien, die schon kratzen](#/hilfe/uebersteuert).',
              '**Lautsprecher:** 4 bis 8\u00a0Ω passen, 8\u00a0Ω schont den Verstärker. Mit 2\u00a0Ω verzerrt es.',
              '**Knattert es auch beim Anstoßen,** ist es eher ein [Wackelkontakt](#/hilfe/wackelkontakt).',
            ],
          },
        ],
      },
      {
        // Forum: 11466 (too loud at start, fine after reset), 10750#4 (newer MH2024K-24SS ignore setVolume).
        id: 'zu-laut-beim-start',
        title: 'Zu laut beim Einschalten',
        summary: 'Die Box startet jedes Mal viel zu laut, oder sie wird mitten im Spielen plötzlich laut.',
        forum: 11466,
        keywords: ['zu laut', 'zu laut beim einschalten', 'fängt laut an', 'laut los', 'plötzlich sehr laut', 'beim einschalten laut', 'erschreckt', 'zu laut nach dem einschalten', 'viel zu laut', 'brüllt', 'lautstärke wird nicht übernommen', 'lautstärke einstellung', 'lautstärke greift nicht', 'volle lautstärke'],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**Wie ist sie eingestellt?** Der Steckbrief im [Box-Logbuch](#/werkstatt/logbuch) zeigt, wie laut die Box startet und höchstens wird. Ändern unter [Box einstellen](#/hilfe/box-einstellen).',
              '**Richtig eingestellt und trotzdem zu laut:** Dann kommt die Lautstärke beim MP3-Player nicht an. Das machen manche [nachgebauten MP3-Player](#/hilfe/nachbau-chip).',
              // Forum 1151, 406, 13045: with very many files the player is ready late and misses the volume; TNG repeats it for up to 6 s.
              '**Sehr viele Titel auf der SD-Karte (ab etwa 1500):** Der MP3-Player braucht dann nach dem Einschalten länger und verpasst die Lautstärke. Die aktuelle Firmware wartet auf ihn: [Firmware aufspielen](#/hilfe/firmware). Zum Probieren eine SD-Karte mit wenigen Titeln einstecken.',
              '**Plötzlich mitten im Betrieb laut:** Vermutlich hat eine kurze Unterbrechung im Strom den MP3-Player zurückgesetzt. Akku, Stecker und [Lötstellen](#/hilfe/wackelkontakt) prüfen.',
            ],
          },
        ],
      },
      {
        // Forum 14533: quiet headphones on an AiO were high-impedance earphones (#2, #12, #13).
        id: 'kopfhoerer',
        title: 'Kopfhörer zu laut oder zu leise',
        summary: 'Mit Kopfhörern ist die Box viel zu laut, oder kaum zu hören.',
        forum: 14533,
        keywords: ['kopfhörer zu laut', 'kopfhörer leiser', 'kopfhörer leise', 'kopfhörer lautstärke', 'ohren', 'buchse', 'gehörschutz', 'kopfhörerbuchse'],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**Box mit Kopfhörer-Erkennung,** etwa die AiO+ mit TonUINO TNG: „Lautstärke für Kopfhörer“ unter [Box einstellen](#/werkstatt/einstellen) einschalten. „Leiser für Kopfhörer“ heißt höchstens 15 und beim Einschalten 5. Kopfhörer vor dem Tastendruck einstecken. Die Werte gelten nur, solange er steckt.',
              '**Buchse ohne Erkennung:** Der Kopfhörer bekommt das verstärkte Signal und kann sehr laut werden. Niedrige höchste Lautstärke für die ganze Box einstellen.',
              '**Zu leise:** Manche Kopfhörer sind an der Box viel leiser. Im Forum waren In-Ear-Kopfhörer deutlich lauter.',
            ],
          },
          { kind: 'note', tone: 'warning', text: 'Jede Einstellung erst selbst auf höchster Stufe ausprobieren, bevor ein Kind den Kopfhörer aufsetzt.' },
        ],
      },
      {
        id: 'tasten',
        title: 'Die Tasten spinnen',
        summary: 'Tasten tun nichts oder das Falsche, sind vertauscht, oder die Box drückt von selbst.',
        forum: 10057,
        keywords: [
          'tasten vertauscht',
          'tasten umdrehen',
          'tasten falsch herum',
          'vor zurück vertauscht',
          'taste klemmt',
          'tasten reagieren nicht',
          'tasten funktionieren nicht',
          'tasten gehen nicht',
          'vor geht nicht',
          'weiter taste geht nicht',
          'weiter-taste',
          'weitertaste',
          'weiterschalten geht nicht',
          'knopf',
          'knöpfe',
          '3 tasten',
          '5 tasten',
          'drückt von selbst',
          'sagt zahlen',
          'ruft zahlen aus',
          'taste kaputt', 'tasten tot bei einer karte', 'lauter leiser vertauscht', 'lautstärketasten', 'lautstärke statt titel', 'lauter wechselt titel', 'lauter macht nächstes lied', 'lautstärke springt titel', 'weiter taste geht nicht', 'vor taste geht nicht', 'vor und zurück geht nicht',
        ],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**So gewollt?** Der Krabbler-Modus sperrt alle Tasten, der KiTa-Modus bei TNG alle außer Play/Pause: Spezialkarte noch einmal auflegen. Bei „Hörspiel“ und „Einzel“ tut Vor nichts.',
              '**Vor und Zurück vertauscht:** Die Tastenplatine ist vermutlich falsch herum eingebaut: umdrehen.',
              '**Lauter und Leiser wechseln den Titel, oder umgekehrt:** Bei 3 Tasten macht eine Taste beides, kurz und lang gedrückt. Was kurz und was lang ist, steht im [[Admin-Menü]] unter „Funktion der Lautstärketasten umdrehen“. Hat die Box 5 Tasten, ist vielleicht die Firmware für 3 Tasten drauf.',
              '**Die Box drückt von selbst oder sagt Zahlen an:** Eine Taste klemmt, oder Lötwasser verbindet zwei Lötstellen: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).',
              '**Nach einem Update geht nichts mehr:** Die Firmware passt nicht zu den Tasten. Mit den richtigen Tasten neu aufspielen: [Firmware aufspielen](#/hilfe/firmware).',
            ],
          },
          { kind: 'p', text: 'Welche Taste die Box erkennt, zeigt [Box testen](#/werkstatt/tasten).' },
          {
            kind: 'note',
            tone: 'neutral',
            text: 'Bleiben beim Einschalten Play/Pause, Vor und Zurück gedrückt, löscht die Box ihre Einstellungen. Lauter und Leiser zählen dabei nicht. Mehr: [Anlernen klappt nicht oder PIN vergessen](#/hilfe/anlernen-klappt-nicht).',
          },
        ],
      },
      {
        id: 'falsche-titel',
        title: 'Falscher Titel oder falsche Reihenfolge',
        summary: 'Die Box spielt andere Titel als gedacht, rauscht statt zu spielen oder bringt die Reihenfolge durcheinander.',
        forum: 13633,
        keywords: ['falsch', 'falsche titel', 'durcheinander', 'rauschen', 'fehler 6', 'versteckte dateien', 'mac', 'reihenfolge', 'falscher ordner', 'box spielt falsche titel', 'gesundheitscheck', 'reparieren', 'titel aus anderem ordner', 'spielt falschen ordner'],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**SD-Karte prüfen:** [SD-Karte prüfen](#/werkstatt/pruefen) findet versteckte Dateien (etwa ._001.mp3 vom Mac), Lücken, doppelte Nummern und falsche Namen. Titel löscht es dabei nicht.',
              '**Reihenfolge auf der SD-Karte:** Manche MP3-Player spielen in der Reihenfolge, in der die Dateien auf die SD-Karte kamen. In Chrome, Edge und der Desktop-App wird das nach dem Übertragen geprüft und in Ordnung gebracht. In Firefox und Safari ist die Reihenfolge auf der SD-Karte nicht zu sehen. Dann hilft: [SD-Karte neu aufbauen](#/hilfe/karte-neu-aufbauen).',
              '**Schon in der App falsch sortiert:** Titel auf der Seite des Ordners mit „Nach oben“ und „Nach unten“ an die richtige Stelle bringen, dann „Speichern“: [Reihenfolge](#/hilfe/reihenfolge).',
              '**Ein ganz anderer Ordner:** Die Karte zeigt auf eine andere Nummer, etwa weil ein neues Album die Nummer eines gelöschten bekam. Die Karte neu einrichten. Sagt die Box „Eins“ oder wechselt der Fehler, liegt es am [MP3-Player](#/hilfe/titel-falsch-gezaehlt).',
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
              '„Ansagen aufspielen“ oder „Ansagen erneuern“, dann „Herunterladen und aufspielen“. In Firefox und Safari heißt der Knopf „Herunterladen und ins Paket legen“, die Ansagen kommen [ins Paket](#/hilfe/paket).',
              `Geladen werden die Ansagen für die [Firmware der Box](#/einstellungen): TonUINO TNG oder TonUINO 2.1. Bei einer leeren SD-Karte stehen beide gleich beim Einrichten zur Wahl. Im Browser gibt es die für 2.1 nur als [ZIP-Datei](${CLASSIC21_SOUNDS_URL}), dann „ZIP-Datei auswählen …“ nehmen.`,
            ],
          },
          { kind: 'note', tone: 'warning', text: 'Die Ordner mp3 und advert werden dabei ersetzt. Eigene Ansagen darin gehen verloren.' },
          { kind: 'mehr', title: 'Reagiert nach der ersten Karte nicht mehr, Piepton, leere Ansagen' },
          {
            kind: 'p',
            text: 'Fehlt bei TonUINO TNG der Piepton beim Auflegen (mp3/0262.mp3), spielt nur die erste Karte. Danach meldet das [Box-Logbuch](#/werkstatt/logbuch) „Datei fehlt auf der SD-Karte“ (Fehler 6). Das passiert mit alten Ansagen, die bei 0255 aufhören: neu aufspielen. Stört der Piepton, die Datei nicht löschen, sondern unter [Systemansagen](#/werkstatt/ansagen) › „Mehr“ ausschalten. Dann liegt dort eine stille Datei.',
          },
          {
            kind: 'p',
            text: 'Ansagen mit 0 Byte oder ohne vierstellige Nummer (0001.mp3) zeigt [SD-Karte prüfen](#/werkstatt/pruefen). Es korrigiert die Namen, neu aufspielen ersetzt leere Dateien.',
          },
          { kind: 'mehr', title: 'Eigene Ansagen, zum Beispiel mit eigener Stimme' },
          {
            kind: 'p',
            text: 'Als ZIP-Datei auswählen. Jede Datei braucht ihre Nummer am Anfang, etwa 0300.mp3 oder 300_neue_karte.mp3. Die vierstellige Nummer, die die Box braucht, setzt die App selbst.',
          },
        ],
      },
      {
        id: 'karte-geht-nicht',
        title: 'Eine Karte wird nicht erkannt',
        summary: 'Karte aufgelegt, nichts passiert. Oder manche Karten gehen und andere nicht.',
        forum: 14810,
        keywords: ['karte reagiert nicht', 'karte spielt nicht', 'karte spielt nicht ab', 'karte spielt nichts', 'karten spielen nicht', 'karte startet nicht', 'karte tut nichts', 'karte macht nichts', 'karte wird nicht gelesen', 'nfc-karte geht nicht', 'box reagiert nicht auf karte', 'nichts passiert', 'keine reaktion', 'karte kaputt', 'leer', 'formatiert', 'lampe', 'led', 'auflegen', 'neustart', 'schnell wechseln', 'hängt', 'wackler', 'geht erst nach neustart', 'nur manchmal', 'manchmal erkannt', 'empfindlich', 'lage', 'falsches hörspiel', 'alte karte', 'karte gewechselt'],
        blocks: [
          {
            kind: 'checks',
            items: [
              // Forum 15017#1: replacement cards that worked, but only in one spot on the reader.
              '**Richtig auflegen:** flach und mittig über dem Kartenleser in der Box. Metall, ein LED-Ring oder eine dicke Wand dazwischen stören. Wird eine Karte nur manchmal erkannt, zuerst die Lage prüfen und die Karte testweise ein Stück verschieben, manche Karten sind da sehr empfindlich. Erst wenn das nichts ändert, ist sie vielleicht kaputt.',
              '**Falsche Kartensorte:** Karten mit 125\u00a0kHz bemerkt die Box gar nicht, Chips aus Spielzeug lassen sich oft nicht beschreiben: [Welche Karten kaufen?](#/hilfe/kartentypen)',
              '**Schon benutzt:** Eine beschriebene Karte startet „Oh, eine neue Karte“ nicht. Dann geht es über das [[Admin-Menü]].',
              '**Leerer oder gelöschter Ordner:** Dann spielt die Box nichts. Beim Einrichten kommt eine Warnung.',
              // Forum 778#1-28, 348#10 and 537#18, 8301, 6268: some cards came back that way, others never.
              '**Von einer Handy-App „formatiert“:** Dabei ändert sich oft der Schlüssel der Karte. Manchmal rettet sie „Factory Format“ in „MIFARE Classic Tool“ (Android), sonst eine neue Karte nehmen.',
              '**Manche gehen, andere nicht:** [Kartenleser testen](#/werkstatt/kartenleser) zeigt, ob Karte, Sorte oder Leser schuld ist ([was die Ergebnisse heißen](#/hilfe/kartenleser-testen)).',
            ],
          },
          { kind: 'bild', art: 'karte-auflegen', caption: 'Die Karte liegt flach und mittig über dem Kartenleser in der Box, nicht am Rand und ohne Metall dazwischen.' },
          { kind: 'h3', text: 'Geht erst nach einem Neustart wieder' },
          {
            kind: 'p',
            text: 'Oft nach schnellem Wechseln der Karten: Die Box richtet den Kartenleser nur beim Einschalten ein. Hängt er danach, ist meist ein [Wackelkontakt](#/hilfe/wackelkontakt) oder der Leser selbst schuld. Bei laufender Box vorsichtig die Kabel zum Leser bewegen. Hört er dabei auf: Lötstellen und Stecker prüfen. Hilft das nicht, den Leser gegen einen anderen RC522 tauschen, etwa einen aus dem Fachhandel: Im Forum berichten mehrere, dass billige Leser so hängen.',
          },
          { kind: 'p', text: 'Das Licht am Kartenleser zeigt nur, dass er Strom hat. Ob die Box die Karte erkennt, zeigt das [Box-Logbuch](#/werkstatt/logbuch).' },
          // TNG issue 347, fixed in PR 351, released with TNG 3.4.0; checked in the box simulator.
          { kind: 'h3', text: 'Karte schnell gewechselt, das alte Hörspiel läuft weiter' },
          {
            kind: 'p',
            text: 'Ein Fehler von TonUINO TNG vor 3.4.0: Kommt eine neue Karte, während die Box die vorige noch startet, spielt sie die vorige. Neue Karte kurz abnehmen und wieder auflegen. Ab TonUINO TNG 3.4.0 ist das behoben. Die Firmware von Dudelino ist 3.4.0 ([Firmware aufspielen](#/werkstatt/firmware)), außer mit „Karten über die Box einrichten“: Die ist noch 3.3.3.',
          },
          { kind: 'mehr', title: 'Eine Karte ist kaputt oder weg', id: 'karte-weg', keywords: ['karte weg', 'karte verloren', 'verloren', 'ersatzkarte', 'karte ersetzen', 'neue karte'] },
          {
            kind: 'p',
            text: 'Eine neue Karte für denselben Ordner einrichten: [Karte einrichten](#/karten). Ordner und Titel auf der SD-Karte bleiben, wie sie sind. Die alte Karte spielt weiter, falls sie wieder auftaucht.',
          },
        ],
      },
      {
        id: 'anlernen-klappt-nicht',
        title: 'Anlernen klappt nicht oder PIN vergessen',
        summary: 'Die Box bricht beim Anlernen ab, schweigt oder hängt, oder das Admin-Menü ist gesperrt.',
        forum: 13537,
        keywords: [
          'karte anlernen geht nicht',
          'anlernen geht nicht',
          'karte lernen geht nicht',
          'lässt sich nicht anlernen',
          'abgebrochen',
          'vorgang abgebrochen',
          'bricht ab',
          'box bricht ab',
          'hängt',
          'reagiert nicht',
          'sagt nichts',
          'auth failed',
          'nur erster modus',
          'admin gesperrt',
          'pin vergessen',
          'anlernen',
          'reset',
          'zurücksetzen',
          'werkseinstellungen',
          'einstellungen löschen',
          'oh weh', 'oh je', 'oje', 'leider nicht geklappt', 'das hat leider nicht geklappt', 'ausgesperrt', 'komme nicht ins admin-menü', 'admin-menü geht nicht auf',
        ],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**Strom:** zuerst den Akku laden.',
              '**Die Box sagt nichts beim Auflegen:** Ist die Karte schon beschrieben: in [Karte einrichten](#/karten) bei „Die Karte ist“ „schon benutzt“. Sonst fehlen vielleicht die [Ansagen](#/hilfe/keine-ansagen), oder die Box [erkennt die Karte nicht](#/hilfe/karte-geht-nicht).',
              '**Sofort „Abgebrochen“:** Die Box bemerkt einen Tastendruck, den niemand gemacht hat. Meist klemmt eine Taste: [Die Tasten spinnen](#/hilfe/tasten).',
              '**„Das hat leider nicht geklappt“:** Die Box konnte die Karte nicht beschreiben. Die Karte liegen lassen, bis die Box fertig gesprochen hat. Klappt es nicht, die Karte ein Stück verschieben oder mit etwas Pappe ein paar Millimeter Abstand zum Leser lassen. Sonst eine andere Karte probieren.',
              '**Die Box reagiert lange nicht:** Liegt im Ordner mp3 ein langes Hörspiel statt einer Ansage, wartet sie, bis es zu Ende ist. [Systemansagen](#/werkstatt/ansagen) neu aufspielen.',
              '**„Auth failed“ im Box-Logbuch:** Die Box konnte die Karte nicht entsperren. Noch einmal flach und mittig auflegen. Passiert es nur bei dieser Karte, ist ihr Schlüssel geändert: [Eine Karte wird nicht erkannt](#/hilfe/karte-geht-nicht). Steht das bei jeder Karte: Kartenleser mit [Kartenleser testen](#/werkstatt/kartenleser) prüfen. TonUINO 2.1 schreibt „PCD_Authenticate() failed“.',
            ],
          },
          { kind: 'h3', text: 'Admin-Menü gesperrt und PIN vergessen' },
          {
            kind: 'list',
            items: [
              '**Admin-Karte:** Sie öffnet das [[Admin-Menü]] immer. Eine neue Karte als Spezialkarte „Admin-Karte“ einrichten: [Spezialkarten](#/werkstatt/spezialkarten). Das Menü ist dafür nicht nötig.',
              '**Alles zurücksetzen:** beim Einschalten Play/Pause, Vor und Zurück gedrückt halten. Die Box löscht alle Einstellungen, auch PIN, Sperre und die gemerkten Stellen in Hörbüchern. Karten und SD-Karte bleiben, wie sie sind. Danach die Box neu einstellen: [Box einstellen](#/hilfe/box-einstellen).',
            ],
          },
          { kind: 'mehr', title: 'Für Bastler: Die Box nennt nur die erste Wiedergabeart' },
          {
            kind: 'p',
            text: `Das macht der [[Nachbau-Chip]] MH2024K-24SS. Er spielt Ansagen nur, wenn ihr Name nur aus der Nummer besteht. [Systemansagen](#/werkstatt/ansagen) mit der App neu aufspielen, mit „Nur Nummern als Dateinamen“ unter ${SETTINGS}, wie voreingestellt. Die Firmware muss außerdem für diesen Chip gebaut sein, die fertige ist es nicht.`,
          },
        ],
      },
      {
        // Forum: 11382 (skips a title after an announcement), 12563 (only folder 01), 14059 (5 instead of 1.6 s
        // to start), 13537 (first announcement missing), 10750#4 (ignores the volume), 13408 (fewer than about
        // 120 files per folder), 926 (recommended modules). TNG knows the chips only in builds of one's own.
        id: 'nachbau-chip',
        title: 'In der Box steckt ein nachgebauter MP3-Player',
        summary: 'Für Bastler: Die Box springt nach Ansagen, spielt nur Ordner 01, startet langsam oder zu laut.',
        forum: 13352,
        keywords: ['nachbau', 'nachgebaut', 'klon', 'clone', 'fake', 'mh2024k', 'mh2024k-24ss', 'gd3200b', 'dfplayer', 'dfplayer mini', 'chip', 'yx5200', 'langsamer start', 'gd3200d', 'tasten reagieren nicht', 'nur manche dateien', 'missing onplayfinished', 'onplayfinished', 'td5580a', 'td5580', 'td5880a'],
        blocks: [
          {
            kind: 'p',
            text: 'Auf vielen [[MP3-Playern|mp3-player]] sitzt ein nachgebauter Chip, etwa MH2024K-24SS oder GD3200B (mit der Lupe auf dem großen schwarzen Chip). Manche springen nach einer Ansage einen Titel weiter, spielen nur Ordner 01, starten viel langsamer, lassen die erste Ansage weg oder starten zu laut.',
          },
          {
            kind: 'checks',
            items: [
              `**Nur Nummern als Namen:** So legt die App Dateien an, solange unter ${SETTINGS} „Nur Nummern als Dateinamen“ an ist. Auch die [Systemansagen](#/werkstatt/ansagen) mit der App neu aufspielen.`,
              '**Weniger Dateien pro Ordner:** Im Forum half, unter etwa 120 zu bleiben.',
              '**Firmware für den Chip:** Unter [Firmware aufspielen](#/werkstatt/firmware) → „Extras“ → „Mehr“ den Chip wählen, der auf dem Player steht, etwa MH2024K-24SS auf dem „MP3-TF-16P V3.0“. Machen nur manche Dateien Ärger oder reagieren die Tasten nach einem bestimmten Titel nicht mehr, liegt es meist daran, nicht an der Datei.',
              '**Welcher Chip es ist:** Das [Box-Logbuch](#/werkstatt/logbuch) nennt ihn oft, wenn die Box am Kabel eine Karte abspielt. Es achtet auf falsche Titelzahlen und übersprungene Titel.',
              '**Modul tauschen:** Am sichersten ist ein MP3-Player mit einem Chip, den das Forum empfiehlt.',
              '**Langer Druck auf Vor startet nichts (TonUINO TNG 3.4.0):** Ein bekannter Fehler mit dem MH2024K-24SS, noch ohne Lösung (Forum 15027). Bei dem, der ihn gemeldet hat, trat er mit abgeklemmtem BUSY-Kabel nicht auf. Mit TonUINO TNG 3.3.3 gab es ihn nicht.',
            ],
          },
          // Forum 13408: the MH2024K-24SS answers late, TNG asks twice and the player starts 0001.mp3; TNG 3.1.5 waits 4 s.
          // 14021, 14024, 14911: TD5580A reports two files in every folder. 9732, 11691: GD3200B reports another folder's count.
          {
            kind: 'mehr',
            title: 'Sagt „Eins“, spielt nur zwei Titel oder zählt falsch',
            id: 'titel-falsch-gezaehlt',
            keywords: ['box sagt eins', 'sagt nur eins', 'sagt eins statt zu spielen', 'titel aus anderem ordner', 'spielt falschen ordner', 'nur zwei titel', 'nur 2 titel', 'titel 1 und 2', 'in jedem ordner 2 titel', 'falsche anzahl titel', 'falsche titelzahl', 'zu viele titel im ordner', 'titel im ordner stimmt nicht', 'startet erst nach sekunden', 'startet sehr langsam', 'braucht lange bis sie spielt'],
          },
          {
            kind: 'list',
            items: [
              '**Die Box sagt „Eins“ oder spielt Titel 1 aus einem anderen Ordner:** Der Chip MH2024K-24SS antwortet langsam, vor allem bei vielen Titeln im Ordner. Ab TonUINO TNG 3.1.5 wartet die Box lange genug: [Firmware aufspielen](#/hilfe/firmware).',
              '**Nur zwei Titel, in jedem Ordner:** Das macht der Chip TD5580A. Die SD-Karte und die Karten sind in Ordnung. Im Forum half nur ein anderer MP3-Player.',
              '**So viele Titel wie in einem anderen Ordner:** Das macht der Chip GD3200B. Dafür gibt es eine eigene Firmware: [Extras](#/hilfe/firmware-extras).',
              '**0 Titel, obwohl welche da sind:** [SD-Karte prüfen](#/werkstatt/pruefen), danach die [SD-Karte neu aufbauen](#/hilfe/karte-neu-aufbauen).',
              '**Jeder Start dauert etwa 10 Sekunden:** Der MP3-Player antwortet der Box nicht. Seine Kabel RX und TX prüfen. Bei sehr vielen Titeln hilft die aktuelle [Firmware](#/hilfe/firmware).',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'musik',
    title: 'SD-Karte und Titel',
    art: 'kat-musik',
    summary: 'Titel auf die SD-Karte bringen, Formate, Lautstärke, Cover und alles rund um die SD-Karte.',
    keywords: ['hinzufügen', 'übertragen', 'kopieren', 'hörbuch', 'hörspiel', 'album', 'microsd', 'musik'],
    sections: [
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
          'sd-karte öffnen',
          'befüllen',
        ],
        blocks: [
          {
            kind: 'steps',
            items: [
              'SD-Karte aus der Box nehmen ([SD-Karte herausnehmen](#/hilfe/sd-karte-herausnehmen)) und in den Computer stecken.',
              'Unter [Meine Box](#/) „SD-Karte öffnen …“ und das Laufwerk der SD-Karte selbst wählen. Ändern von Dateien erlauben. Die Desktop-App findet die SD-Karte von selbst.',
              '[Titel hinzufügen](#/hinzufuegen): Dateien oder ganze Ordner auswählen oder hineinziehen. Daraus werden Alben. Titel und Reihenfolge prüfen.',
              '„Auf die SD-Karte übertragen“. In Firefox und Safari heißt der Knopf „Ins Paket für die SD-Karte“: [Ein Paket auf die SD-Karte bringen](#/hilfe/paket).',
            ],
          },
          {
            kind: 'bild',
            art: 'weg-der-karte',
            caption: 'Die SD-Karte steckt innen am MP3-Player. Box aufschrauben und sie gerade herausziehen, dann kommt sie in den Computer.',
          },
          { kind: 'foto', photo: 'ablage', caption: 'Das Feld unter „Titel hinzufügen“ für Dateien und ganze Ordner, daneben „Dateien auswählen …“.' },
          {
            kind: 'p',
            text: 'Neue Alben kommen in den ersten freien Ordner, auch in die Nummer eines gelöschten Ordners. Vorhandene Ordner behalten ihre Nummer, denn die Karten zeigen auf sie. Danach kommt die Karte: [Karte einrichten: welcher Weg?](#/hilfe/vier-wege)',
          },
          { kind: 'mehr', title: 'In Firefox und Safari, Titel anhängen' },
          {
            kind: 'list',
            items: [
              '„SD-Karte einlesen …“ und die SD-Karte wählen. Fragt der Browser nach „Hochladen“: „Hochladen“. Die App darf die Dateien dann nur lesen, nichts verlässt den Computer.',
              'SD-Karte außerhalb der App geändert: „Neu einlesen“.',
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
            text: 'Auf der Seite eines Ordners im Menü „…“ „Nummer ändern oder tauschen …“ wählen. Mit einer freien Nummer zieht der Ordner dorthin um. Mit der Nummer eines anderen Ordners tauschen die beiden ihre Nummern, etwa 05 und 12. Das geht auch, wenn alle 99 Nummern belegt sind. Alle anderen Ordner behalten ihre Nummer.',
          },
          {
            kind: 'p',
            text: 'Titel, Cover, Sticker, Folgen und weitere Karten ziehen mit. Schon beschriebene Karten kennen aber noch die alte Nummer. Nach einem Tausch spielt die alte Karte von 05 also den Ordner, der jetzt 05 heißt. Die Karten beider Ordner brauchen deshalb neue Daten. Unter „Karte einrichten“ sind sie danach schon ausgewählt.',
          },
          {
            kind: 'p',
            text: 'Ein Ordner rückt dabei nie zwischen andere, sonst bräuchten viele Karten eine neue Nummer. Wird der Tausch unterbrochen, etwa weil die SD-Karte herausgezogen wurde, geht nichts verloren. Die Ordner kommen gleich wieder an ihren Platz, sonst mit [SD-Karte prüfen](#/werkstatt/pruefen) und „Dateien zurücklegen“.',
          },
          // features/box/trashRun.ts, core/tonuino/trash.ts (TRASH_DAYS, TRASH_MAX_BYTES).
          { kind: 'mehr', title: 'Gelöschtes zurückholen', id: 'geloeschtes-zurueckholen', keywords: ['gelöscht', 'gelöschter ordner', 'gelöschter titel', 'aus versehen gelöscht', 'zurückholen', 'rückgängig', 'papierkorb'] },
          {
            kind: 'p',
            text: 'Nach dem Löschen steht in der Meldung „Rückgängig“, später im Menü der Box „Gelöschtes zurückholen …“. Ordner und Titel bleiben dafür höchstens 30 Tage im Speicher des Browsers, zusammen höchstens 2\u00a0GB. Löscht der Browser seine Daten, sind sie früher weg. Ist die Nummer des Ordners inzwischen belegt, kommt er in einen freien Ordner. Seine Karten brauchen dann neue Daten.',
          },
        ],
      },
      {
        id: 'cd-und-streaming',
        title: 'CDs, Streaming und gekaufte Hörbücher',
        summary: 'Was auf die Box kann: CDs und Downloads ja, Spotify und Audible nicht.',
        keywords: [
          'woher',
          'cd',
          'cd-laufwerk',
          'rippen',
          'spotify',
          'streaming',
          'apple music',
          'amazon music',
          'deezer',
          'audible',
          'hörbuch kaufen',
          'kaufen',
          'gekauft',
          'download',
          'mp3-download',
          'kopierschutz',
          'drm',
          'abo',
        ],
        blocks: [
          {
            kind: 'list',
            items: [
              ...(__DESKTOP_BUILD__
                ? [
                    '**CDs:** CD einlegen und unter [Titel hinzufügen](#/hinzufuegen) „Von einer CD …“ wählen. Album, Titel und Cover kommen von MusicBrainz, wenn die CD dort bekannt ist, sonst lässt sich der Name eintippen. Das Einlesen dauert einige Minuten und läuft weiter, wenn der Dialog zu ist. Danach geht das Laufwerk auf. Bei Hörspielen mit mehreren CDs kann gleich die nächste hinein, alle kommen in denselben Ordner.',
                    '**Kratzer:** Nicht lesbare Stellen werden mehrmals versucht und sonst still. Welche Titel es trifft, steht danach da. Ein Titel mit mehr Lücken als Ton kommt nicht mit. Oft hilft es, die CD mit einem weichen Tuch von innen nach außen abzuwischen.',
                    '**Kopierschutz:** Die meisten Musik-CDs haben keinen und dürfen privat kopiert werden. Die App umgeht keinen Kopierschutz.',
                  ]
                : [
                    '**CDs:** Die CD mit dem Windows Media Player, der App „Musik“ am Mac oder unter Linux zum Beispiel mit Asunder als MP3 auf den Computer kopieren und den Ordner auf [Titel hinzufügen](#/hinzufuegen) ziehen. Eine eigene CD ohne Kopierschutz darf privat kopiert werden.',
                  ]),
              '**Gekaufte Downloads:** Was als „MP3-Download“ oder „DRM-frei“ verkauft wird, geht ohne Weiteres.',
              '**Streaming:** Spotify, Apple Music, Amazon Music und Deezer sind kopiergeschützt, auch was für unterwegs gespeichert ist.',
              '**Audible und andere Hörbuch-Abos:** kopiergeschützt, die App kann sie nicht öffnen. Besser als Download ohne Kopierschutz oder auf CD kaufen.',
            ],
          },
          ...(__SOURCES_ENABLED__
            ? [{ kind: 'p' as const, text: 'Kostenlose Hörspiele, Hörbücher und Lieder, legal zum Herunterladen: [Entdecken](#/entdecken).' }]
            : []),
        ],
      },
      ...(__SOURCES_ENABLED__
        ? [
            {
              ...SOURCES_HELP,
              summary: 'Kostenlose Hörspiele, Hörbücher und Lieder, legal zum Laden, und wie sie auf die Box kommen.',
              blocks: foldSources(sourcesHelpBlocks(CAN_REPORT)),
            },
          ]
        : []),
      {
        id: 'dateiformate',
        title: 'Welche Dateien gehen?',
        summary: 'Fast alle. Die App wandelt um, nummeriert und prüft.',
        keywords: ['mp3', 'm4a', 'm4b', 'aac', 'flac', 'ogg', 'opus', 'sprachnachricht', 'whatsapp', 'wma', 'wav', 'umwandeln', 'konvertieren', 'bitrate', 'kbit', 'qualität', 'audible', 'kopierschutz', 'drm', 'beschädigt', 'kaputt', 'zusammengesetzt', 'zusammengefügt'],
        blocks: [
          {
            kind: 'p',
            text: 'MP3 bleibt, wie es ist. M4A, M4B, AAC, FLAC, OGG, WAV, Sprachnachrichten (OPUS) und andere werden in MP3 umgewandelt. WMA und kopiergeschützte Dateien, etwa von Audible, gehen nicht. Was nicht geht, steht vor dem Übertragen da.',
          },
          {
            kind: 'p',
            text: 'Beim Hinzufügen wird geprüft, ob eine MP3-Datei kaputte Stellen hat oder aus mehreren Dateien zusammengesetzt ist. Dann wird sie neu erstellt, sonst bleibt die Box dort hängen. Nicht jeder Schaden fällt so auf. Hängt die Box weiter am selben Titel: [Spielt nur den ersten Titel, hängt oder springt](#/hilfe/box-spielt-nicht-richtig).',
          },
          {
            kind: 'bild',
            art: 'sd-ordner',
            caption: 'So legt die App die SD-Karte an: Ordner 01 bis 99 mit 001.mp3, 002.mp3 …, dazu mp3 und advert für die Ansagen. Namen wie „02 Bibi“ findet die Box nicht.',
          },
          { kind: 'p', text: 'Nummern und Ordner vergibt die App. Auf der SD-Karte nichts von Hand ändern.' },
          { kind: 'mehr', title: 'Die Reihenfolge der Titel', id: 'reihenfolge', keywords: ['sortieren', 'reihenfolge', 'tracknummer', 'umsortieren', 'nummer'] },
          {
            kind: 'p',
            text: 'Die Box spielt nach Nummer. Sortiert wird nach CD, dann nach der Titelnummer in der Datei, sonst nach dem Namen, so wie Menschen zählen: „Kapitel 2“ vor „Kapitel 10“. Später lassen sich Titel auf der Seite des Ordners mit „Nach oben“ und „Nach unten“ verschieben; die neue Reihenfolge gilt nach „Speichern“. Spielt die Box falsche Titel: [Falscher Titel oder falsche Reihenfolge](#/hilfe/falsche-titel).',
          },
          {
            kind: 'mehr',
            title: 'Titel zuschneiden',
            id: 'anfang-abschneiden',
            keywords: ['zuschneiden', 'abschneiden', 'kürzen', 'trimmen', 'schneiden', 'intro', 'vorspann', 'abspann', 'titelmusik', 'titellied', 'ansage', 'stück herausschneiden', 'werbung', 'wellenform'],
          },
          {
            kind: 'p',
            text: 'Im Menü „…“ eines Titels „Zuschneiden …“ wählen. Die Griffe am Anfang und am Ende des Wellenbilds lassen sich ziehen, sie rasten in Pausen ein. Ein Klick ins Bild setzt die Abspielmarke, die Leertaste spielt den Titel so, wie er danach klingt. „Anfang hier“ und „Ende hier“ schneiden an der Marke. Strg und Mausrad oder die Lupen vergrößern.',
          },
          {
            kind: 'p',
            text: '„Stück herausschneiden“ nimmt an der Marke etwas aus der Mitte heraus, zum Beispiel eine Ansage. Strg+Z holt jeden Schritt zurück. Erst „Speichern“ schneidet die Datei. „Bei allen Titeln des Ordners gleich“ schneidet vorne und hinten bei allen Titeln gleich viel ab, etwa die Titelmusik vor jeder Folge.',
          },
          {
            kind: 'p',
            text: 'MP3-Dateien werden ohne Umwandeln geschnitten, am Ton ändert sich nichts. Das Original bleibt 30 Tage auf diesem Gerät: Nach dem Schneiden steht in der Meldung „Rückgängig“, und „Zuschneiden …“ bietet „Original zurückholen“ an.',
          },
          { kind: 'mehr', title: 'Grenzen der Box', id: 'grenzen', keywords: ['99', '255', 'maximal', 'höchstens', 'zu viele', 'voll', 'unterordner', 'limit'] },
          {
            kind: 'list',
            items: [
              '**99 Ordner**, dazu die Ordner „mp3“ und „advert“ mit den Ansagen der Box. Sind alle belegt: eine Reihe in einen Ordner packen (weiter unten), einen löschen oder Titel anhängen.',
              '**255 Titel pro Ordner.** Ein größeres Album wird verteilt.',
              '**Keine Unterordner.**',
              '**Ein gelöschter Ordner** behält seine Nummer frei. Kommt dort ein neues Album hinein, spielen die alten Karten das neue Album. Weglegen oder neu einrichten.',
              '**Mehr als 99 Hörbücher?** Ab TonUINO TNG 3.3.3 passen mehrere in einen Ordner, mit Karten „Hörbuch von-bis“. Die Box merkt sich pro Ordner aber nur eine Stelle.',
            ],
          },
          {
            kind: 'mehr',
            title: 'Eine Reihe in einen Ordner packen',
            id: 'reihe-packen',
            keywords: ['99', 'reihe', 'ordner voll', 'alle ordner belegt', 'mehr als 99', 'packen', 'zusammenpacken', 'serie', 'folgen', 'die drei fragezeichen', 'nummern frei', 'platz auf der karte'],
          },
          {
            kind: 'p',
            text: 'Liegt eine Reihe wie „Die drei ???“ in vielen Ordnern, braucht jede Folge eine der 99 Nummern. In [Meine Box](#/) im Menü „Mehr zur Box“ steht dafür „Reihe in einen Ordner packen …“: Ordner ankreuzen, „In einen Ordner packen“.',
          },
          {
            kind: 'p',
            text: 'Alle Folgen kommen in den Ordner mit der kleinsten Nummer, in der Reihenfolge der Nummern. Die anderen Nummern werden frei, kein anderer Ordner bekommt eine neue Nummer. Bei mehr als 255 Titeln kommt die Reihe auf so wenige Ordner wie nötig. Erst wird kopiert und jede Kopie geprüft, ein alter Ordner wird erst danach gelöscht. Titel, Cover und Sticker der Folgen bleiben.',
          },
          {
            kind: 'p',
            text: 'Danach spielen die alten Karten der Reihe nicht mehr das Richtige, denn die Box findet einen Ordner nur über seine Nummer. Jede Folge bekommt eine eigene Karte „von Titel … bis …“, ein Knopf führt zu „Karte einrichten“ mit genau diesen Karten. Auf dem Sticker einer Folge stehen Ordner und Titel, zum Beispiel „02 · 19–36“. Kommen beim Hinzufügen mehrere Alben einer Reihe, gibt es dort das Angebot, sie gleich als Folgen in einen Ordner zu legen.',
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
            text: 'Steht nur „Titel 1, Titel 2 …“ da, fehlen die Namen in den Dateien. „Suchen“ über der Liste holt sie bei iTunes und MusicBrainz und erkennt die Titel am Klang, wenn dort kein passendes Album steht. Solche und erratene Namen stehen als „automatisch erkannt“ da, ein Klick ändert sie. Fremde Zusätze im Namen fallen von selbst weg.',
          },
          {
            kind: 'p',
            text: 'Titel, Interpret, Album und Nummer in den MP3-Dateien: auf der Seite des Ordners „Titel-Infos bearbeiten“, für einen Titel oder für alle auf einmal, Seltenes wie Jahr und Genre unter „Mehr“. Vorschläge stehen als „automatisch erkannt“ da. Dateinamen und Nummern auf der SD-Karte bleiben, wie sie sind.',
          },
          { kind: 'mehr', title: 'Qualität beim Umwandeln' },
          {
            kind: 'p',
            text: `Wie viele Daten pro Sekunde umgewandelte Dateien bekommen, steht unter ${SETTINGS}. Für Sprache reichen 96\u00a0kbit/s, für Lieder 128\u00a0kbit/s oder mehr. Eine Stunde braucht mit 128\u00a0kbit/s etwa 58\u00a0MB.`,
          },
        ],
      },
      {
        // Forum 14920: why long tracks are a problem on the box and how families split them.
        id: 'lange-dateien',
        title: 'Lange Hörbücher teilen',
        summary: 'Die Box merkt sich nur den Titel, nicht die Minute. Darum werden lange Dateien geteilt.',
        forum: 14920,
        keywords: ['teilen', 'schneiden', 'kapitel', 'sprechpausen', 'weiterhören', 'fortsetzen', 'm4b', 'aufteilen', 'spulen', 'cue', 'cue-datei', 'album in einer datei'],
        blocks: [
          {
            kind: 'p',
            text: 'Bei einer Datei mit drei Stunden fängt die Box sonst immer wieder vorn an. Darum werden Dateien über 20\u00a0Minuten geteilt: **an den Kapiteln**, wenn die Datei welche hat, oder **an Sprechpausen**, damit kein Wort zerschnitten wird. Oder „Nicht teilen“.',
          },
          {
            kind: 'p',
            text: `Die Länge der Teile, 3 bis 30\u00a0Minuten, gilt je Album, den Startwert gibt es unter ${SETTINGS}. Für Hörbücher in Teilen passt die Wiedergabeart „Hörbuch“.`,
          },
        ],
      },
      {
        id: 'lautstaerke',
        title: 'Gleiche Lautstärke für alle Alben',
        summary: 'Alle Alben gleich laut, ohne Schreck beim nächsten.',
        keywords: ['leise', 'laut', 'normalisieren', 'mp3gain', 'pegel', 'lautheit', 'übersteuern', 'leiser geblieben', 'alles gleich laut', 'lautstärke angleichen', 'schon auf der karte', 'kleiner machen', 'platz sparen', 'mono', 'einschlafen', 'schlafmusik', 'abends', 'ordner leiser', 'ordner lauter', 'zu laut zum einschlafen', 'mehrere ordner', 'alle ordner', 'viele ordner'],
        blocks: [
          {
            kind: 'p',
            text: '„Gleiche Lautstärke“ misst beim Hinzufügen, wie laut ein Album ist, und bringt alle Alben auf einen Wert. Leise Stellen im Album bleiben leise. Liegen Lieder aus verschiedenen Alben in einem Ordner, kommt jedes für sich auf den Wert. Nichts wird so laut, dass es übersteuert.',
          },
          {
            kind: 'p',
            text: 'Titel, die schon auf der SD-Karte sind: in [Meine Box](#/) den Ordner öffnen und unter „Ton“ „Lautstärke anpassen“ wählen. MP3-Dateien ändern sich dabei ohne Qualitätsverlust. Dort gibt es auch „Kleiner machen“: Die Titel werden in Mono oder mit weniger Qualität neu umgewandelt, damit mehr auf die SD-Karte passt.',
          },
          {
            kind: 'p',
            text: '**Mehrere Ordner auf einmal:** in „Meine Box“ mit gedrückter Strg-Taste anklicken, dann „Lautstärke anpassen …“. Das lässt sich anhalten.',
          },
          {
            kind: 'p',
            text: '**Ein Ordner mit Absicht leiser oder lauter,** etwa Lieder zum Einschlafen: unter „Lautstärke anpassen“ „Leiser für die Nacht“, „Etwas leiser“, „Wie die anderen“ oder „Etwas lauter“. Mit dem Feld „Genauer“ lässt sich der Wert in dB einstellen. Das gilt für den Ordner: Später hinzugefügte Titel bekommen dieselbe Lautstärke, und beim nächsten Angleichen bleibt er so. Auf der Seite des Ordners steht dann „leiser gestellt“ oder „lauter gestellt“ dabei. Lauter geht nur so weit, dass nichts übersteuert. Ändern geht nur, wenn die SD-Karte steckt.',
          },
          { kind: 'p', text: `„Gleiche Lautstärke“ gibt es unter ${SETTINGS}. Wie laut die Box höchstens wird, ist eine Einstellung der Box: [Box einstellen](#/hilfe/box-einstellen).` },
          { kind: 'mehr', title: 'Leise Alben mit lauten Stellen' },
          {
            kind: 'p',
            text: `Ein leises Album mit einzelnen lauten Stellen wird nur so weit angehoben, dass diese nicht übersteuern. „Leise MP3s lauter machen“ unter ${SETTINGS} hebt so ein Album trotzdem an und dämpft die lauten Stellen etwas. Das geht meist ohne Umwandeln, nur sehr leise Alben werden neu umgewandelt. Ist der Schalter aus, steht da, welches Album leiser geblieben ist.`,
          },
          { kind: 'mehr', title: 'Dateien, die schon kratzen', id: 'uebersteuert', keywords: ['schon übersteuert', 'übersteuerte datei', 'kratzt am pc', 'clipping', 'abgeschnittene spitzen'] },
          {
            kind: 'p',
            text: 'Manche Dateien wurden schon zu laut gespeichert, oft bei Downloads. Die lautesten Stellen sind dann abgeschnitten. Das kratzt auf jedem Gerät, auch am PC, und leiser machen hilft dagegen nicht. Besser wird es nur mit einer besseren Quelle, zum Beispiel der CD. Bei WAV- und FLAC-Dateien fällt das beim Hinzufügen auf und steht nach dem Übertragen da. Bei MP3 und anderen Download-Formaten ist es nicht sicher zu erkennen: Kratzt die Datei schon am PC, liegt es an ihr.',
          },
          {
            kind: 'p',
            text: 'Was die App umwandelt, übersteuert nicht: Die Spitzen bleiben so weit unter der Grenze, dass auch die Box beim Abspielen nichts abschneidet.',
          },
        ],
      },
      {
        id: 'cover',
        title: 'Cover: die Bilder zu den Ordnern',
        summary: 'Woher die Bilder für Meine Box und die Sticker kommen, auch für viele Ordner auf einmal.',
        keywords: ['bild', 'bilder', 'albumcover', 'itunes', 'musicbrainz', 'suchen', 'foto', 'kassette', 'kassettencover', 'mc', 'hochformat'],
        blocks: [
          {
            kind: 'list',
            items: [
              '**Aus den Dateien:** Viele MP3s enthalten ihr Cover, auch cover.jpg im selben Ordner zählt.',
              '**Im Internet suchen:** „Cover auswählen“ auf der Seite eines Ordners sucht nach dem Namen.',
              '**Eigenes Bild:** ein Foto oder ein gemaltes Bild, am besten quadratisch.',
            ],
          },
          { kind: 'note', tone: 'neutral', text: 'Cover sind geschützt: nur für eigene Karten, nicht zum Weitergeben.' },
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
              'In [Meine Box](#/) im Menü „Mehr zur Box“ „Fehlende Cover suchen …“ oder in [Sticker drucken](#/sticker) „Cover suchen …“, dann „Suche starten“.',
              'Gute Treffer sind schon angehakt. Bei „Unsicher“ selbst entscheiden oder „Eigenes Bild …“ nehmen.',
              '„Ausgewählte übernehmen“. Erst dann kommen die Bilder auf die SD-Karte.',
            ],
          },
          {
            kind: 'p',
            text: 'Die Bilder kommen von iTunes (Apple), von Deezer und von MusicBrainz mit dem Cover Art Archive. Namen wie „Ordner 05“ werden nicht gesucht, dafür braucht der Ordner einen genauen Namen.',
          },
          {
            kind: 'p',
            text: 'Fehlt einem Ordner das Cover, kommt es auch von selbst, wenn die SD-Karte steckt: zuerst aus den Dateien im Ordner, dann aus dem Internet, wenn der Name ein Werk genau nennt. Sichere Treffer kommen gleich auf die SD-Karte, unsichere warten unter „Cover suchen“. Ein vorhandenes Cover wird nie ersetzt, ein entferntes nicht wieder geholt.',
          },
          // Forum 2109, 5972 (pictoselector): ARASAAC pictograms are CC BY-NC-SA 4.0, author Sergio Palao, owner the Government of Aragón.
          { kind: 'mehr', title: 'Freie Piktogramme für Bildkarten', id: 'piktogramme', keywords: ['piktogramme', 'arasaac', 'pictoselector', 'symbole', 'wortkarten', 'bildkarten', 'kita', 'ohne cover', 'lizenz'] },
          {
            kind: 'p',
            text: 'Für Wortkarten, eigene Aufnahmen oder Karten ohne Cover passen einfache Bilder. Das Aussehen „Bildkarte“ malt selbst ein Bild, das zum Namen passt: einen Mond zu „Gute Nacht“, ein Stoppschild zu „Stopptanz“, eine Torte zu „Geburtstag“. Passt das Bild nicht oder gibt es zu einem Namen keins: Sticker anklicken, unter „Bild der Bildkarte“ mit „Piktogramm suchen“ ein Piktogramm von [ARASAAC](https://arasaac.org) suchen, einer freien Sammlung mit vielen Tausend Bildern. Gesucht wird auf Deutsch, am besten mit einem einfachen Wort wie „Katze“ oder „schlafen“. Das gewählte Bild bleibt auf diesem Gerät. Das geht auch mit einer gemerkten Box ohne SD-Karte.',
          },
          {
            kind: 'p',
            text: 'Auf die Karte kommt das Piktogramm so, wie ARASAAC es zeichnet, auf einer weißen Fläche. Darunter steht klein die Quelle: „Piktogramm: Sergio Palao, ARASAAC (arasaac.org), CC BY-NC-SA“. Mit Rückseiten steht sie dort. Auf einem anderen Computer erscheint wieder das gemalte Bild, bis das Piktogramm dort noch einmal gewählt wird.',
          },
          {
            kind: 'note',
            tone: 'neutral',
            text: 'Die Piktogramme von ARASAAC gehören der Regierung von Aragón, gezeichnet hat sie Sergio Palao. Sie stehen unter der Lizenz CC BY-NC-SA 4.0: für eigene Karten erlaubt, Verkauf nicht, die Quelle bleibt auf der Karte stehen. Veränderte Bilder dürfen nur unter derselben Lizenz weitergegeben werden, deshalb färbt die App sie nicht um. Bilder aus anderen Sammlungen, etwa aus dem Programm [Pictoselector](https://www.pictoselector.eu/de), kommen auf der Seite eines Ordners unter „Cover auswählen“ mit „Eigenes Bild …“ dazu. Sie haben eigene Regeln.',
          },
        ],
      },
      {
        // Forum 6249: the SD Card Formatter and its "Overwrite format".
        id: 'sd-karte-geht-nicht',
        title: 'Die SD-Karte wird nicht erkannt',
        summary: 'Der Computer oder die Box findet die SD-Karte nicht, oder eine neue SD-Karte kommt in die Box.',
        forum: 6249,
        keywords: ['raspberry', 'partition', 'fat32', 'formatieren', '32 gb', '64 gb', 'exfat', 'ntfs', 'sd card formatter', 'schreibgeschützt', 'größe'],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**Am Computer:** das Laufwerk der SD-Karte selbst wählen, nicht einen Ordner darauf. Bei „Zugriff erlauben“: anklicken.',
              '**Schreibgeschützt:** [Schreiben auf die SD-Karte klappt nicht](#/hilfe/sd-karte-schreibrechte).',
              '**In der Box: das Format.** Der MP3-Player liest nur [[FAT32]], sicher bis 32\u00a0GB. Die Desktop-App zeigt Format und Größe.',
              '**Falsches Format:** [SD-Karte neu aufbauen](#/hilfe/karte-neu-aufbauen): sichern, formatieren, zurückspielen. Alle Ordner behalten ihre Nummer.',
              '**Die SD-Karte war vorher in einem Raspberry Pi:** Dann hat sie oft mehrere Bereiche (Partitionen), und die Box findet vielleicht keine Titel. Abhilfe: die ganze SD-Karte mit dem „SD Card Formatter“ formatieren, nicht nur einen Bereich. Dabei wird sie leer.',
              '**Liest die Box die SD-Karte?** Das zeigt das [Box-Logbuch](#/werkstatt/logbuch). Sonst ist vielleicht der Kartenhalter locker: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).',
            ],
          },
          {
            kind: 'note',
            tone: 'warning',
            text: 'Formatieren mit dem kostenlosen „SD Card Formatter“, bei Ärger mit „Overwrite format“. SD-Karten über 32\u00a0GB macht er aber immer exFAT, und das liest die Box nicht. Also höchstens 32\u00a0GB, das reicht für Hunderte Stunden.',
          },
          { kind: 'mehr', title: 'Format der SD-Karte nachschauen', id: 'format-nachschauen', keywords: ['dateisystem', 'format nachschauen', 'exfat', 'ntfs', 'eigenschaften'] },
          {
            kind: 'checks',
            items: [
              '**Windows:** Im Explorer mit Rechtsklick auf die SD-Karte und „Eigenschaften“. Dort steht es bei „Dateisystem“.',
              '**Mac:** Im Finder mit Rechtsklick auf die SD-Karte und „Informationen“. Dort steht es bei „Format“.',
              '**Linux:** Im Programm „Laufwerke“ die SD-Karte anklicken.',
              '**Chromebook und Handy:** Dort ist es nicht zu sehen, nur an einem Windows-PC oder Mac.',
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
              'Leere microSD-Karte einer bekannten Marke nehmen, 8 bis 32\u00a0GB. Ersetzt sie eine alte: [Auf eine neue SD-Karte umziehen](#/werkstatt/umziehen) oder [Sicherung zurückspielen](#/werkstatt/zurueckspielen), beides in der Werkstatt unter „Sichern und umziehen“. Wie das geht: [Die SD-Karte komplett neu aufbauen](#/hilfe/karte-neu-aufbauen).',
              'Sonst einstecken und der Box einen Namen geben. Danach die [[Systemansagen]] aufspielen.',
              '[Titel hinzufügen](#/hilfe/album-hinzufuegen).',
            ],
          },
          { kind: 'mehr', title: 'Eine größere SD-Karte trotzdem probieren' },
          {
            kind: 'p',
            text: 'Am Mac im Festplattendienstprogramm „MS-DOS (FAT)“ wählen, unter Linux in „Laufwerke“ den Typ „FAT“. Windows bietet bei großen SD-Karten kein FAT32 an. Die Web-App sieht das Format nicht und rät nur. Zeigt der Computer FAT32: Warnung mit „Ist FAT32“ ausblenden.',
          },
        ],
      },
      {
        // Forum 13633: new folders were not played until the card was set up again.
        id: 'karte-neu-aufbauen',
        title: 'Die SD-Karte komplett neu aufbauen',
        summary: 'Die Box findet Titel nicht, obwohl alles richtig aussieht: sichern, formatieren, zurückspielen.',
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
              '[SD-Karte neu aufbauen](#/werkstatt/neu-aufbauen) in der Werkstatt unter „Sichern und umziehen“. Das geht in Chrome, Edge und der Desktop-App.',
              '**Sichern:** Ordner auf dem Computer wählen. Alles, was die Box abspielt, wird kopiert und jede Datei geprüft.',
              '**Formatieren:** von Hand, nach der Anleitung dort. Am gründlichsten mit dem „SD Card Formatter“ und „Overwrite format“.',
              '**Zurückspielen:** SD-Karte wieder einstecken. Die App prüft, ob sie leer ist, in der Desktop-App auch, ob sie mit FAT32 formatiert ist. Dann kommt alles der Reihe nach zurück.',
            ],
          },
          {
            kind: 'note',
            tone: 'warning',
            text: 'Die Sicherung bleibt auf dem Computer, bis die Box wieder spielt. Zu früh geschlossen? Leere SD-Karte einstecken, dann [Sicherung zurückspielen](#/werkstatt/zurueckspielen). Für eine neue SD-Karte: [Auf eine neue SD-Karte umziehen](#/werkstatt/umziehen).',
          },
          { kind: 'mehr', title: 'In Firefox und Safari' },
          {
            kind: 'p',
            text: 'Beim Paket „SD-Karte komplett neu aufbauen“ wählen. Paket herunterladen und mit „Paket prüfen“ prüfen lassen. Erst dann mit FAT32 formatieren und das Paket auf die SD-Karte bringen. Das Paket ist danach eine gute Sicherung.',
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
            text: 'Es gibt Programme, die die Reihenfolge auf der SD-Karte ordnen, ohne sie zu formatieren: FAT Sorter für Windows und [fatsort](https://fatsort.sourceforge.io/) für Linux und Mac. fatsort wird als Befehl eingetippt, die SD-Karte darf dabei nicht geöffnet sein. Beide ändern direkt das Inhaltsverzeichnis der SD-Karte. Geht dabei etwas schief, sind Dateien weg. Deshalb vorher sichern. Der Weg oben mit Sichern und Formatieren ist sicherer.',
          },
        ],
      },
      {
        // The Paket dialog, the guide and Werkstatt > Paket auf die SD-Karte bringen (src/features/box, src/features/workshop).
        id: 'paket',
        title: 'Ein Paket auf die SD-Karte bringen',
        summary: 'Nur für Firefox und Safari: So kommt alles Neue als ZIP-Datei auf die SD-Karte.',
        packageOnly: true,
        keywords: ['zip', 'entpacken', 'herunterladen', 'download', 'firefox', 'safari', 'karte prüfen', 'terminal', 'paket prüfen'],
        blocks: [
          { kind: 'p', text: 'Firefox und Safari dürfen nicht auf die SD-Karte schreiben. Darum kommt alles Neue in ein Paket, eine ZIP-Datei, zum Entpacken auf die SD-Karte.' },
          {
            kind: 'steps',
            items: [
              'In [Meine Box](#/) „Paket herunterladen“. Meist reicht „Nur die Änderungen“.',
              'Der Anleitung für den Computer folgen. Dort steht auch, welcher alte Ordner vorher gelöscht wird.',
              '„SD-Karte prüfen“ und die SD-Karte noch einmal wählen. Bis dahin wartet das Paket. Prüfen geht auch später: [Paket auf die SD-Karte bringen](#/werkstatt/paket) in der Werkstatt unter „Sichern und umziehen“.',
            ],
          },
          {
            kind: 'note',
            tone: 'warning',
            text: 'Safari packt ZIP-Dateien von selbst aus. Vorher unter Safari > Einstellungen > Allgemein den Haken bei „Sichere Dateien nach dem Laden öffnen“ entfernen.',
          },
          { kind: 'mehr', title: 'Warum das Terminal auf dem Mac?' },
          {
            kind: 'p',
            text: 'Der Finder legt zu jeder Datei eine versteckte „._“-Datei an. Die Box zählt sie als Titel mit und spielt die falschen. Der Befehl aus der Anleitung entpackt ohne sie.',
          },
        ],
      },
      {
        id: 'sd-karte-herausnehmen',
        title: 'SD-Karte herausnehmen',
        summary: 'Die SD-Karte steckt im MP3-Player in der Box. Über das USB-Kabel der Box kommt der Computer nicht an sie heran.',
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
          { kind: 'bild', art: 'sd-herausnehmen', caption: 'Box aufschrauben und die SD-Karte gerade aus dem Schlitz am MP3-Player ziehen, nicht hebeln.' },
          {
            kind: 'steps',
            items: [
              'Box anhalten, ausschalten und aufschrauben.',
              'SD-Karte gerade herausziehen. Nicht hebeln: Der Schlitz bricht leicht ab.',
              'Fertig am Computer: SD-Karte auswerfen und genauso gerade zurückstecken.',
            ],
          },
          { kind: 'p', text: 'Der USB-Anschluss der Box ist für Firmware und das [Box-Logbuch](#/werkstatt/logbuch), nicht für die SD-Karte.' },
          {
            kind: 'bild',
            art: 'weg-der-karte',
            caption: 'Die SD-Karte steckt innen am MP3-Player, nicht in einem Schlitz außen an der Box. Je nach Box kommt der Deckel oder die Rückwand ab.',
          },
          { kind: 'mehr', title: 'Die SD-Karte sicher herausnehmen', id: 'sicher-entfernen', keywords: ['auswerfen', 'herausziehen', 'entfernen', 'sicher entfernen', 'fseventsd', 'spotlight', 'trashes', 'mac', 'versteckte ordner'] },
          {
            kind: 'p',
            text: 'Nie herausziehen, solange geschrieben wird. In der Desktop-App „Auswerfen“. In der Web-App das Auswerfen-Symbol des Computers, unter Windows „Hardware sicher entfernen“.',
          },
          {
            kind: 'p',
            text: 'Ein Mac legt versteckte Ordner auf die SD-Karte (.fseventsd, .Spotlight-V100, .Trashes) und neben jede kopierte Datei eine „._“-Datei. Die Box zählt die „._“-Dateien in ihren Ordnern als Titel mit. Die Desktop-App räumt das alles direkt vor dem Auswerfen weg und schaut danach nach, ob es wirklich weg ist. Beim nächsten Einstecken legt der Mac die Ordner wieder an, das stört die Box nicht.',
          },
          {
            kind: 'command',
            text: 'In der Web-App am Mac diesen Befehl vor dem Auswerfen eingeben, TONUINO durch den Namen der SD-Karte ersetzen:',
            command: "cd /Volumes/TONUINO && rm -rf .fseventsd .Spotlight-V100 .Trashes ._.fseventsd ._.Spotlight-V100 ._.Trashes; find /Volumes/TONUINO -name '._*' -delete; cd ~",
          },
        ],
      },
      {
        // The notice: src/features/box/writeAccess.ts ('read-only-system'); the cause: src-tauri/src/volumes.rs (block_read_only).
        id: 'sd-karte-pruefen',
        title: 'Die SD-Karte ist plötzlich schreibgeschützt oder die Cover sind weg',
        summary: 'Die Verbindung zur SD-Karte ist beim Schreiben abgebrochen. Seitdem gibt der Computer sie nur zum Lesen frei, oder Cover und Namen sind nicht mehr lesbar.',
        keywords: ['schreibgeschützt', 'nur lesen', 'verbindung verloren', 'abgebrochen', 'reparieren', 'fsck', 'chkdsk', 'laufwerke', 'cover weg', 'dateisystem', 'nicht lesen', 'fsck0000.rec', 'found.000'],
        blocks: [
          {
            kind: 'p',
            text: 'Fällt der SD-Kartenleser beim Schreiben ab, kann auf der SD-Karte etwas durcheinandergeraten. Linux merkt das und gibt sie zur Sicherheit nur noch zum Lesen frei. Am Schalter liegt es dann nicht, und neu einstecken hilft nicht. Die Titel sind meist heil. Bis die SD-Karte geprüft ist, speichert die App nichts auf ihr.',
          },
          {
            kind: 'steps',
            items: [
              'SD-Karte auswerfen und herausziehen.',
              'Unter Linux: Programm „Laufwerke“ öffnen, SD-Karte wählen, Partition anklicken, im Zahnrad-Menü „Dateisystem überprüfen“, danach „Dateisystem reparieren“.',
              'Unter Windows: SD-Karte einstecken. Bietet Windows Prüfen und Reparieren an: bestätigen. Sonst Rechtsklick auf die SD-Karte › Eigenschaften › Tools › Prüfen.',
              'Am Mac: Festplattendienstprogramm › SD-Karte wählen › Erste Hilfe.',
              'Nichts löschen, was die Prüfung auf der SD-Karte ablegt: Dateien wie FSCK0000.REC (Linux) oder einen Ordner FOUND.000 (Windows). Darin stecken oft die alten Cover.',
              'SD-Karte wieder einstecken. Fehlen danach Cover oder Namen: aus der letzten „TonUINO-Sicherung“ die Dateien tonuino-studio.json und tonuino-studio-covers.zip zurück auf die SD-Karte kopieren. Ohne Sicherung hilft das Forum: Aus den Fundstücken lassen sich die Cover meist zurückholen.',
            ],
          },
          { kind: 'p', text: 'Damit es nicht wieder passiert: SD-Kartenleser direkt am Computer einstecken, nicht an einem Verteiler, und beim Schreiben nicht anfassen.' },
        ],
      },
      {
        // The notice and the button: src/features/box/writeAccess.ts; the remount: src-tauri/src/volumes.rs (volume_fix_access).
        id: 'sd-karte-schreibrechte',
        title: 'Schreiben auf die SD-Karte klappt nicht',
        summary: 'Die SD-Karte ist zu sehen, aber Löschen, Titel hinzufügen oder ein neuer Ordner klappen nicht.',
        keywords: ['alles wie vorher', 'änderungen weg', 'adapter', 'schreiben', 'Rechte', 'Berechtigung', 'Schreibschutz', 'Ordner anlegen', 'Schreibrechte', 'darf nicht schreiben', 'nur lesen', 'löschen geht nicht', 'root', 'Linux'],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**Schreibschutz-Schalter:** Steht der kleine Schalter an der Seite der SD-Karte oder des Adapters unten: nach oben schieben.',
              '**Neu einstecken:** SD-Karte auswerfen, herausziehen, wieder einstecken.',
              '**Nach dem Einstecken ist alles wie vorher:** Dann nimmt der Adapter oder die SD-Karte still nichts mehr an. Erst einen anderen Adapter oder Kartenleser probieren, dann eine andere SD-Karte. So eine SD-Karte ist am Ende: [Auf eine neue SD-Karte umziehen](#/werkstatt/umziehen).',
              '**Unter Linux:** Gehört die SD-Karte einem anderen Konto, oft „root“, hilft in der Desktop-App der Knopf **Schreibrechte holen** in [Meine Box](#/). Der Computer fragt vielleicht nach dem Passwort.',
            ],
          },
          { kind: 'bild', art: 'schreibschutz', caption: 'Der kleine Schalter an der Seite: oben beschreibbar, unten geschützt.' },
          { kind: 'mehr', title: 'Unter Linux kommt es immer wieder' },
          {
            kind: 'p',
            text: 'Dann hat die SD-Karte einen festen Eintrag im System. In „Laufwerke“ bei der SD-Karte „Einhängeoptionen bearbeiten“ öffnen und „Vorgaben der Benutzersitzung“ wieder einschalten.',
          },
        ],
      },
    ],
  },
  {
    id: 'karten',
    title: 'Karten und Sticker',
    art: 'kat-karten',
    summary: 'Karte einrichten, wie sie spielt, Spezialkarten, welche Karten kaufen und wie Sticker draufkommen.',
    keywords: ['rfid', 'nfc', 'karte', 'anlernen', 'programmieren', 'schreiben', 'karten beschreiben'],
    sections: [
      {
        id: 'vier-wege',
        title: 'Karte einrichten: welcher Weg?',
        summary: 'Die Wege zur fertigen Karte: was jeder braucht und wie er geht.',
        keywords: ['wege', 'methode', 'womit', 'aufgedruckte nummer', 'karte beschreiben', 'karten beschreiben', 'karte einrichten', 'qr-code', 'usb', 'vier wege'],
        blocks: [
          {
            kind: 'p',
            text: 'Eine Karte sagt der Box, welchen Ordner sie spielt und wie. In [Karte einrichten](#/karten) erst die Karten wählen, dann unter „Karte einrichten mit“ den Weg:',
          },
          {
            kind: 'list',
            items: [
              '**An der Box:** mit den Tasten der Box, Schritt für Schritt angezeigt. Kein Zubehör nötig, gut für ein paar Karten.',
              '**QR-Code fürs Handy:** Ein Android-Handy mit NFC und der App „TonUINO NFC Tools“ liest den Code und schreibt die Karten.',
              '**NFC-Leser am Computer:** Ein NFC-Leser am USB, z. B. der ACR122U, ist am schnellsten. Nur in der Desktop-App.',
              '**USB an die Box:** Die Box schreibt die Karte selbst, wenn ihre Firmware das kann. Mit Chrome, Edge, Firefox ab Version 151 oder der Desktop-App.',
              '**WLAN an die Box:** für Boxen mit ESP32 und TNG. Nur in der Desktop-App.',
            ],
          },
          { kind: 'foto', photo: 'karten-wege', caption: 'Die Wahl des Wegs in „Karte einrichten“. Eingekringelt: der gewählte Weg.' },
          {
            kind: 'p',
            text: 'Die Karte merkt sich die Nummer des Ordners, nicht die Titel: Neue Titel spielt sie mit. Eine aufgedruckte Nummer spielt keine Rolle.',
          },
          { kind: 'bild', art: 'karte-ordner', caption: 'Auf der Karte stehen nur die Nummer des Ordners und wie sie spielt. Kommt ein Titel in den Ordner dazu, spielt die Karte ihn mit.' },
          { kind: 'mehr', title: 'An der Box anlernen', id: 'an-der-box', keywords: ['tasten', 'admin-menü', 'admin', 'pin', 'rechenaufgabe', 'oh eine neue karte', 'sprachmenü', 'neu anlernen'] },
          {
            kind: 'steps',
            items: [
              '„An der Box“ wählen und eine leere Karte auflegen. Die Box sagt „Oh, eine neue Karte!“.',
              'Tasten wie angezeigt drücken: **Vor** und **Zurück** blättern, lang gedrückt um zehn. **Play/Pause** kurz bestätigt, lang bricht ab.',
              'Karte liegen lassen, bis die Box „OK“ sagt.',
            ],
          },
          { kind: 'foto', photo: 'an-der-box', caption: '„An der Box“ zeigt jeden Schritt: welche Taste, wie oft, und was die Box dann sagt.' },
          {
            kind: 'p',
            text: `Eine schon beschriebene Karte startet das Menü nicht. Dann Play/Pause, Vor und Zurück gedrückt halten, bis die Box spricht: das [[Admin-Menü]]. Bei TNG mit 5 Tasten geht auch Play/Pause, Lauter und Leiser. Ist es geschützt, unter ${SETTINGS} einstellen, womit. Die Anleitung stimmt, wenn die Firmware der Box richtig eingestellt ist.`,
          },
          { kind: 'bild', art: 'admin-tasten', caption: 'Ins Admin-Menü: Zurück, Play/Pause und Vor auf einmal drücken und halten, bis die Box spricht. Bei TNG mit 5 Tasten gehen auch Play/Pause, Lauter und Leiser.' },
          { kind: 'links', links: [forumButton(13923, 'Das Admin-Menü von TNG im Forum')] },
          { kind: 'mehr', title: 'QR-Code fürs Handy', id: 'handy', keywords: ['qr', 'qr-code', 'nfc tools', 'handy-app', 'f-droid'] },
          {
            kind: 'steps',
            items: [
              '„TonUINO NFC Tools“ auf einem Android-Handy mit NFC installieren. Die neueste Version gibt es bei F-Droid, bei Google Play nur eine ältere. iPhones können es nicht.',
              'Unter „Karte einrichten mit“ „QR-Code fürs Handy“ wählen. In der Handy-App „Liste eingeben“ und „QRCode einlesen“ antippen, den Code scannen.',
              '„Abarbeiten starten“ antippen und die Karten nacheinander ans Handy halten.',
            ],
          },
          {
            kind: 'bild',
            art: 'handy-karte',
            caption: 'Die Karte flach an der Rückseite des Handys. Die beste Stelle ist bei jedem Handy anders. Während des Schreibens nicht bewegen.',
          },
          {
            kind: 'list',
            items: [
              'Erst mit einer einzigen Karte probieren. Mit manchen Handys, etwa dem Xiaomi Mi 6, waren Karten nach dem Schreiben unbrauchbar.',
              'Manche Karten kann die Handy-App schreiben, aber nicht auslesen, etwa „Hörbuch von-bis“ oder die Admin-Karte. Liest sie so eine, stürzt sie ab. Dudelino nennt diese Karten über den Codes.',
              'Spezialkarten zeigt die Handy-App unter anderen Namen, „Feuer, Wasser, Luft“ etwa beim Bearbeiten als „Sperre“.',
              'Meldet sie „Die App kann auf diese Art NFC Tag nicht schreiben“ mit „SAK: 08“, kann das Handy keine MIFARE-Classic-Karten. Dann gehen nur NTAG-Karten oder ein anderer Weg.',
            ],
          },
          {
            kind: 'links',
            links: [
              { label: 'TonUINO NFC Tools bei F-Droid', href: 'https://f-droid.org/packages/de.mw136.tonuino/' },
              { label: 'TonUINO NFC Tools bei Google Play', href: 'https://play.google.com/store/apps/details?id=de.mw136.tonuino' },
            ],
          },
          { kind: 'mehr', title: 'Mit dem NFC-Leser (z. B. ACR122U)', id: 'kartenleser', keywords: ['acr122u', 'leser', 'nfc-leser', 'kartenleser', 'usb', 'pcscd', 'viele karten', 'karte prüfen', 'auslesen', 'karte löschen', 'löschen', 'nachmachen', 'kopieren', 'karte ändern', 'klack'] },
          {
            kind: 'p',
            text: 'Leser einstecken, unter „Karte einrichten mit“ „NFC-Leser am Computer“ wählen, dann „Karte einrichten“. Eine Karte nach der anderen auflegen. Ist eine fertig, kommt ein leises „Klack“, und sie wird zur Kontrolle wieder ausgelesen.',
          },
          {
            kind: 'list',
            items: [
              '**Schon beschrieben:** Vor dem Überschreiben kommt eine Frage, mit dem, was darauf steht. So wird keine Karte aus Versehen überschrieben. Das gilt auch für das NFC des Handys.',
              '**Karte lesen** zeigt, was auf der aufgelegten Karte steht. Darunter: „Nachmachen“ für eine zweite gleiche Karte, „Ändern\u00a0…“ zum Umschreiben.',
              '**Karte löschen:** „Karte löschen …“ beim NFC-Leser. Danach ist die Karte leer, und die Box sagt wieder „Oh, eine neue Karte!“.',
            ],
          },
          { kind: 'p', text: 'Unter Linux braucht der Leser etwas Einrichtung (gleich darunter).' },
          {
            kind: 'mehr',
            title: 'NFC-Leser unter Linux einrichten',
            id: 'nfc-linux',
            keywords: ['linux', 'ubuntu', 'debian', 'mint', 'pcscd', 'pcsc_scan', 'pcsc-tools', 'pn533', 'blacklist', 'sperren', 'treiber', 'libacsccid1', 'acr122u linux'],
          },
          {
            kind: 'p',
            text: 'Meist zeigt die Desktop-App selbst, was fehlt, mit dem passenden Befehl. Sonst diese Schritte, so lief es im Forum unter Ubuntu 24.04 und Debian.',
          },
          { kind: 'command', text: '1. Dienst für NFC-Leser, Treiber und Prüfwerkzeug installieren:', command: 'sudo apt install pcscd pcsc-tools libacsccid1' },
          { kind: 'command', text: '2. Linux-Treiber „pn533“ sperren. Er belegt sonst den Leser:', command: LINUX_NFC_BLACKLIST },
          { kind: 'command', text: '3. Computer neu starten, dann prüfen: Der Leser muss erscheinen, eine aufgelegte Karte auch. Beenden mit Strg+C.', command: 'pcsc_scan' },
          {
            kind: 'p',
            text: 'Fehlt „libacsccid1“ oder erscheint der Leser nicht: Linux-Treiber von der Seite des Herstellers ACS laden (acs.com.hk, Suche „ACR122U“), das Paket für die eigene Ubuntu-Version installieren, neu starten.',
          },
          { kind: 'command', text: 'Sperre zurücknehmen, etwa für andere NFC-Geräte. Danach neu starten:', command: 'sudo rm /etc/modprobe.d/blacklist-acr122u.conf' },
          {
            kind: 'mehr',
            title: 'Freie Ordnernummer, Zahlen und Bytes, TonUINO 2.0',
            id: 'mehr-karten',
            keywords: ['freie ordnernummer', 'ordnernummer', 'andere box', 'zahlen und bytes', 'bytes', 'hex', 'tonuino 2.0', '2.0', 'altes format', 'kartenformat'],
          },
          { kind: 'p', text: 'Das steht in [Viele Karten auf einmal](#/werkstatt/viele) im Menü „Mehr Karten“ (die drei Punkte). Eine freie Nummer geht auch in [Karte einrichten](#/karten) über „Andere Karte“:' },
          {
            kind: 'list',
            items: [
              '**Karte mit freier Nummer:** für einen Ordner von 1 bis 99, auch wenn er nicht auf dieser SD-Karte ist, etwa für eine zweite Box.',
              '**Zahlen und Bytes:** für Bastler. Jeder Wert, den die Karte speichert, zum Ansehen und Ändern. Falsche Werte versteht die Box nicht.',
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
        id: 'wiedergabearten',
        title: 'Wie eine Karte spielt',
        summary: 'Hörbuch, Album, Party und mehr, und was sich die Karte merkt und was die Box.',
        keywords: ['wiedergabearten', 'wiedergabeart', 'modus', 'modi', 'hörbuch', 'album', 'party', 'zufall', 'einzeltitel', 'von bis', 'quiz', 'memory', 'kapitel', 'spielt nur ein kapitel', 'zufällige folge'],
        blocks: [
          {
            kind: 'p',
            text: 'Wie die Karte eines Ordners spielt, steht auf seiner Seite unter „So spielt die Karte“. Vorgeschlagen wird für Hörbücher „Hörbuch“, für Alben „Album“, für Kinderlieder „Party“. So heißen sie auch im Menü der Box.',
          },
          { kind: 'modes' },
          // core/tonuino/chapters.ts; forum 1674, 3581, 5752.
          {
            kind: 'p',
            text: '„Hörspiel“ passt zu einem Ordner mit vielen ganzen Folgen: Die Box spielt eine davon, zufällig gewählt, und hört dann auf. Für eine Geschichte in Kapiteln passt „Hörbuch“.',
          },
          {
            kind: 'note',
            tone: 'info',
            text: `Quiz, Memory, Teekesselchen und andere Spiele erscheinen erst mit „Spiele und Spezialmodi zeigen“ unter ${SETTINGS}. Sie brauchen eine selbst gebaute Firmware: Die fertige TonUINO-Firmware und die aus der Werkstatt können sie nicht.`,
          },
          { kind: 'mehr', title: 'Was die Karte speichert und was die Box', id: 'was-die-karte-speichert', keywords: ['zweite box', 'andere box', 'oma', 'fortschritt', 'fortschritt weg', 'gemerkt', 'merkt sich'] },
          {
            kind: 'p',
            text: 'Auf der Karte stehen nur Ordner, Wiedergabeart und manchmal Titelnummern. Wo ein Hörbuch steht, Lautstärke und Kurzwahl merkt sich die Box. Eine zweite Box merkt sich alles für sich: [Mehrere Boxen](#/hilfe/mehrere-boxen). Nach dem Zurücksetzen weiß die Box nicht mehr, wo die Hörbücher standen.',
          },
          { kind: 'bild', art: 'karte-ordner', caption: 'Die Karte merkt sich die Nummer des Ordners und die Wiedergabeart, etwa Ordner 07 als Hörbuch. Die Titel selbst liegen auf der SD-Karte.' },
          {
            kind: 'mehr',
            title: 'Ein Hörbuch wieder von vorn hören',
            id: 'hoerbuch-von-vorn',
            keywords: ['hörbuch von vorn', 'hörbuch von vorne', 'hörbuch neu starten', 'hörbuch zurücksetzen', 'hörbuch fängt in der mitte an', 'mitten im hörbuch', 'fortschritt löschen', 'fortschritt zurücksetzen', 'fängt nicht von vorn an', 'nochmal von vorn', 'hörbuch startet nicht', 'falsche stelle'],
          },
          {
            kind: 'p',
            text: 'Mit der Wiedergabeart „Hörbuch“ geht es beim Titel weiter, der zuletzt lief. Das ist so gewollt.',
          },
          {
            kind: 'list',
            items: [
              // TNG commands.cpp: updownLong while playing = to_first, since 3.1.5 (forum 13509).
              '**TonUINO TNG ab 3.1.5:** Während das Hörbuch spielt, Vor und Zurück zusammen lange drücken. Es fängt beim ersten Titel an.',
              '**Ältere Firmware:** so oft Zurück drücken, bis der erste Titel kommt.',
              '**Immer von vorn:** die Karte mit der Wiedergabeart „Album“ einrichten.',
              // Forum 1035, 1674#4-7: older firmware starts the remembered number without checking it.
              '**Titel gelöscht oder umsortiert:** Die Box merkt sich nur die Nummer des Titels. Das Hörbuch geht dann woanders weiter oder fängt von vorn an.',
              '**Es startet gar nicht, mit Fehler 6 im Box-Logbuch:** Bei alten Versionen zeigt die gemerkte Nummer auf einen Titel, den es nicht mehr gibt. Play drücken und einen Titel zu Ende laufen lassen.',
            ],
          },
        ],
      },
      {
        id: 'spezialkarten',
        title: 'Spezialkarten',
        summary: 'Karten, die keinen Ordner spielen, sondern etwas umschalten: Schlummerkarte, Krabbler-Modus, Admin-Karte und mehr.',
        keywords: [
          'modifikationskarte',
          'schlummer',
          'schlaf',
          'einschlafen',
          'stopptanz',
          'kita',
          'krabbel',
          'krabbelmodus',
          'admin-karte',
          'nochmal',
          'jukebox',
          'zweite spezialkarte', 'zwei spezialkarten', 'spezialkarten gleichzeitig', 'gleichzeitig', 'tastensperre',
        ],
        blocks: [
          {
            kind: 'p',
            text: 'Spezialkarten schalten etwas an der Box um. Im Forum heißen sie [[Modifikationskarten|spezialkarte]]. Sie stehen in der Werkstatt unter [Spezialkarten](#/werkstatt/spezialkarten).',
          },
          { kind: 'p', text: MODIFIER_HOWTO },
          { kind: 'modifiers' },
          {
            kind: 'list',
            items: [
              '**Admin-Karte:** öffnet das Admin-Menü, auch wenn es gesperrt ist. Gut aufheben.',
              '**Krabbler-Modus:** sperrt die Tasten, Karten gehen weiter.',
              '**KiTa-Modus:** klappt nicht, wenn die Box so eingestellt ist, dass sie ohne Karte anhält.',
              // TNG state_machine.cpp specialCard(): a new modifier replaces the active one; only standby off, endless and Bluetooth are switches of their own.
              '**Nur eine auf einmal:** Eine zweite Spezialkarte löst die erste ab. Schlummerkarte und Krabbler-Modus zusammen gehen nicht. Nur „Standby-Timer aus“, „Endlos“ und „Bluetooth“ gelten zusätzlich.',
            ],
          },
          { kind: 'mehr', title: 'Schlummerkarte oder Standby-Timer?' },
          {
            kind: 'list',
            items: [
              '**Die Schlummerkarte** kommt auf die Box, wenn es losgehen soll. Nach ihrer Zeit schaltet TonUINO TNG die Box aus, TonUINO 2.1 hält sie nur an.',
              '**Der [[Standby-Timer]]** schaltet aus, wenn eine Weile nichts läuft: [Box einstellen](#/hilfe/box-einstellen). Beide gehen zusammen.',
              '**Folge zu Ende hören:** mit TNG „Erst am Ende des Titels ausschalten“.',
              '**Andere Zeit:** bei der Schlummerkarte „Andere“ und die Minuten selbst eingeben, mit TNG 1 bis 127, mit TonUINO 2.1 bis 255.',
              'Schläft die Box nur, statt auszugehen: [Die Box geht aus – oder nicht aus](#/hilfe/box-geht-aus).',
            ],
          },
        ],
      },
      {
        id: 'kartentypen',
        title: 'Welche Karten kaufen?',
        summary: 'Karten und Sticker mit 13,56\u00a0MHz, am besten MIFARE Classic 1K oder NTAG213/216. Nach der Sorte kaufen, nicht nach der Marke, und erst eine testen.',
        keywords: [
          'mifare',
          'classic',
          'ntag',
          'ultralight',
          'sticker',
          'chip',
          'desfire',
          '13,56 mhz',
          'kaufen',
          '125 khz',
          '125khz',
          'em4100',
          't5577',
          'lego',
          'metall',
          'on-metal',
          'glaskapsel',
          'nageltag',
          'schlüsselanhänger',
          'aufkleber',
          'ultralight c',
          'packung',
          'welche karten passen',
        ],
        blocks: [
          {
            kind: 'p',
            text: 'Die Box liest Karten mit 13,56\u00a0MHz ([[MIFARE und NTAG|kartensorten]]): MIFARE Classic 1K und 4K, Ultralight, NTAG213 und NTAG216. NTAG215 erst ab TonUINO TNG 3.2.1.',
          },
          {
            kind: 'checks',
            items: [
              // Forum 15017: the AZ-Delivery cards many used are gone; "MIFARE 1k" from others work.
              '**Nach der Sorte suchen:** zum Beispiel „MIFARE Classic 1K, 13,56\u00a0MHz“. Marken und Angebote wechseln oft, bestimmte Karten gibt es nach einer Weile nicht mehr.',
              '**Nicht 125\u00a0kHz:** EM4100 oder T5577 sind Türkarten. Die Box merkt nicht einmal, dass eine Karte daliegt.',
              '**Erst eine testen:** wenige kaufen, eine mit [Kartenleser testen](#/werkstatt/kartenleser) prüfen.',
              '**Groß ist sicherer:** Kleine Sticker und Glaskapseln liest die Box oft nur ganz nah. Sticker unter Figuren: [Figuren statt Karten](#/hilfe/figuren).',
              '**Kein Metall** dahinter, außer bei On-Metal-Tags.',
              '**Nur manchmal erkannt:** Meist liegt es an der Lage auf dem Leser, nicht an der Karte: [Eine Karte wird nicht erkannt](#/hilfe/karte-geht-nicht).',
            ],
          },
          { kind: 'mehr', title: 'Spielzeug-Chips, Ultralight C und Handy-Apps' },
          {
            kind: 'list',
            items: [
              'Chips aus Spielzeug, etwa von LEGO, lassen sich oft nicht beschreiben.',
              '„Ultralight C“ ist nicht Ultralight und wird manchmal als NTAG verkauft. Die Box liest es schlecht.',
              'Karten nicht von Handy-Apps „formatieren“ lassen: Danach kann die Box sie oft nicht mehr lesen.',
            ],
          },
        ],
      },
      {
        // Forum: wooden figures with 25 mm stickers (8827), sticker reach through wood (1623#11/#13/#16), tiny stickers
        // and glass capsules (11681, 12747), magnets (2128, 828, 3416, 6752), bases (1655, 13590, 11010).
        // Tonies use ISO 15693 (ICODE SLIX-L), which the MFRC522 cannot read.
        id: 'figuren',
        title: 'Figuren statt Karten',
        summary: 'Ein NFC-Sticker unter einer Figur startet die Box wie eine Karte.',
        keywords: [
          'figur',
          'figuren',
          'holzfigur',
          'spielfigur',
          'eigene figuren',
          'tonie',
          'tonies',
          'kreativ-tonie',
          'sticker unter figur',
          'nfc-sticker',
          'nfc sticker',
          'rfid-sticker',
          'sockel',
          'schleich',
          'playmobil',
          '3d-druck',
          'magnet',
          'magnete',
          'feder',
          'metallfeder',
        ],
        forum: 8827,
        blocks: [
          {
            kind: 'p',
            text: 'Für die Box ist eine Figur eine Karte mit anderer Form. Unter ihren Fuß kommt ein NFC-Sticker, ein runder Aufkleber mit Chip. Er wird wie eine Karte eingerichtet: [Karte einrichten: welcher Weg?](#/hilfe/vier-wege)',
          },
          {
            kind: 'checks',
            items: [
              '**Groß genug:** rund, 25 bis 30 mm, auf der Packung steht NTAG213. Kleinere als 20 mm liest die Box oft nicht. Ist der Fuß zu klein: Figur auf eine Scheibe aus Holz kleben.',
              '**Ganz unten:** Der Sticker liegt flach unter dem Fuß, direkt auf dem Deckel. Oben in der Figur ist er zu weit weg.',
              '**Kein Metall am Sticker:** Eine Feder, Schraube oder ein Fuß aus Metall braucht 5 bis 10 mm Abstand zum Sticker.',
              '**Erst testen, dann kleben:** Sticker mit Klebeband unter die Figur halten und sie ein paar Mal auf die Box stellen. Klappt es jedes Mal: festkleben.',
              '**An die richtige Stelle:** Die Figur muss mittig über dem Kartenleser stehen. Stelle auf dem Deckel markieren.',
            ],
          },
          {
            kind: 'p',
            text: 'Anhalten, sobald die Figur weg ist: mit TNG unter [Box einstellen](#/hilfe/box-einstellen), „Karte wegnehmen“.',
          },
          { kind: 'mehr', title: 'Welcher Sticker?', id: 'figur-sticker', keywords: ['ntag213', 'durchmesser', 'größe', 'on-metal', 'glaskapsel', 'mini-sticker', 'ü-ei'] },
          {
            kind: 'list',
            items: [
              '**NTAG213** liest die Box, und jedes Handy mit NFC kann ihn beschreiben. MIFARE Classic 1K geht auch, aber nicht mit jedem Handy. Alle Sorten: [Welche Karten kaufen?](#/hilfe/kartentypen)',
              '**Größe:** Einen Sticker liest die Box nur etwa halb so weit weg wie eine Karte, einen kleinen noch näher. 25 mm ist das Mindeste, 30 mm ist besser, wenn der Fuß Platz hat.',
              '**Winzige Sticker und Glaskapseln** (8 bis 12 mm, für kleine Figuren) liest der Kartenleser im TonUINO oft gar nicht. Im Forum gingen sie nur mit manchen Lesern.',
              '**On-Metal-Sticker** haben eine dünne Schicht, die Metall abschirmt. Ihre Klebeseite kommt ans Metall. Sie sind dicker, teurer und lesen sich etwas schlechter: nur nehmen, wenn das Metall nicht weg kann.',
            ],
          },
          { kind: 'mehr', title: 'Figuren mit Feder oder Magnet', id: 'figur-metall', keywords: ['spirale', 'wackelfigur', 'neodym', 'magnet im fuß'] },
          {
            kind: 'p',
            text: 'Metall direkt am Sticker schluckt das Funksignal. Steht die Figur auf einer Metallfeder oder einem Metallfuß, braucht es Abstand:',
          },
          {
            kind: 'steps',
            items: [
              'Unter die Feder eine Scheibe aus Holz kleben, 5 bis 10 mm dick und etwas breiter als der Sticker.',
              'Sticker unter die Scheibe kleben. Dann liegt er unten auf dem Deckel, und das Metall ist weit genug weg.',
              'Geht es trotzdem nicht: On-Metal-Sticker nehmen.',
            ],
          },
          {
            kind: 'p',
            text: '**Magnete** halten eine Figur an ihrem Platz, können das Lesen aber stören. Im Forum gingen kleine Magnete bis etwa 10 mm mit etwas Abstand zum Sticker, große nicht. Vor dem Festkleben ausprobieren.',
          },
          { kind: 'mehr', title: 'Holzfiguren, Schleich, Playmobil, 3D-Druck, Tonies', id: 'figur-arten', keywords: ['tiere', 'duplo', 'schlüsselanhänger', 'kreativ-tonies', 'iso 15693'] },
          {
            kind: 'list',
            items: [
              '**Holzfiguren:** Der Sticker kommt direkt unter den Fuß. Ist der Fuß schmaler als der Sticker: Figur auf eine runde Holzscheibe kleben.',
              '**Schleich und andere Tiere** stehen auf vier Beinen: auf eine runde oder ovale Scheibe kleben, der Sticker kommt darunter.',
              '**Playmobil, Duplo, Ü-Ei-Figuren:** Ihr Fuß ist zu klein: auf eine Scheibe oder einen Schlüsselanhänger mit Chip kleben.',
              '**3D-Druck:** ein Sockel mit einer flachen Tasche für den Sticker, der Boden darunter so dünn wie möglich.',
              '**Tonies** liest die Box nicht: Ihr Chip ist eine andere Sorte (ISO 15693), die der Kartenleser im TonUINO nicht kennt. Der Inhalt steckt auch nicht in der Figur. Sie trägt nur eine Nummer, den Inhalt lädt die Toniebox aus dem Internet. Darum kann keine App ihn von der Figur holen, auch nicht bei einem Kreativ-Tonie. Ein eigener Sticker unter einem Tonie ist einen Versuch wert, der Magnet im Fuß stört manchmal.',
            ],
          },
          { kind: 'mehr', title: 'Die Stelle auf dem Deckel', id: 'figur-deckel', keywords: ['deckel', 'mulde', 'markierung', 'leseposition', 'deckelstärke', 'abstand', 'reichweite'] },
          {
            kind: 'p',
            text: 'Der Kartenleser sitzt innen unter dem Deckel. Die Stelle mit einer Karte suchen: über den Deckel schieben, bis die Box reagiert. Dort einen Punkt hinkleben oder eine flache Mulde fräsen, in die die Figur passt. Die Mulde hält die Figur fest und bringt den Sticker näher an den Leser.',
          },
          { kind: 'bild', art: 'karte-auflegen', caption: 'So liest die Box eine Karte: flach und mittig über dem Kartenleser, nicht am Rand und ohne Metall dazwischen. Für den Sticker unter einer Figur gilt dasselbe.' },
          {
            kind: 'p',
            text: 'Liest die Box Karten nur knapp, reicht es für Sticker oft nicht. Im Forum gingen Sticker durch 6 bis 7 mm Holz. Bei einem dickeren Deckel half es, ihn innen über dem Leser dünner zu machen. Ob die Box die Figur jedes Mal erkennt, zählt [Kartenleser testen](#/werkstatt/kartenleser) mit.',
          },
          {
            kind: 'p',
            text: 'Am einfachsten wird der Sticker vor dem Festkleben beschrieben. [An der Box](#/hilfe/an-der-box) geht es auch mit der fertigen Figur: aufstellen, die Box sagt „Oh, eine neue Karte!“.',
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
              '[Auf eine andere SD-Karte kopieren](#/werkstatt/kopieren) in der Werkstatt unter „Sichern und umziehen“ öffnen (Chrome, Edge, Desktop-App).',
              'Ordner und die SD-Karte der anderen Box wählen. Jeder Ordner behält seine Nummer.',
              'Nur ein SD-Kartenleser: „Ordner auf dem Computer“ wählen. Danach den Inhalt dieses Ordners, nicht den Ordner selbst, auf die leere SD-Karte mit FAT32 kopieren: zuerst die Ordner mp3 und advert, dann 01, 02 und so weiter.',
            ],
          },
          {
            kind: 'note',
            tone: 'warning',
            text: 'Die Ansagen kommen mit, aber nur, wenn die andere Box dieselbe Firmware hat. Sonst dort unter [Systemansagen](#/werkstatt/ansagen) aufspielen.',
          },
          { kind: 'p', text: '**Großeltern ohne Computer:** SD-Karte zu Hause vorbereiten und schicken. Handy oder iPad reichen dafür nicht.' },
        ],
      },
      {
        id: 'tng-oder-2-1',
        title: 'TonUINO TNG oder 2.1?',
        summary: 'Welche Firmware auf der Box läuft und was sich dadurch in der App ändert.',
        keywords: ['firmware', 'version', 'tng', '2.1', 'classic', 'welche firmware'],
        blocks: [
          {
            kind: 'p',
            text: 'Die [[Firmware]] ist das Programm auf der Box: **TonUINO TNG** (3.x) oder das ältere **TonUINO 2.1**. Leere Karte auflegen: Fragt die Box zuerst nach dem Ordner, ist es 2.1. Das [Box-Logbuch](#/werkstatt/logbuch) zeigt es genau.',
          },
          {
            kind: 'p',
            text: `Davon hängen Wiedergabearten, Spezialkarten und Ansagen ab. Einstellen in [Karte einrichten](#/karten) oder unter ${SETTINGS}.`,
          },
          { kind: 'mehr', title: 'Von 2.1 auf TNG wechseln' },
          {
            kind: 'p',
            text: 'Karten für Ordner spielen weiter. Spezialkarten können sich ändern: „Alles gesperrt“ startet in TNG „Feuer, Wasser, Luft“. Neu einrichten und neue [Systemansagen](#/werkstatt/ansagen) aufspielen.',
          },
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
              'Unter „Aussehen“ den Stil wählen. Für Karten ohne Cover passt „Bildkarte“: ein gemaltes Bild und ein Wort. Schrift, Titel, Nummer und Logo stehen darunter, Stickerpapier und weißer Rand bei „Papier“. Ein Klick auf einen Sticker ändert ihn einzeln. Fehlt ein Bild: [Cover](#/hilfe/cover).',
              'Sticker auf ein anderes Etikett ziehen: Auf ein freies wandert er, auf einen anderen Sticker tauschen die beiden. Mit der Tastatur: Sticker anwählen, Pfeiltasten, Eingabe. Druck, PDF und Rückseiten richten sich danach; „Reihenfolge zurücksetzen“ ordnet sie wieder der Reihe nach.',
              '„Sticker drucken“ und im Druckdialog „Tatsächliche Größe“ oder 100\u00a0% einstellen. Bei Stickerblättern zuerst auf normales Papier drucken und den Ausdruck gegen das Stickerblatt halten. „Als PDF speichern“ gibt es auch, etwa für einen anderen Computer.',
            ],
          },
          { kind: 'mehr', title: 'Welches Papier?', id: 'papier', keywords: ['herma', '5028', 'labelident', 'selphy', 'fotoabzug', 'folie', 'rund', 'etikettenbogen', 'vorlage', 'etiketten'] },
          { kind: 'papers' },
          {
            kind: 'p',
            text: 'Der Klassiker ist HERMA 5028 mit 10 Stickern pro Blatt. Fehlen schon Etiketten: auf dem Blatt das freie Etikett anklicken und „Schon abgezogen“ wählen. Die Sticker lassen es frei, auch nach dem Verschieben. Für einen Fotoabzug 13\u00a0×\u00a018\u00a0cm ohne Rand bestellen.',
          },
          { kind: 'bild', art: 'stickerbogen', caption: 'Ein Blatt HERMA 5028: zwei Reihen mit je fünf Stickern. Ein Sticker ist etwas kleiner als die Karte, rundherum bleibt ein schmaler Rand frei.' },
          {
            kind: 'mehr',
            title: 'Genau drucken',
            id: 'drucken',
            keywords: ['pdf', 'tatsächliche größe', '100\u00a0%', 'versatz', 'kalibrieren', 'drucker ausrichten', 'testseite', 'daneben', 'größe'],
          },
          {
            kind: 'p',
            text: 'Im Druckdialog zählen vier Dinge: Papierformat A4, Größe 100\u00a0% oder „Tatsächliche Größe“, Papierart „Etiketten“ oder „dickes Papier“ und kein randloser Druck. Das Blatt einzeln einlegen, die Papierführung anschieben. Unter „Drucker einrichten“ lässt sich das für den eigenen Drucker festhalten.',
          },
          {
            kind: 'p',
            text: 'Druckt der Drucker ein, zwei Millimeter daneben: Unter „Drucker einrichten“ bei „Druckt er zu groß oder zu klein?“ eine Testseite drucken, die 10-cm-Linie nachmessen und zwei Zahlen ablesen. Danach wird das ausgeglichen.',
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
            text: 'Erst auf normales Papier drucken. Ausdruck auf ein Stickerblatt legen und beides gegen ein Fenster halten. Welche Sticker daneben liegen, zeigt die Ursache.',
          },
          { kind: 'bild', art: 'daneben', caption: 'Links liegen alle Sticker gleich verschoben. In der Mitte passt die Mitte, nach außen liegen sie immer weiter daneben. Rechts werden sie nach unten immer schiefer.' },
          {
            kind: 'list',
            items: [
              '**Alle gleich verschoben:** Der Drucker setzt das ganze Blatt ein Stück daneben. Ausgleich mit einer Testseite unter „Drucker einrichten“ bei „Druckt er zu groß oder zu klein?“.',
              '**Mitte gut, außen daneben:** Die Größe stimmt nicht. Fast immer verkleinert der Druckdialog die Seite, mit „An Seite anpassen“, dem Papierformat Letter oder randlosem Druck. 100\u00a0% und A4 einstellen. Die 10-cm-Linie auf der Testseite zeigt, ob es stimmt.',
              '**Nach unten immer schiefer:** Der Drucker zieht das Papier ungleichmäßig ein, das gleicht Ausrichten nicht aus. Papierart „Etiketten“ oder „dickes Papier“ einstellen, das Blatt einzeln einlegen, die Führung anschieben. Dazu hilft der weiße Rand.',
            ],
          },
          {
            kind: 'p',
            text: 'Den **weißen Rand** gibt es bei „Papier“, 1 bis 3\u00a0mm. Jedes Bild wird rundherum so viel kleiner gedruckt, und das Etikett bleibt dort weiß. Verrutscht ein Sticker um bis zu diese Breite, landet trotzdem nichts auf dem Nachbarn. Bei Blättern ohne Lücke zwischen den Etiketten, etwa HERMA 5028, ist 1\u00a0mm schon eingestellt. Der Rand gilt für jedes Papier einzeln.',
          },
          // The printer's own fault, not the sheet's: bs/druck.tsx „Sitzen die Sticker?“ › „Schrift doppelt oder Streifen“.
          { kind: 'mehr', title: 'Schrift doppelt oder Streifen im Bild', id: 'druckkopf', keywords: ['doppelt', 'doppelte schrift', 'doppelte buchstaben', 'streifen', 'linien im bild', 'druckkopf', 'ausrichtung', 'düse', 'eingetrocknet', 'druckqualität'] },
          { kind: 'p', text: 'Der Druckkopf ist nicht genau ausgerichtet, oder eine Düse ist eingetrocknet.' },
          {
            kind: 'steps',
            items: [
              'Am Drucker **Ausrichtung** starten. Bei vielen Brother-Druckern: **Tinte › Druckqualität verbessern › Ausrichtung**.',
              'Bei Streifen im Bild dort auch **Druckqualität prüfen** laufen lassen.',
              'Sticker noch einmal drucken.',
            ],
          },
          { kind: 'p', text: 'Andere Drucker: oft „Druckkopf ausrichten“, im Menü „Wartung“ oder im Programm des Druckers am Computer.' },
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
              'Bei „Papier“ das Stickerpapier „Ganze Karten zum Ausschneiden (A4)“ wählen und auf normales Papier drucken, mit einem **Laserdrucker**. Mit Tinte geht es nicht.',
              'Karten grob ausschneiden. Durchsichtiges Paketband ohne Blasen auf die bedruckte Seite kleben und mit einer Karte festreiben.',
              'Das Stück ein paar Minuten in Wasser legen und das nasse Papier abrubbeln. Die Farbe bleibt am Kleber. Klebeseite kurz abspülen.',
              'Band nass mit der Klebeseite auf die Karte legen und das Wasser von der Mitte nach außen herausdrücken. Rand an der Kartenkante abschneiden.',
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
            text: 'Runde Sticker mit Zeichen für die Tasten der Box, also Play/Pause, vor, zurück, lauter und leiser: in der Werkstatt unter „Tasten beschriften“, [Tasten-Sticker](#/werkstatt/tastensticker). Für 3 oder 5 Tasten, auf runden Stickern mit 25 oder 30\u00a0mm. Gedruckt wird auf ganzflächiges Klebepapier, in echter Größe; ausschneiden mit einem Kreisstanzer in der Größe der Sticker oder mit der Schere.',
          },
        ],
      },
    ],
  },
  {
    id: 'werkstatt',
    title: 'Box bauen und einstellen',
    art: 'kat-werkstatt',
    summary: 'Firmware aufspielen, die Box einstellen, löten und testen, und was hilft, wenn der Computer die Box nicht findet.',
    keywords: ['werkstatt', 'reparieren', 'technik', 'usb', 'kabel', 'bauen', 'basteln', 'selbst bauen'],
    sections: [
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
              'USB-Kabel, das Daten überträgt, und Chrome, Edge, Firefox ab Version 151 oder die Desktop-App.',
              '[Firmware aufspielen](#/werkstatt/firmware) öffnen, [[Platine]] und Tasten wählen, etwa 3, 5 oder das 3×3-Tastenfeld.',
              'Box verbinden und starten. Bei AiO und AiO+ dabei Play/Pause gedrückt halten, bis „Fertig“ erscheint.',
            ],
          },
          {
            kind: 'p',
            text: 'Meist bleiben die Einstellungen der Box. Nach dem Aufspielen liest die App ihren Start mit und meldet, ob sie noch stimmen. Hat die Box wieder die Werte ab Werk: Grenzen unter [Box einstellen](#/werkstatt/einstellen) neu einstellen. Oft braucht sie danach neue [Systemansagen](#/werkstatt/ansagen).',
          },
          {
            kind: 'note',
            tone: 'warning',
            text: 'Hat jemand die Firmware der Box selbst angepasst, ist das danach weg. Karten von einer veränderten Firmware spielen dann vielleicht anders. „Alte Firmware vorher sichern“ lässt den Weg zurück offen.',
          },
          { kind: 'mehr', title: 'Wie geht die Box aus? Die Abschalt-Platine' },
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
            text: 'Passt sie nicht, geht die Box gleich nach dem Einschalten wieder aus. Dann bei dem, der die Box gebaut hat, nach der passenden Datei fragen, beim ESP32 über seine Webseite aufspielen. Andere Gründe: [Die Box geht aus – oder nicht aus](#/hilfe/box-geht-aus).',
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
            text: 'Drehregler, Poti, Leuchtring, leuchtende Tasten oder Kopfhörerbuchse mit Schaltkontakt an einer Classic- oder AiO-Box: im Schritt **Extras** mit Bildern wählen, Knopf, Licht und Zusatzteile. Die App nimmt dann eine Firmware, in der genau das eingeschaltet ist, ohne Internet. Was gerade nicht zusammen geht, ist blass und sagt beim Antippen, warum. Danach fragt der Schritt **Verhalten** in Sätzen, wie sich die Box verhalten soll, und sagt bei jedem Satz, ob er in die Firmware kommt oder an der Box eingestellt wird. Wohin die Teile kommen, zeigt der [Lötplan](#/werkstatt/loetplan).',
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
            text: 'Unter „Mehr“ stehen zwei seltene Extras. **Anderer MP3-Player-Chip:** Reagieren die Tasten nach manchen Titeln nicht mehr, findet die Box in jedem Ordner so viele Titel wie in Ordner 01 oder überspringt sie nach einer Ansage einen Titel: den Chip wählen, der auf dem MP3-Player steht (MH2024K-24SS, GD3200B oder GD3200D, LISP3). **Wecker-Start** (nur Classic): Schaltet ein Wecker die Box ein und liegt dabei an A6 Spannung an, spielt sie gleich Titel 1 aus Ordner 01. Beide gibt es nur ohne Licht, „Lautsprecher stumm“ und Kopfhörer-Erkennung, und nicht miteinander.',
          },
          {
            kind: 'p',
            text: 'Bei einem Update mit „Alte Firmware vorher sichern“ wird die alte Firmware geprüft. Fehlen der neuen Extras der Box, etwa der Drehregler, kommt vor dem Aufspielen ein Hinweis: Extras mitnehmen oder bewusst ohne sie aufspielen.',
          },
          { kind: 'mehr', title: 'Fehlermeldungen aus anderen Programmen' },
          {
            kind: 'list',
            items: [
              '**stk500_getsync oder „not in sync“:** Die Box antwortet nicht. Falsche Platine gewählt, Play/Pause bei der AiO nicht gedrückt, oder das Kabel lädt nur.',
              '**ser_open oder „Zugriff verweigert“:** Ein anderes Programm wie die Arduino IDE belegt den Anschluss: [Die Box wird per USB nicht gefunden](#/hilfe/box-nicht-gefunden).',
              '**„verification error“ mittendrin:** Die Verbindung ist abgerissen. Anderes Kabel nehmen.',
              '**„no matching function“ mit Mp3Notify oder OnPlayFinished** beim Kompilieren: eine alte Anleitung für TonUINO 2.x. Besser hier die fertige TNG-Firmware aufspielen.',
              '**Nano Every** geht hier nicht, **ESP32** über seine Webseite.',
            ],
          },
        ],
      },
      {
        // Forum 8112: the lowest volume too loud; the limits of the admin menu.
        id: 'box-einstellen',
        title: 'Box einstellen: Lautstärke, Standby-Timer, Sperre',
        summary: 'Wie laut die Box wird, wann sie ausgeht und wer das Admin-Menü öffnen darf.',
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
            text: 'Eingestellt wird im [[Admin-Menü]] der Box, mit ihren Tasten. [Box einstellen](#/werkstatt/einstellen) öffnen, wählen, was sich ändern soll, und die Tasten drücken, wie die Schritte es zeigen. Nach dem Auslesen im [Box-Logbuch](#/werkstatt/logbuch) sind die Werte der Box schon bekannt.',
          },
          { kind: 'bild', art: 'admin-tasten', caption: 'Ins Admin-Menü: Zurück, Play/Pause und Vor auf einmal drücken und halten, bis die Box spricht. Bei TNG mit 5 Tasten gehen auch Play/Pause, Lauter und Leiser. Mit PIN danach die PIN eingeben, bei 2.1 mit Rechenaufgabe die Lösung. Ist es mit der Admin-Karte geschützt, öffnen die Tasten es nicht: dann die Admin-Karte auflegen.' },
          {
            kind: 'list',
            items: [
              '**Lautstärke:** höchstens, mindestens und beim Start. Fürs Kinderzimmer etwa 20, 1 und 8. Ab Werk sind es 25, 5 und 15. Klingt sie oben kratzig: [Laut klingt es kratzig](#/hilfe/kratzig).',
              // Forum 2074: a child lowered the maximum below the start volume.
              '**Geht nur noch leiser, nicht lauter?** Dann ist „höchstens“ kleiner als die Lautstärke beim Start. „Höchstens“ höher stellen.',
              '**Standby-Timer:** aus nach 5 bis 60\u00a0Minuten ohne Wiedergabe. Ab Werk ist er aus. Mehr: [Die Box geht aus – oder nicht aus](#/hilfe/box-geht-aus).',
              '**Admin-Menü schützen:** mit Admin-Karte, PIN aus vier Tastendrücken oder bei 2.1 mit einer Rechenaufgabe.',
              '**Karte wegnehmen** (nur TNG): Die Box hält an, wenn die Karte weg ist.',
            ],
          },
          {
            kind: 'note',
            tone: 'warning',
            text: 'Vor dem Sperren eine [Admin-Karte](#/hilfe/spezialkarten) einrichten. Ohne sie hilft bei vergessener PIN nur [alles zurücksetzen](#/hilfe/anlernen-klappt-nicht).',
          },
          { kind: 'mehr', title: 'Tasten, Kurzwahl, Kopfhörer und Zurücksetzen' },
          {
            kind: 'list',
            items: [
              '**Kurzwahl:** Ein langer Tastendruck startet einen Ordner, wenn nichts läuft. Bei TonUINO TNG sind das Vor, Zurück oder beide zusammen, denn Play/Pause lang schaltet dort aus. Bei TonUINO 2.1 sind es Play/Pause, Vor und Zurück. Eine weitere Kurzwahl spielt beim Einschalten.',
              '**Lautstärke für Kopfhörer** (TNG mit Kopfhörer-Erkennung): eigene Grenzen, die nur gelten, solange ein Kopfhörer steckt. Ab Werk höchstens 25 und beim Einschalten 15: [Kopfhörer zu laut oder zu leise](#/hilfe/kopfhoerer).',
              '**Tastenzettel:** Was die Tasten der Box tun, zum Ausdrucken in der Werkstatt unter „Tasten beschriften“: [Tastenzettel](#/werkstatt/bedienkarte).',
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
        summary: 'Für den Selbstbau: welches Kabel wohin gehört, als großes Bild.',
        keywords: ['lötplan', 'löten', 'verkabeln', 'kabel', 'schaltplan', 'anschließen', 'verdrahten', 'selbst bauen', 'zusammenbauen', 'spannungsteiler', 'akku-anzeige', 'akku-messung', 'akkuspannung', 'lautsprecher anschließen', 'lautsprecher an gnd', 'spk1', 'spk2', 'kartenleser falsch herum', 'kartenleser verdreht', 'rfid stecker', 'stecker verdreht'],
        blocks: [
          {
            kind: 'p',
            text: 'Im [Lötplan](#/werkstatt/loetplan) Platine, 3 oder 5 Tasten, Ton und Extras wählen. Bild daneben legen oder ausdrucken. Nach dem Aufdruck auf den Teilen verbinden. Danach mit [Box testen](#/werkstatt/testen) prüfen.',
          },
          {
            kind: 'p',
            text: 'Die ganze Bauanleitung mit Teileliste, Gehäuse und Fragen steht auf der Seite von Thorsten Voß, der TonUINO ins Leben gerufen hat.',
          },
          { kind: 'links', links: [{ label: 'Bauanleitung auf voss.earth', href: 'https://www.voss.earth/tonuino/' }] },
          { kind: 'bild', art: 'box-innen', caption: 'Was in einer Box steckt: Strom, Kartenleser, MP3-Player mit der SD-Karte, ein kleiner Rechner, Lautsprecher und Tasten.' },
          { kind: 'p', text: 'Wie eine gute Lötstelle aussieht: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).' },
          { kind: 'mehr', title: 'Extras und der Kartenleser' },
          {
            kind: 'list',
            items: [
              '**Extras** wie Drehregler, Leuchtring oder ein Dauerlicht für die Powerbank stehen in der Auswahl zum Plan. Fehlt ein Extra im Bild, hat es einen eigenen Plan: „Plan zeigen“. Die passende Firmware für Drehregler, Poti, Leuchtring, leuchtende Tasten und Kopfhörer-Erkennung gibt es unter [Firmware aufspielen](#/werkstatt/firmware) bei den Extras. Für Nano Every und AiO+ gibt es sie dort nicht.',
              '**Stufen der Drähte:** „geprüft“ ist mit Foto, Aufdruck oder Schaltplan belegt. Bei „vor dem Löten nachsehen“ den Aufdruck am eigenen Teil vergleichen. „ungeprüft“ hat keine sichere Quelle. Bei jedem Draht steht seine Quelle; die Beiträge im Forum stehen unter „Quellen“.',
              '**Drucken und speichern:** Im Menü des Plans: drucken, als PDF oder Bild speichern, als Fritzing-Datei speichern. Extras mit eigenem Plan kommen auf ein eigenes Blatt.',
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
            text: 'Box per USB verbinden, [Box-Logbuch](#/werkstatt/logbuch) öffnen, Box einschalten. Sie schreibt auf, welche Firmware läuft, ob Kartenleser und MP3-Player antworten und wie viele Dateien sie findet. Jede wichtige Zeile ist erklärt. Fürs Forum das Logbuch in den Beitrag kopieren.',
          },
          { kind: 'mehr', title: 'Box testen: Schritt für Schritt', id: 'tasten-testen', keywords: ['gelötet', 'taste testen', 'tastentest', 'teile testen', 'tasten und teile', 'box testen'] },
          {
            kind: 'p',
            text: '[Box testen](#/werkstatt/testen) geht Schritt für Schritt durch die Box: Verbinden, Tasten, Kartenleser, Ton, Kopfhörer, Extras wie LED-Ring, Lautstärke-Knopf oder Akku, und zum Schluss der Wackeltest. Die Liste „Teile der Box“ zeigt jedes Teil grün, wenn es geht, und rot bei einem Problem.',
          },
          {
            kind: 'list',
            items: [
              'Tut eine Taste nichts: „Passiert nichts“. Sie wird rot, und es geht weiter.',
              'Ob Ton kommt und ob der LED-Ring leuchtet, meldet die Box nicht, das wird gefragt. Die AiO meldet auch keine Tastendrücke, dort wird jede Taste gefragt.',
              'Im Ergebnis steht bei jedem Problem, welche Lötstelle zu prüfen ist. Wo sie liegt, zeigt der [Lötplan](#/werkstatt/loetplan). Nachlöten: [Wackelkontakt und schlechte Lötstellen](#/hilfe/wackelkontakt).',
              'Ist alles angekommen, klopft es zweimal leise.',
              'Nur die Tasten oder nur den Kartenleser testen: unter „Einzelne Tests“ in [Box testen](#/werkstatt/testen).',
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
              '**„Com to DFPlayer broken“:** Der MP3-Player antwortet nicht. D2 und D3 am Nano und RX und TX am MP3-Player prüfen, und ob er richtig herum steckt.',
              '**„DfPl Err“ oder „Com Error“ mit einer Nummer:** Der MP3-Player meldet einen Fehler. **1:** beschäftigt, oft findet er die SD-Karte nicht. **2:** Er schläft. **3, 4, 130, 131, 132:** Etwas kam gestört an: Kabel und Strom. **5, 6:** Den Titel gibt es auf der SD-Karte nicht. **7:** Eine Ansage kam, als nichts lief. **129:** keine Antwort.',
              '**„Com Error 255“:** So meldet alte Firmware, dass der MP3-Player nicht oder zu spät antwortet. Bei sehr vielen Titeln hilft die aktuelle Firmware, sonst SD-Karte, RX und TX prüfen.',
              '**„com to mfrc broken“:** Der Kartenleser antwortet nicht. 3V3 und GND prüfen, dann SDA, SCK, SI, SO und RST.',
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
        id: 'kartenleser-testen',
        title: 'Kartenleser testen',
        summary: 'Erkennt die Box manche Karten nicht oder nur manchmal? Der Test zeigt, ob die Karte, die Kartensorte oder der Kartenleser schuld ist.',
        keywords: [
          'karten werden nicht gelesen',
          'karte wird nicht gelesen',
          'liest karten nicht',
          'liest keine karten',
          'kartenleser defekt',
          'kartenleser kaputt',
          'leser defekt',
          'leser tauschen',
          'rc522',
          'mfrc522',
          'nfc leser',
          'nfc-leser',
          'rfid leser',
          'rfid-leser',
          'manche karten gehen nicht',
          'manche karten',
          'einige karten',
          'nur manchmal',
          'karte nur manchmal erkannt',
          'karte wird nicht immer erkannt',
          'karte nicht immer erkannt',
          'karten werden nicht erkannt',
          'box erkennt karte nicht',
          'box erkennt keine karten',
          'karten funktionieren nicht',
          'karten gehen nicht',
          'lesegerät',
          'kartenlesegerät',
          'rfid',
          'antenne',
          'com to mfrc broken',
        ],
        blocks: [
          {
            kind: 'p',
            text: 'Box per USB verbinden, [Kartenleser testen](#/werkstatt/kartenleser) öffnen, zu finden unter „Einzelne Tests“ in „Box testen“. Jede Karte 5-mal auflegen und wieder wegnehmen. Der Test zählt mit und schreibt nichts auf die Karten.',
          },
          {
            kind: 'list',
            items: [
              '**Eine Karte klappt nicht:** Diese Karte ist kaputt oder passt nicht.',
              '**Nur eine Kartensorte klappt nicht:** [Welche Karten kaufen?](#/hilfe/kartentypen)',
              '**Mehrere klappen nur manchmal:** eher der [[Kartenleser]]. Karten mittig auflegen, Metall entfernen, Kabel und 3,3\u00a0V prüfen. Hilft das nicht: Leser tauschen.',
              '**„com to mfrc broken“:** Der Kartenleser antwortet gar nicht. Kabel und 3,3\u00a0V prüfen.',
            ],
          },
          { kind: 'note', tone: 'info', text: 'Mit der AiO-Platine geht der Test nicht, mit der AiO+ schon.' },
          { kind: 'mehr', title: 'Im Test klappt es, im Alltag nur manchmal' },
          {
            kind: 'p',
            text: 'Mit kalter und mit warmer Box testen. Im Forum wurde bei solchen Aussetzern die Wärme vermutet, sicher ist das nicht. Geholfen hat dort, die Verstärkung des Kartenlesers zu senken, nicht zu erhöhen. Das geht nur mit einer selbst gebauten Firmware.',
          },
        ],
      },
      {
        id: 'box-nicht-gefunden',
        title: 'Die Box wird per USB nicht gefunden',
        summary: 'Firmware oder Box-Logbuch finden die Box nicht: meist das Kabel, ein anderes Programm oder ein Treiber.',
        keywords: ['usb', 'kabel', 'treiber', 'ch340', 'linux', 'dialout', 'brltty', 'port', 'anschluss', 'arduino ide', 'seriell', 'box wird nicht erkannt', 'com port', 'com-port', 'port busy', 'port belegt', 'anschluss belegt', 'serieller enumerator', 'serielle enumerator', 'serial port enumerator', 'serenum'],
        blocks: [
          {
            kind: 'checks',
            items: [
              '**Kabel:** Viele USB-Kabel laden nur. Anderes probieren, direkt am Computer, ohne Hub.',
              '**Andere Programme:** Die Arduino IDE, Cura oder ein zweiter Tab belegen den Anschluss: schließen.',
              '**Browser:** USB geht nur in Chrome, Edge oder Firefox ab Version 151.',
              '**Treiber:** Viele Nano-Nachbauten und die AiO+ brauchen unter Windows einmal den Treiber für den Chip CH340.',
              '**„Port busy“ unter Windows,** obwohl kein anderes Programm offen ist: Der neueste CH340-Treiber braucht den Haken bei „Serial Port Enumerator (SerEnum)“. Der Weg dorthin steht in der Anleitung unten.',
            ],
          },
          { kind: 'p', text: 'Schritt für Schritt je Computer: [Computer findet die Box am USB-Kabel nicht](#/werkstatt/usb)' },
          { kind: 'mehr', title: 'Unter Linux' },
          { kind: 'command', text: 'In der Desktop-App hilft „USB-Zugriff einrichten“. Sonst diesen Befehl im Terminal eingeben, danach ab- und wieder anmelden:', command: 'sudo usermod -aG dialout $USER' },
          { kind: 'command', text: 'Unter Ubuntu belegt manchmal „brltty“ (für Braillezeilen) den Anschluss:', command: 'sudo apt remove brltty' },
        ],
      },
    ],
  },
  {
    id: 'app',
    title: 'App und Datenschutz',
    art: 'kat-app',
    summary: 'Was die App kann, Browser oder Desktop-App, was auf dem Gerät bleibt und wer dahintersteht.',
    keywords: ['app', 'tonuino studio', 'anfangen', 'loslegen', 'impressum', 'about', 'wer'],
    sections: [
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
              '**Sticker drucken** passt zu vielen Stickerblättern.',
              '**Karte einrichten** an der Box, per QR-Code fürs Handy, mit dem NFC-Leser, per USB oder über WLAN an die Box.',
              '**Werkstatt** in vier Gruppen: **Die Box** (Box einstellen, Systemansagen, Spezialkarten, Tasten beschriften), **Bauen und testen** (Lötplan, Firmware aufspielen, Box testen), **SD-Karte** (SD-Karte prüfen, Sichern und umziehen) und **Drucken** (Viele Karten auf einmal, Inhaltsliste, Drucker einrichten).',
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
            text: 'Unter [Einstellungen](#/einstellungen): Hell, Dunkel oder Automatisch, Töne aus, wie Titel auf die SD-Karte kommen und unter „Für Bastler“ die Qualität beim Umwandeln. Die Töne der App:',
          },
          {
            kind: 'list',
            items: [
              '**Pling:** nur, wenn die SD-Karte wirklich fertig ist. In Firefox und Safari erst nach „SD-Karte prüfen“ für das Paket. Hat die SD-Karte den kurzen Ton der Box, klingt es wie die Box: Er kommt direkt von der SD-Karte.',
              '**Klack:** wenn der NFC-Leser eine Karte fertig beschrieben hat.',
              '**Zweimal Klopfen:** wenn in „Box testen“ alles angekommen ist.',
            ],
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
            text: `Einschalten unter ${SETTINGS} bei „Zusatzfunktionen“.`,
          },
          { kind: 'mehr', title: 'Titel zusammenfügen', id: 'titel-zusammenfuegen', keywords: ['zusammenfügen', 'verbinden', 'mergen', 'kapitel', 'folge', 'eine karte pro folge', '99 ordner', 'aneinanderhängen', 'join'] },
          {
            kind: 'p',
            text: 'Auf der Seite eines Ordners „Titel zusammenfügen …“, Titel wählen, bestätigen. Der neue Titel steht an der Stelle des ersten, die Titel danach rücken nach vorn. So wird aus vielen Kapiteln eine Folge, und eine Karte „Einzel“ spielt genau diese Folge.',
          },
          {
            kind: 'p',
            text: 'MP3-Dateien im gleichen Format werden ohne Umwandeln aneinandergehängt, ohne hörbare Naht, sonst zusammen neu umgewandelt. Die alten Titel verschwinden erst, wenn der neue fertig auf der SD-Karte ist.',
          },
          { kind: 'mehr', title: 'Hörspiele in Mono speichern', id: 'mono-speichern', keywords: ['mono', 'stereo', 'platz sparen', 'kleiner', 'halb so groß', 'speicherplatz', 'dateigröße'] },
          {
            kind: 'p',
            text: 'Hörspiele und Hörbücher, die beim Hinzufügen umgewandelt werden, kommen dann in Mono mit halb so vielen Daten auf die SD-Karte. Bei Sprache ist an der Box kein Unterschied zu hören. MP3-Dateien werden wie bisher kopiert, Lieder bleiben in Stereo.',
          },
          {
            kind: 'mehr',
            title: 'Mehr als 99 Alben',
            id: 'mehr-als-99',
            keywords: ['mehr als 99', '99 hörspiele', 'mehr als 99 hörspiele', '99 alben', 'ordner voll', 'alle ordner belegt', 'folgen in einem ordner', 'mehrere hörspiele in einem ordner', 'von bis', 'von-bis', 'teil eines ordners', 'sammlung', 'anhängen', '255 titel'],
          },
          {
            kind: 'p',
            text: 'Die Box spielt nur 99 Ordner. Für mehr Alben kommen mehrere Folgen hintereinander in einen Ordner, und jede Folge bekommt eine Karte „von Titel … bis …“. Bei „Titel hinzufügen“ als Ordner einen vorhandenen wählen: Die neuen Titel kommen hinten an. Die Titel, die schon drin sind, behalten ihre Nummern, fertige Karten bleiben also richtig.',
          },
          {
            kind: 'p',
            text: 'Auf der Seite des Ordners zeigt „Folgen in diesem Ordner“, von welchem bis zu welchem Titel jede Folge geht. Erkannt wird das an den Alben, aus denen die Titel kamen; Namen und Grenzen lassen sich ändern. „Karten für alle Folgen“ setzt eine Karte pro Folge auf die Liste zum Beschreiben, mit einem eigenen Sticker für jede Folge.',
          },
          {
            kind: 'p',
            text: 'Ein Ordner fasst höchstens 255 Titel. Mehr spielt die Box nicht ab, und auf einer Karte ist keine höhere Nummer möglich. Eine Warnung kommt, sobald weniger als 25 Plätze frei sind. Hat eine Folge viele kurze Kapitel: vorher mit „Titel zusammenfügen“ zusammenfügen.',
          },
          { kind: 'mehr', title: 'Sticker mit Rückseite', id: 'sticker-rueckseite', keywords: ['rückseite', 'beidseitig', 'duplex', 'titelliste', 'tracklist', 'inhalt', 'qr-code', 'rückseite drucken', 'zweiseitig'] },
          {
            kind: 'p',
            text: 'Unter „Sticker drucken“ bei „Papier“ eine Rückseite wählen: die Titelliste mit Nummern und Namen oder einen QR-Code, der die Liste auf dem Handy zeigt. Zu lange Namen werden gekürzt, bei sehr vielen Titeln stehen die ersten da und wie viele noch folgen.',
          },
          {
            kind: 'p',
            text: 'Im PDF folgt auf jedes Blatt das Blatt mit den Rückseiten, spiegelverkehrt angeordnet. Im Druckdialog „Beidseitig“ mit Wenden an der langen Kante einstellen (oft „Lange Kante“ oder „Bindung lange Seite“). Ohne beidseitigen Druck: erst die ungeraden Seiten drucken, das Papier gewendet wieder einlegen, dann die geraden. Erst mit einem Blatt Normalpapier gegen das Licht probieren.',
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
            text: 'Vor jedem Titel sagt eine Stimme seinen Namen, so finden Kinder, die noch nicht lesen können, ihr Lied oder Kapitel. Auf der Seite eines Ordners im Menü „…“ „Titelansagen hinzufügen …“, mit einer Ansage zur Probe. Beim Hinzufügen gibt es bei einem Album den Haken „Titel ansagen“.',
          },
          {
            kind: 'p',
            text: 'Die Ansage steckt am Anfang jeder MP3-Datei. Die Box hat dafür keine eigene Funktion: Sie sagt nur Nummern an. So geht es mit jeder Box und ohne andere Firmware, und Karten wie „Einzel“ spielen weiter den richtigen Titel. Die Titel selbst werden dabei nicht umgewandelt.',
          },
          {
            kind: 'p',
            text: 'Es spricht die Stimme, die der Computer schon hat, ohne Internet und ohne Anmeldung: unter Windows die Sprachausgabe von Windows, unter Linux espeak-ng, espeak oder pico2wave. Fehlt sie: unter Linux zum Beispiel das Paket „espeak-ng“ installieren, unter Windows unter Einstellungen › Zeit und Sprache › Sprache eine deutsche Sprachausgabe. Das geht nur in der Desktop-App: Der Browser kann eine Stimme nicht in eine Datei sprechen lassen.',
          },
          {
            kind: 'p',
            text: '„Titelansagen entfernen …“ im selben Menü schneidet die Ansagen wieder ab, genau dort, wo der Titel anfängt. Ein Titel, der danach gekürzt oder zusammengefügt wurde, bleibt, wie er ist.',
          },
          {
            kind: 'mehr',
            title: 'Selbst aufnehmen',
            id: 'selbst-aufnehmen',
            keywords: ['aufnehmen', 'aufnahme', 'mikrofon', 'vorlesen', 'oma liest vor', 'eigene stimme', 'eigene ansagen', 'sprachnachricht', 'record'],
          },
          {
            kind: 'p',
            text: 'Auf der Seite eines Ordners „Aufnehmen“ (Knopf über der Titelliste oder im Menü „…“), nach Einschalten in den Einstellungen unter „Zusatzfunktionen“. Unter „Titel hinzufügen“ steht „Selbst aufnehmen“ auch ohne das, in Firefox und Safari erst nach dem Einschalten. Die Anzeige zeigt, wie laut es ankommt. Danach Aufnahme anhören, bei Bedarf neu aufnehmen und ihr einen Namen geben.',
          },
          {
            kind: 'p',
            text: 'Die Aufnahme kommt wie eine Datei vom Computer auf die SD-Karte, umgewandelt in MP3 und mit angeglichener Lautstärke. Aufnehmen geht in der Desktop-App und im Browser am Computer. Fragt der Browser nach dem Mikrofon: erlauben.',
          },
        ],
      },
      {
        // BoxPage links here ("Welche Möglichkeiten habe ich?") when the browser cannot open drives.
        id: 'browser',
        title: 'Web-App oder Desktop-App?',
        summary: 'Beide können fast alles. Was nur in Chrome und Edge geht und was nur in der Desktop-App.',
        keywords: ['chrome', 'edge', 'firefox', 'safari', 'mac', 'windows', 'linux', 'installieren', 'programm', 'welcher browser', 'handy', 'tablet', 'ipad', 'iphone', 'smartphone', 'android', 'web nfc', 'offline', 'neue version', 'app installieren', 'pwa'],
        blocks: [
          {
            kind: 'list',
            items: [
              '**Chrome und Edge:** ohne Installation. Schreibt direkt auf die SD-Karte und spricht über USB mit der Box.',
              '**Firefox und Safari:** dürfen nicht auf die SD-Karte schreiben, alles Neue kommt in ein Paket, mehr unter [Ein Paket auf die SD-Karte bringen](#/hilfe/paket). USB geht in Firefox ab Version 151, in Safari nicht.',
              '**Desktop-App:** ein Programm für Linux, Windows und Mac. Findet die SD-Karte selbst, wirft sie aus und prüft das Format. Nur damit gehen NFC-Leser und Boxen mit WLAN. Mehr: [Die App installieren und starten](#/hilfe/installieren).',
              '**Handy und Tablet:** Sticker drucken, Lötplan und Hilfe. An die SD-Karte und die Box kommt dort kein Browser. Karten beschreibt ein Android-Handy mit NFC über den [QR-Code fürs Handy](#/hilfe/handy).',
              '**Web-App als App installieren:** Chrome und Edge bieten das in der Adressleiste an, Safari am Mac unter „Ablage“ › „Zum Dock hinzufügen“. Dann startet die Web-App in einem eigenen Fenster, auch ohne Internet. Ist eine neue Version da, steht oben ein Hinweis mit „Neu laden“.',
            ],
          },
          // Only in a web build given a download address (desktopapp.ts).
          ...(DESKTOP_DOWNLOAD_URL ? [{ kind: 'links' as const, links: [{ label: 'Desktop-App herunterladen', href: DESKTOP_DOWNLOAD_URL }] }] : []),
          { kind: 'mehr', title: 'Firefox und Safari: Was ist anders?', id: 'browser-kann-das-nicht', keywords: ['firefox', 'safari', 'nicht unterstützt', 'geht nicht im browser', 'web-app', 'paket', 'ffmpeg', 'm4a'] },
          {
            kind: 'list',
            items: [
              '**Firefox fragt nach einem Add-on**, wenn er zum ersten Mal USB nutzt. Das erzeugt Firefox selbst: [Computer findet die Box am USB-Kabel nicht](#/werkstatt/usb)',
              '**M4A und AAC unter Linux:** Firefox braucht „ffmpeg“ vom System.',
              '**Sehr lange Dateien** in seltenen Formaten öffnen ältere Browser nur bis 45\u00a0Minuten.',
              '**Auswerfen** geht im Browser nicht. Wie es geht, steht in der Anleitung zum Paket.',
            ],
          },
        ],
      },
      {
        // What stops other TonUINO programs on
        // Windows and Linux before they even run. The installer's WebView2 check: src-tauri/windows/installer-hooks.nsh.
        // The web page has INSTALL_WEB: only what can be downloaded.
        id: 'installieren',
        title: 'Die App installieren und starten',
        summary: !__DESKTOP_BUILD__ ? INSTALL_WEB.summary : 'Windows warnt, der Virenscanner schlägt an, die App startet nicht oder bleibt weiß: was unter Windows und Linux hilft.',
        keywords: !__DESKTOP_BUILD__ ? INSTALL_WEB.keywords : [
          'installieren',
          'installation',
          'setup',
          'smartscreen',
          'windows hat den pc geschützt',
          'trotzdem ausführen',
          'virenscanner',
          'virus',
          'fehlalarm',
          'webview2',
          'appimage',
          'fuse',
          'libfuse2',
          'deb',
          'glibc',
          'startet nicht',
          'weißes fenster',
          'nvidia',
        ],
        blocks: !__DESKTOP_BUILD__ ? INSTALL_WEB.blocks : [
          {
            kind: 'checks',
            items: [
              '**Windows: „Der Computer wurde durch Windows geschützt“:** „Weitere Informationen“ und dann „Trotzdem ausführen“. Die App hat keine bezahlte Unterschrift von Microsoft, darum kennt Windows sie noch nicht.',
              '**Der Virenscanner schlägt Alarm:** Neue Programme ohne Unterschrift halten manche Virenscanner für verdächtig. Die App nur von der bekannten Seite laden und den Fehlalarm beim Virenscanner melden. Abschalten ist nicht nötig.',
              '**Windows 10 fragt nach WebView2:** Das Setup öffnet dann die Seite von Microsoft. WebView2 dort installieren und das Setup noch einmal starten.',
              '**Linux: Die App startet nicht oder bleibt weiß:** unten bei „Unter Linux“.',
            ],
          },
          { kind: 'mehr', title: 'Unter Linux', id: 'linux-installieren', keywords: ['ubuntu', 'linux mint', 'fedora', 'arch', 'tuxedo', 'debian', 'libfuse2t64', 'fuse-libs', 'dmabuf', 'grafikkarte'] },
          {
            kind: 'p',
            text: 'Das .deb-Paket ist für Ubuntu, Linux Mint, Tuxedo OS und Debian. Es richtet den USB-Zugriff für die Box gleich mit ein. Die AppImage-Datei läuft auch auf Fedora und Arch: vorher in ihren Eigenschaften ausführbar machen.',
          },
          {
            kind: 'p',
            text: 'Beide brauchen ein aktuelles System: Ubuntu 24.04, Linux Mint 22, Debian 13, Fedora 40 oder neuer. Auf Ubuntu 22.04 und Linux Mint 21 startet die App nicht, dort die Web-App in Chrome nehmen.',
          },
          { kind: 'command', text: 'Startet die AppImage-Datei gar nicht, fehlt meist „FUSE“. Unter Ubuntu 24.04 und Linux Mint 22:', command: 'sudo apt install libfuse2t64' },
          { kind: 'p', text: 'Unter Fedora heißt das Paket „fuse-libs“, unter Arch „fuse2“.' },
          {
            kind: 'command',
            // Tauri's Linux graphics page: WebKitGTK's DMA-BUF renderer and Nvidia drivers.
            text: 'Bleibt das Fenster weiß oder leer, oft mit einer Grafikkarte von Nvidia: die App einmal so im Terminal starten. Beim AppImage statt „tonuino-studio“ den Pfad zur Datei:',
            command: 'WEBKIT_DISABLE_DMABUF_RENDERER=1 tonuino-studio',
          },
        ],
      },
      {
        // Every network use of the app, checked against the code: cover search (src/core/stickers/coversearch.ts),
        // ready-made firmware (src/core/firmware/flash.ts), sounds (src/core/tonuino/soundsinstall.ts), "Entdecken"
        // (src/core/sources/load.ts, download.ts), boxes over Wi-Fi (src-tauri/src/http.rs, home network only) and the
        // licence texts (src/features/help/licensefile.ts). A new one needs a line here.
        id: 'datenschutz',
        title: 'Datenschutz: Was bleibt auf dem Gerät?',
        summary: 'Kein Konto, keine Anmeldung: was auf dem Computer bleibt und wann die App ins Internet geht.',
        keywords: ['daten', 'privatsphäre', 'internet', 'online', 'offline', 'tracking', 'cookies', 'speichern', 'ip-adresse', 'verbindung', 'hochladen', 'senden'],
        blocks: [
          {
            kind: 'p',
            text: 'Dudelino arbeitet auf dem eigenen Computer. Es gibt kein Konto und keine Anmeldung. Titel, Bilder und Karten lädt die App nirgendwo hoch.',
          },
          { kind: 'h3', text: 'Was auf dem Computer bleibt' },
          {
            kind: 'list',
            items: [
              'die Einstellungen, wie die Sticker aussehen sollen, ein eigenes Sticker-Logo und die Korrektur für den Drucker,',
              'eine Kopie der Namen und Titel jeder SD-Karte. Damit stellt die App sie wieder her, falls die Datei auf der SD-Karte verloren geht,',
              ...(__SOURCES_ENABLED__ ? [PRIVACY_LOCAL] : []),
              'in der Web-App der Zugriff auf die letzten fünf SD-Karten, damit sie nicht jedes Mal neu gewählt werden müssen,',
              'in Firefox und Safari die Dateien, die auf ein Paket warten, im Speicher des Browsers. Sie werden gelöscht, sobald die SD-Karte neu eingelesen oder geprüft ist, sonst nach zwei Tagen, aber erst, wenn der Tab mit der App zu ist.',
            ],
          },
          { kind: 'p', text: 'Beim Einlesen und Packen bleibt alles auf dem Computer.' },
          { kind: 'h3', text: 'Wann die App ins Internet geht' },
          {
            kind: 'p',
            text: __DESKTOP_BUILD__
              ? 'Nur in diesen Fällen, und bis auf fehlende Cover immer erst, wenn selbst etwas geöffnet oder gestartet wird:'
              : 'Nur in diesen Fällen. Ohne Klick lädt sie nur das Cover beim Start und fehlende Cover, alles andere erst, wenn selbst etwas geöffnet oder gestartet wird:',
          },
          {
            kind: 'list',
            items: [
              // The web page's logo and start page (src/bs/startcover.tsx, startkarte-erlaubt.json).
              ...(__DESKTOP_BUILD__
                ? []
                : ['**Cover beim Start:** Logo und Startseite zeigen das Cover einer Hörspiel-Sendung, jedes Mal ein zufälliges. Die App lädt das Bild gleich beim Öffnen vom Server der ARD (api.ardmediathek.de) und behält es im Browser. Der Server sieht dabei die IP-Adresse. Hat eine gemerkte Box ein Cover oder ist im Browser „Daten sparen“ an, lädt sie keins.']),
              '**Cover-Suche:** Beim Öffnen von „Cover auswählen“ sucht die App gleich bei iTunes (Apple), Deezer und MusicBrainz, mit dem Namen des Hörspiels und, wenn bekannt, dem Interpreten. Die Bilder kommen von dort und vom Cover Art Archive. Diese Dienste sehen dabei den Suchbegriff und die IP-Adresse. Die Desktop-App nennt ihnen ihren Namen und ihre Versionsnummer, wie MusicBrainz es verlangt.',
              '**Titelnamen:** Erst bei „Suchen“ oder „Im Internet suchen“ in einem Ordner schickt die App den Namen des Ordners und, wenn bekannt, den Interpreten an iTunes (Apple) und MusicBrainz und lädt von dort die Titelliste des Albums. Diese Dienste sehen dabei den Namen und die IP-Adresse.',
              '**Titel am Klang erkennen:** Steht dort kein passendes Album oder ist „Am Klang erkennen“ gewählt, vergleicht die App den Klang auf diesem Gerät mit der Klangliste von Dudelino. Eine Anmeldung braucht das nicht. Der Titel und sein Fingerabdruck bleiben hier. Geladen werden nur kleine Stücke der Liste von GitHub (frehsp.github.io). GitHub sieht dabei die IP-Adresse und welche Stücke es sind. Kennt die Liste nur das Album, fragt die App damit bei iTunes (Apple) und MusicBrainz nach den Titeln. Die Liste beruht auf den Daten von [AcoustID](https://acoustid.org), Lizenz [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/deed.de), und steht unter derselben Lizenz. Titelnamen kommen zum Teil von MusicBrainz (CC0).',
              `**Fehlende Cover:** Fehlt einem Ordner das Cover, schaut die App zuerst in seine Dateien. Steckt dort kein Bild und nennt sein Name ein Hörspiel oder Album genau, sucht sie nach dem Einlesen und nach dem Hinzufügen von selbst danach, bei iTunes (Apple) und Deezer, wenn nötig auch bei MusicBrainz. Das Bild lädt sie von dort oder vom Cover Art Archive. Ist sie sich sicher, legt sie es gleich auf die SD-Karte. Diese Dienste sehen dabei den Namen und die IP-Adresse. Ganz aus: unter ${SETTINGS} „Fehlende Cover selbst suchen“.`,
              '**Cover für viele Ordner:** Erst bei „Suche starten“ unter „Cover suchen“ schickt die App die Namen der Ordner in der Liste an iTunes (Apple) und Deezer, wenn nötig auch an MusicBrainz, mehrere zugleich. Die Vorschaubilder und die gewählten Bilder lädt sie von dort und vom Cover Art Archive. Diese Dienste sehen dabei die Namen und die IP-Adresse.',
              '**Piktogramme:** Erst bei „Suchen“ unter „Piktogramm suchen“ beim Aussehen „Bildkarte“ schickt die App das Suchwort an ARASAAC (api.arasaac.org, Regierung von Aragón, Spanien) und zeigt die Vorschaubilder von dort. Ein gewähltes Bild lädt sie einmal und behält es auf diesem Gerät; zum Drucken geht sie nicht wieder ins Internet. ARASAAC sieht dabei das Suchwort und die IP-Adresse.',
              '**Firmware:** Für Classic und AiO ist die fertige Firmware in der App, dafür geht sie nicht ins Internet. Nur für die AiO+ lädt die App sie von der Seite des Projekts TonUINO TNG (tonuino.github.io). Die Seite liegt bei GitHub, das dabei die IP-Adresse sieht.',
              ...(__DESKTOP_BUILD__
                ? [
                    `**Von einer CD:** Liegt dort eine CD im Laufwerk, fragt die App MusicBrainz, welche es ist, und lädt das Cover vom Cover Art Archive. Dafür schickt sie nur, wo auf der CD die Titel beginnen. Diese Dienste sehen dabei auch die IP-Adresse. Ohne „Fehlende Cover selbst suchen“ unter ${SETTINGS} fragt sie erst bei „Titel bei MusicBrainz suchen“.`,
                  ]
                : []),
              '**Systemansagen:** Beim Herunterladen der Ansagen holt die App sie ebenfalls von tonuino.github.io.',
              ...(__SOURCES_ENABLED__ ? [(__DESKTOP_BUILD__ && __LOCAL_SOURCES__ ? PRIVACY_ONLINE_LOCAL : BUNDLED_ONLY ? PRIVACY_ONLINE_BUNDLED : PRIVACY_ONLINE) + (CAN_REPORT ? PRIVACY_REPORT : '')] : []),
              ...(UPDATE_CHECK
                ? [
                    `**Neue Versionen:** Ist „Nach neuen Versionen suchen“ unter ${SETTINGS} an, fragt die App beim Start und danach einmal am Tag bei ${releasesHost(RELEASES_URL)} nach, ob es eine neue Version gibt. Die neue Version lädt sie von selbst von GitHub (github.com) und installiert sie beim Schließen. Ohne „Neue Versionen automatisch installieren“ tut sie das erst bei „Jetzt aktualisieren“. GitHub sieht dabei die IP-Adresse.`,
                  ]
                : []),
              '**Links** zu Apps, Downloads, zum Forum oder zu Lizenzen öffnen sich im Browser.',
            ],
          },
          {
            kind: 'p',
            text: 'Die Web-App selbst lädt der Browser beim Öffnen von ihrer Webseite, die Lizenztexte erst beim Ansehen. Damit sie auch ohne Internet aufgeht, behält der Browser sie gespeichert. Solange sie offen ist, fragt er etwa einmal in der Stunde bei ihrer Webseite nach, ob es eine neue Version gibt. Schriften und Symbole sind in der App enthalten, dafür lädt sie nichts nach. Mit Boxen über WLAN spricht die Desktop-App nur im Heimnetz.',
          },
          { kind: 'h3', text: 'Was die App nicht verschickt' },
          {
            kind: 'p',
            text: 'Was auf der SD-Karte ist, schickt die App nirgendwohin: keine Titel, keine Liste der Ordner, keine Cover, Fotos oder Sticker und nichts über die Karten. Nur bei der Suche nach Covern, Titelnamen und Piktogrammen geht ein Suchbegriff hinaus, meist der Name eines Ordners oder ein Wort.',
          },
          {
            kind: 'p',
            text: `Sonst schickt die App nichts ins Internet. Es gibt keine Werbung und keine Statistik über Nutzer. Die Desktop-App sucht ${UPDATE_CHECK ? 'nur dann nach neuen Versionen, wenn das eingeschaltet ist' : 'auch nicht von selbst nach neuen Versionen'}.`,
          },
          {
            kind: 'p',
            text: `**Gemerkte Boxen:** Mit „Boxen auf diesem Gerät merken“ unter ${SETTINGS} behält die App von jeder geöffneten Box Ordnernummern, Namen, Titel, wie die Karten spielen, und kleine Cover. So zeigt „Meine Box“ sie auch ohne SD-Karte. Das bleibt auf diesem Gerät, die Hördateien selbst nicht. „Vergessen“ neben der Box löscht es dort wieder.`,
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
            text: 'Mit einem Filter, zum Beispiel einem Jugendschutzfilter, einem Pi-hole oder der Firewall in Schule oder Büro, diese Adressen freigeben. Sonst findet die App keine Cover und keine Piktogramme. Alles andere geht auch ohne Internet.',
          },
          { kind: 'list', items: filterHostLines({ sources: __SOURCES_ENABLED__, updates: UPDATE_CHECK ? releasesHost(RELEASES_URL) : undefined }) },
          ...(__SOURCES_ENABLED__ ? [{ kind: 'p' as const, text: 'Bei Entdecken kommen die Server der Radiosender dazu, von denen eine Folge ist. Welche das sind, steht bei jeder Reihe unter „Herkunft und Lizenz“.' }] : []),
          {
            kind: 'p',
            text: __DESKTOP_BUILD__
              ? `Unter Linux bauen zwei Programme die Verbindungen auf: „tonuino-studio“ selbst für die Cover-Suche${__SOURCES_ENABLED__ ? ' und die Liste von Entdecken' : ''}, „WebKitNetworkProcess“ für alles andere. Fragt die Firewall nach Programmen, zum Beispiel OpenSnitch: beide erlauben.`
              : 'Die Web-App braucht dazu ihre eigene Webseite. Die Verbindungen baut der Browser auf.',
          },
        ],
      },
      {
        id: 'ueber',
        title: 'Über Dudelino',
        summary: 'Ein unabhängiges Projekt: wer dahintersteht, Dank, Lizenz und die Bausteine anderer Projekte.',
        keywords: ['offiziell', 'tonuino-team', 'kontakt', 'support', 'version', 'unabhängig'],
        blocks: [
          {
            kind: 'p',
            text: 'Dudelino ist ein unabhängiges Projekt für Familien mit einer TonUINO-Box. Es ist nicht das offizielle TonUINO-Projekt, und das TonUINO-Team betreut es nicht. Fragen zur Box, zum Bauen und zur Firmware beantworten die Leute im TonUINO-Forum.',
          },
          { kind: 'version' },
          { kind: 'links', links: [{ label: 'TonUINO-Forum', href: 'https://discourse.voss.earth' }] },
          { kind: 'mehr', title: 'Danke', id: 'dank', keywords: ['credits', 'thorsten voß', 'boerge1', 'tng', 'community', 'arasaac', 'sergio palao', 'piktogramme'] },
          {
            kind: 'list',
            items: [
              '**TonUINO** hat Thorsten Voß ins Leben gerufen. Im TonUINO-Forum helfen sich viele Menschen gegenseitig, und viele Hinweise hier stammen von dort. Name und Logo von TonUINO gehören ihm.',
              '**TonUINO TNG** entwickelt Boerge1 weiter, mit Jana/Gute_Laune, NoBl, kobayashi_maru, Thomas Lehnert und Thorsten von den Leiterkartenpiraten (LKP).',
              '**Piktogramme** für Bildkarten kommen von ARASAAC. Die Piktogramme sind Eigentum der Regierung von Aragón. Sergio Palao hat sie für ARASAAC (arasaac.org) gezeichnet, das sie unter der Lizenz Creative Commons BY-NC-SA 4.0 verteilt.',
            ],
          },
          {
            kind: 'links',
            links: [
              { label: 'TonUINO', href: 'https://www.tonuino.de' },
              { label: 'TonUINO TNG', href: 'https://github.com/tonuino/TonUINO-TNG' },
              { label: 'ARASAAC', href: 'https://arasaac.org' },
            ],
          },
          { kind: 'mehr', title: 'Lizenz', id: 'lizenz', keywords: ['gpl', 'open source', 'freie software', 'quelltext'] },
          {
            kind: 'p',
            text: 'Dudelino ist freie Software unter der GNU General Public License, Version 3 oder später (GPL-3.0-or-later). Nutzen, weitergeben und verändern ist erlaubt, Veränderungen unter derselben Lizenz. Sie kommt ohne Gewähr: vor dem Reparieren einer SD-Karte wichtige Dateien sichern.',
          },
          { kind: 'links', links: [{ label: 'Text der GPL 3.0', href: 'https://www.gnu.org/licenses/gpl-3.0.html' }] },
          { kind: 'mehr', title: 'Bausteine anderer Projekte', id: 'bausteine', keywords: ['lizenzen', 'drittanbieter', 'open source', 'schriften', 'bibliotheken', 'pakete', 'mit', 'ofl'] },
          { kind: 'p', text: 'Freie Bausteine anderer Projekte, mit Lizenz und Rechteinhabern:' },
          { kind: 'notices' },
        ],
      },
      {
        id: 'woerterbuch',
        title: 'Wörterbuch',
        summary: 'Fremde Wörter rund um die Box, kurz erklärt: TNG, DFPlayer, AiO, Admin-Menü und mehr.',
        keywords: ['glossar', 'begriffe', 'wörter', 'fachwörter', 'abkürzungen', 'was ist', 'was heißt', 'bedeutung'],
        blocks: [
          {
            kind: 'p',
            text: 'Die Wörter aus der App und dem TonUINO-Forum. Auf den Hilfeseiten sind sie gepunktet unterstrichen.',
          },
          { kind: 'glossary' },
        ],
      },
    ],
  },
];

/** What the help shows: in the desktop apps without the sentences about browsers (desktopHelp.ts, linuxHelp.ts). */
export const HELP_TOPICS: readonly HelpTopic[] = __DESK__ === 'linux' ? linuxTopics(ALL_TOPICS) : __DESK__ ? deskTopics(ALL_TOPICS) : ALL_TOPICS;

/**
 * Other words for pages, and the ids of pages that were merged into others,
 * so that guessed or older links (#/hilfe/faq, #/hilfe/acr122u,
 * #/hilfe/box-geht-nicht-aus) still land in the right place. They must not
 * collide with real ids; the test checks that.
 */
export const HELP_ALIASES: Readonly<Record<string, string>> = {
  // Pages of 0.2 that live on in other pages.
  'erste-schritte': 'was-die-app-kann',
  'sd-karte-waehlen': 'album-hinzufuegen',
  ansagen: 'keine-ansagen',
  usb: 'box-nicht-gefunden',
  'box-geht-nicht-aus': 'box-geht-aus',
  'sticker-gestalten': 'sticker',
  unabhaengig: 'ueber',
  // Other words.
  start: 'was-die-app-kann',
  einstieg: 'was-die-app-kann',
  'web-app': 'browser',
  webapp: 'browser',
  'desktop-app': 'browser',
  desktop: 'browser',
  chrome: 'browser',
  edge: 'browser',
  firefox: 'browser-kann-das-nicht',
  safari: 'browser-kann-das-nicht',
  zip: 'paket',
  entpacken: 'paket',
  'sd-karte': 'album-hinzufuegen',
  sd: 'album-hinzufuegen',
  einrichten: 'neue-sd-karte',
  auswerfen: 'sicher-entfernen',
  hinzufuegen: 'album-hinzufuegen',
  'musik-hinzufuegen': 'album-hinzufuegen',
  formate: 'dateiformate',
  format: 'dateiformate',
  umwandeln: 'dateiformate',
  bitrate: 'dateiformate',
  lautheit: 'lautstaerke',
  teilen: 'lange-dateien',
  kapitel: 'lange-dateien',
  'cover-suche': 'cover',
  covers: 'cover',
  'cover-automatisch': 'cover-finden',
  'fehlende-cover': 'cover-finden',
  sortieren: 'reihenfolge',
  limits: 'grenzen',
  tags: 'dateinamen',
  'karten-beschreiben': 'vier-wege',
  modi: 'wiedergabearten',
  modus: 'wiedergabearten',
  admin: 'an-der-box',
  'admin-menue': 'an-der-box',
  qr: 'handy',
  'qr-code': 'handy',
  android: 'handy',
  acr122u: 'kartenleser',
  leser: 'kartenleser',
  esp32: 'wlan',
  wifi: 'wlan',
  tng: 'tng-oder-2-1',
  'firmware-version': 'tng-oder-2-1',
  modifikationskarten: 'spezialkarten',
  rfid: 'kartentypen',
  nfc: 'kartentypen',
  stickers: 'sticker',
  etiketten: 'papier',
  herma: 'papier',
  'drucker-ausrichten': 'drucken',
  kalibrieren: 'drucken',
  'firmware-aufspielen': 'firmware',
  update: 'firmware',
  log: 'logbuch',
  'box-logbuch': 'logbuch',
  konsole: 'logbuch',
  'box-testen': 'logbuch',
  systemansagen: 'keine-ansagen',
  treiber: 'box-nicht-gefunden',
  ch340: 'box-nicht-gefunden',
  seriell: 'box-nicht-gefunden',
  faq: 'probleme',
  fehler: 'probleme',
  stumm: 'box-bleibt-stumm',
  'kein-ton': 'box-bleibt-stumm',
  knacken: 'stoergeraeusche',
  knattern: 'stoergeraeusche',
  tackern: 'stoergeraeusche',
  rauschen: 'stoergeraeusche',
  brummen: 'stoergeraeusche',
  loeten: 'wackelkontakt',
  wackler: 'wackelkontakt',
  loetstelle: 'wackelkontakt',
  'kalte-loetstelle': 'wackelkontakt',
  uebersteuern: 'kratzig',
  verzerrt: 'kratzig',
  dfplayer: 'nachbau-chip',
  klon: 'nachbau-chip',
  mh2024k: 'nachbau-chip',
  'ueber-tonuino-studio': 'ueber',
  credits: 'dank',
  privatsphaere: 'datenschutz',
  internet: 'datenschutz',
  firewall: 'internetfilter',
  webfilter: 'internetfilter',
  spotify: 'cd-und-streaming',
  streaming: 'cd-und-streaming',
  cd: 'cd-und-streaming',
  audible: 'cd-und-streaming',
  glossar: 'woerterbuch',
  begriffe: 'woerterbuch',
  ...(__SOURCES_ENABLED__ ? { 'freie-hoerspiele': 'entdecken' } : {}),
  gpl: 'lizenz',
  lizenzen: 'bausteine',
  drittanbieter: 'bausteine',
  'open-source': 'bausteine',
};

/* ------------------------------------------------------------------ lookup */

/** What #/hilfe/<id> shows: the start page, a topic, a page (opened at one of its parts) or "not found". */
export type HelpTarget =
  | { kind: 'index' }
  | { kind: 'topic'; topic: HelpTopic; section?: HelpSection; part?: HelpPart }
  | { kind: 'missing'; id: string };

const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

/** "Lautstärke" or "lautstaerke " → "lautstaerke", the form ids have. */
export function normalizeHelpId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUTS[c])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

export function helpHref(id: string): string {
  return `#/hilfe/${id}`;
}

export function findTopic(id: string): HelpTopic | undefined {
  return HELP_TOPICS.find((t) => t.id === id);
}

/** The page with this id and its topic, or the page that holds the part with this id. */
export function findSection(id: string): { topic: HelpTopic; section: HelpSection; part?: HelpPart } | undefined {
  for (const topic of HELP_TOPICS) {
    for (const section of topic.sections) {
      if (section.id === id) return { topic, section };
      const part = sectionParts(section).parts.find((p) => p.id === id);
      if (part) return { topic, section, part };
    }
  }
  return undefined;
}

/** What #/hilfe/<id> shows. */
export function resolveHelp(raw?: string): HelpTarget {
  if (!raw?.trim()) return { kind: 'index' };
  const id = normalizeHelpId(raw);
  const known = HELP_ALIASES[id] ?? id;
  const target = (__DESK__ === 'linux' ? LINUX_ALIASES[known] : __DESK__ && DESK_ALIASES[known]) || known;
  const topic = findTopic(target);
  if (topic) return { kind: 'topic', topic };
  const found = findSection(target);
  if (found) return { kind: 'topic', ...found };
  return { kind: 'missing', id: raw };
}

/**
 * What a word of the Wörterbuch says when it is tapped on the page `here`
 * (a section id): without the sentence that only sends you to this very
 * page ("Mehr unter [Wackelkontakt …]" on the Wackelkontakt page). A link
 * to a part of the page stays: it opens that part.
 */
export function termText(entry: GlossaryEntry, here?: string): string {
  if (!here) return entry.text;
  const toHere = (sentence: string) =>
    parseInline(sentence).some((p) => {
      if (p.kind !== 'link' || !p.href.startsWith('#/hilfe/')) return false;
      const to = resolveHelp(decodeURIComponent(p.href.slice('#/hilfe/'.length)));
      return to.kind === 'topic' && to.section?.id === here && !to.part;
    });
  return entry.text
    .split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„])/)
    .filter((sentence) => !toHere(sentence))
    .join(' ');
}

/** The blocks of a page or of one of its parts: what #/hilfe/<id> is about. */
export function pageBlocks(id: string): HelpBlock[] {
  const found = findSection(id);
  return found?.part?.blocks ?? found?.section.blocks ?? [];
}

export interface HelpLinkUse extends HelpLink {
  /** In running text, a button of a `links` block, or the thread at the end of a page. */
  from: 'text' | 'button' | 'forum';
  topic: string;
  /** The page the link stands on; empty for the topic summary. */
  section: string;
  /** The part of the page, when the link stands in one with an id. */
  part?: string;
}

/** Every link in the help: from the texts, from link blocks and the forum thread of each page. */
export function helpLinks(): HelpLinkUse[] {
  const out: HelpLinkUse[] = [];
  const fromText = (text: string, at: Omit<HelpLinkUse, 'label' | 'href' | 'from'>) => {
    for (const p of parseInline(text)) {
      if (p.kind === 'link') out.push({ label: p.text, href: p.href, from: 'text', ...at });
      else if (p.kind === 'strong' && p.inner) fromText(p.inner, at);
    }
  };
  for (const topic of HELP_TOPICS) {
    fromText(topic.summary, { topic: topic.id, section: '' });
    if (topic.footnote) fromText(topic.footnote, { topic: topic.id, section: '' });
    for (const s of topic.sections) {
      let part: string | undefined;
      for (const b of s.blocks) {
        if (b.kind === 'mehr') part = b.id;
        const at = { topic: topic.id, section: s.id, ...(part ? { part } : {}) };
        if (b.kind === 'links') for (const l of b.links) out.push({ ...l, from: 'button', ...at });
        for (const text of blockTexts(b)) fromText(text, at);
      }
      const forum = s.forum !== undefined ? forumLink(s.forum) : undefined;
      if (forum) out.push({ label: forum.title, href: forum.url, from: 'forum', topic: topic.id, section: s.id });
    }
  }
  return out;
}

/** The written texts of a block (generated blocks have none here). */
export function blockTexts(b: HelpBlock): string[] {
  switch (b.kind) {
    case 'p':
    case 'h3':
    case 'note':
      return [b.text];
    case 'command':
      return [b.text, b.command];
    case 'steps':
    case 'list':
    case 'checks':
      return b.items;
    case 'links':
      return b.links.map((l) => l.label);
    case 'bild':
    case 'foto':
      return [b.caption];
    case 'mehr':
      return [b.title];
    default:
      return [];
  }
}
