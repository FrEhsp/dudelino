// Wohin ein Link der Hilfe in der GTK-App führt. Ohne GTK, damit ein Prüfskript alle Links der Hilfe
// durchgehen kann (werk/hilfelinks.mjs): Jede Adresse muss auf eine Hilfeseite, eine Aktion des Fensters
// oder eine Webseite zeigen.
import { parseHash } from '../../src/app/router';
import { isExternal } from '../../src/features/help/topics';

/** #/werkstatt/<werkzeug> → Aktion des Fensters (win.<aktion>, main.ts). */
export const WERKZEUGE: Record<string, string> = {
  logbuch: 'logbuch',
  ansagen: 'ansagen',
  einstellen: 'box_einstellen',
  kartenleser: 'kartenleser',
  firmware: 'firmware',
  testen: 'boxtest',
  tasten: 'teile',
  teile: 'teile',
  loetplan: 'loetplan',
  usb: 'usbhilfe',
  bedienkarte: 'tastenzettel',
  tastenzettel: 'tastenzettel',
  tastensticker: 'tastensticker',
  spezialkarten: 'spezialkarten',
  viele: 'viele_karten',
  pruefen: 'pruefen',
  'neu-aufbauen': 'neu_aufbauen',
  umziehen: 'umziehen',
  zurueckspielen: 'zurueckspielen',
  kopieren: 'kopieren',
  cover: 'alle_cover',
  inhaltsliste: 'inhaltsliste',
};

export type HilfeZiel =
  | { art: 'extern'; url: string }
  | { art: 'wort'; id: string }
  | { art: 'hilfe'; id?: string }
  | { art: 'aktion'; aktion: string; ersatz?: string }
  | { art: 'start' }
  | { art: 'sticker' }
  | { art: 'unbekannt'; href: string };

/** Das Ziel eines Links: extern, Wörterbuch, Hilfeseite, eine Aktion des Fensters oder „Meine Box“. */
export function hilfeZiel(href: string): HilfeZiel {
  if (isExternal(href)) return { art: 'extern', url: href };
  if (href.startsWith('glossar:')) return { art: 'wort', id: href.slice(8) };
  if (!href.startsWith('#')) return { art: 'unbekannt', href };
  const r = parseHash(href);
  switch (r.page) {
    case 'help': return { art: 'hilfe', id: r.topic };
    case 'workshop': {
      if (!r.tool) return { art: 'aktion', aktion: 'werkstatt', ersatz: 'bastler' };
      const a = WERKZEUGE[r.tool];
      return a ? { art: 'aktion', aktion: a } : { art: 'unbekannt', href };
    }
    case 'add': return { art: 'aktion', aktion: 'hinzufuegen' };
    case 'sources': return { art: 'aktion', aktion: 'entdecken' };
    case 'cards': case 'karte': return { art: 'aktion', aktion: 'karte' };
    case 'sticker': return { art: 'sticker' };
    case 'settings': return { art: 'aktion', aktion: 'einstellungen' };
    case 'box': return href.replace(/^#\/?/, '') === '' ? { art: 'start' } : { art: 'unbekannt', href };
    default: return { art: 'unbekannt', href };
  }
}
