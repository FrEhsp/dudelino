// „USB an die Box“ (UsbPanel.tsx in 0.7.4) für „Karte einrichten“ und „Viele Karten auf einmal“: Box per USB
// verbinden, sie sagt, ob sie Karten selbst schreibt (WRITECARD), dann schreibt sie eine Karte nach der anderen.
// Die Schritte macht UsbCardWriter aus 0.7.4; Texte ohne Anrede.
// Die Verbindung bleibt, solange die Seite den Weg zeigt (Audit R3 Sticker 1): „Andere Karte“, eine andere
// Abspielart oder eine andere Auswahl bauen nur den Auftrag neu, die Box wird nicht neu verbunden.
import type { Fenster } from './main';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { effect } from '@preact/signals';
import { plat, profile, settings } from '../../src/app/state';
import { describeCard } from '../../src/core/tonuino/modes';
import { ADMIN_MODE } from '../../src/core/tonuino/card';
import { logSession } from '../../src/features/workshop/logsession';
import { boxWritesCards } from '../../src/features/workshop/writeability';
import { UsbCardWriter } from '../../src/features/cards/usbwrite';
import { anschlussFreigeben, verbindenGruppe } from './bastler';
import { karteGemerkt } from './kartenstand';

/** Gibt es den Weg „USB an die Box“ hier (nur für eine Box, die Karten schreibt; Audit 0.4.8, 8a)? */
export function usbMoeglich() {
  return !!plat().capabilities.serial && (boxWritesCards.value || logSession.writeAbility.value === 'yes' || settings.value.cardMethod === 'usb');
}

const PROBLEM = {
  'no-answer': ['Die Box hat nicht reagiert', 'Sie nimmt den Auftrag nur ohne Musik und ohne Karte auf der Box.'],
  refused: ['Die Box hat die Karte abgelehnt', 'Ordner, Titel oder Bereich passen für die Box nicht.'],
  failed: ['Die Karte wurde nicht beschrieben', 'Karte mittig auflegen und liegen lassen, bis die Box „OK“ sagt. Sonst eine andere Karte nehmen.'],
  cancelled: ['Abgebrochen', ''],
  interrupted: ['Die Box ist neu gestartet', 'Dabei ging der Auftrag verloren.'],
  'send-failed': ['Die Box ist nicht mehr verbunden', ''],
  'not-possible': ['Diese Karte geht so nicht', ''],
};

export interface UsbWegTeile {
  weg: any; dazu: (w: any) => any; fuss: any; rechts: any;
  knopf: (label: string, haupt?: boolean) => any; unten: (...k: any[]) => void;
  textZeile: (t: string, unter?: string, kl?: string) => any;
  /** Die Seite, auf der der Weg steht: solange sie im Stapel ist und den Weg zeigt, bleibt die Box verbunden. */
  seite: any;
}

/**
 * Den Weg zeigen. `karten`: { key, title, data, folder? } (`folder`: die Karte dieses Ordners, wird gemerkt). `naechste`: nur bei einer Karte, für „Nächste Karte: …“ nach dem
 * Schreiben (Beschriftung und was es tut), oder null.
 * Gibt `stop(behalten)` zurück: behalten = die Seite zeigt gleich wieder diesen Weg, die Box bleibt verbunden.
 */
export function usbWeg(f: Fenster, t: UsbWegTeile, karten: any[], naechste?: () => { label: string; tun: () => void } | null) {
  const { weg, dazu, fuss, rechts, knopf, unten, textZeile } = t;
  t.seite._usbAn = true;
  weg.title = 'So geht’s';
  const eine = karten.length === 1;
  const writer = new UsbCardWriter(karten.map((k, i) => ({ key: k.key ?? `karte-${i}`, title: k.title, data: k.data })), { send: (l) => logSession.send(l), onLine: (l) => logSession.onLine(l) });
  const zustand = dazu(textZeile(''));
  const spinner = new Gtk.Spinner({ spinning: true, valign: Gtk.Align.CENTER });
  zustand.add_suffix(spinner);
  let gruppe = null;
  const knopfe = (...k) => { for (let c = fuss.get_first_child(); c; c = fuss.get_first_child()) fuss.remove(c); fuss.visible = false; for (const [l, tun, haupt] of k) { const b = knopf(l, haupt); b.connect('clicked', tun); unten(b); } };
  const fragen = () => logSession.checkWriteAbility();
  const vor = (i: number) => (eine ? '' : `Karte ${i + 1} von ${karten.length}: `);
  const offen = () => writer.cards.filter((c) => { const o = writer.outcomes.get(c.key); return o !== 'written' && o !== 'checked' && !UsbCardWriter.problemOf(c.data); }).length;
  const zeichne = () => {
    const link = logSession.link.value, ab = logSession.writeAbility.value;
    const verbunden = link.kind === 'connected';
    // Verbinden wie im Box-Logbuch, als eigene Gruppe unter „So geht’s“.
    if (!verbunden && !gruppe) { gruppe = verbindenGruppe(f, { ohneKnopf: true }); rechts.append(gruppe); }
    if (verbunden && gruppe) { rechts.remove(gruppe); gruppe = null; }
    spinner.visible = false; zustand.subtitle = ''; zustand.remove_css_class('warning');
    if (!verbunden) {
      // Eine Karte, die über USB nicht geht (z. B. Spezialkarte), sagt es schon vor dem Verbinden (Audit R3 Sticker 2).
      const warum = eine ? UsbCardWriter.problemOf(karten[0].data) : undefined;
      zustand.visible = weg.visible = !!warum;
      if (warum) { zustand.title = 'Diese Karte geht über USB nicht'; zustand.subtitle = warum; zustand.add_css_class('warning'); }
      // „Verbinden“ unten wie jeder Hauptknopf (Audit 0.4.9, Layout N7).
      const los = gruppe._los;
      knopfe([los.label, () => los.emit('clicked'), true]);
      const b = fuss.get_first_child();
      los.bind_property('label', b, 'label', GObject.BindingFlags.SYNC_CREATE);
      los.bind_property('sensitive', b, 'sensitive', GObject.BindingFlags.SYNC_CREATE);
      return;
    }
    zustand.visible = weg.visible = true;
    if (ab === 'checking') { spinner.visible = true; zustand.title = 'Die Box wird gefragt, ob sie Karten schreibt …'; knopfe(); return; }
    if (ab !== 'yes') {
      zustand.title = ab === 'no' ? 'Diese Box schreibt keine Karten' : ab === 'busy' ? 'Die Box spielt gerade oder ist in ihrem Menü' : 'Noch unbekannt, ob die Box Karten schreibt';
      zustand.subtitle = ab === 'no' ? 'Dafür braucht sie die Firmware mit „Karten über die Box beschreiben“ (Firmware aufspielen, Extras).' : ab === 'busy' ? 'Musik mit Play/Pause anhalten, Karte von der Box nehmen.' : '';
      if (ab === 'no') zustand.add_css_class('warning');
      knopfe(['Noch einmal fragen', fragen, false]);
      return;
    }
    const st = writer.step;
    const i = 'index' in st ? st.index : 0;
    const it = writer.cards[i];
    const was = it ? describeCard(it.data, profile.value) : '';
    const o = it && writer.outcomes.get(it.key);
    const admin = it?.data.mode === ADMIN_MODE && it?.data.folder === 0;
    const ruhe = admin ? 'Die Box öffnet jetzt das Admin-Menü: Karte abnehmen, Play/Pause lang drücken, bis die Box „OK, ich habe den Vorgang abgebrochen.“ sagt.'
      : 'Die Box spielt die Karte jetzt ab: Musik mit Play/Pause anhalten, Karte abnehmen.';
    switch (st.kind) {
      case 'idle': {
        if (eine) {
          const warum = UsbCardWriter.problemOf(karten[0].data);
          zustand.title = warum ? 'Diese Karte geht über USB nicht' : 'Box schreibt die Karte';
          zustand.subtitle = warum ?? 'Vorher: Musik anhalten, keine Karte auf der Box.';
          if (warum) zustand.add_css_class('warning');
          knopfe(['Karte beschreiben', () => void writer.start(0), true]);
          fuss.get_first_child().sensitive = !warum;
          return;
        }
        const n = offen(), nicht = karten.filter((k) => UsbCardWriter.problemOf(k.data)).length;
        zustand.title = n ? (n === 1 ? '1 Karte offen' : `${n} Karten offen`) : 'Alle Karten sind beschrieben';
        zustand.subtitle = [n ? 'Vorher: Musik anhalten, keine Karte auf der Box.' : '', nicht ? `${nicht === 1 ? '1 Karte geht' : `${nicht} Karten gehen`} über USB nicht.` : ''].filter(Boolean).join(' ');
        knopfe([n === karten.length - nicht ? 'Karten beschreiben' : 'Weiter beschreiben', () => void writer.next(), true]);
        fuss.get_first_child().sensitive = n > 0;
        return;
      }
      case 'starting': spinner.visible = true; zustand.title = `${vor(i)}„${it.title}“ geht an die Box …`; knopfe(['Abbrechen', () => void writer.cancel(), false]); return;
      case 'place': spinner.visible = true; zustand.title = `${vor(i)}Karte auf die Box legen`; zustand.subtitle = 'Liegen lassen, bis die Box „OK“ sagt. Die Box überschreibt die Karte ohne Frage.'; knopfe(['Abbrechen', () => void writer.cancel(), false]); return;
      case 'remove': zustand.title = `${vor(i)}Geschrieben. Karte von der Box nehmen.`; knopfe(['Abbrechen', () => void writer.cancel(), false]); return;
      case 'check':
        if (st.how === 'log' && !st.result) { spinner.visible = true; zustand.title = `${vor(i)}Zum Prüfen Karte noch einmal auflegen`; knopfe(['Ohne Prüfen weiter', () => void writer.next(), false]); return; }
        if (st.how === 'listen' && o === 'written') { zustand.title = `${vor(i)}Spielt die Box das Richtige?`; zustand.subtitle = `Karte zum Prüfen noch einmal auflegen. Soll: ${was}`; knopfe(['Nein', () => writer.confirmCheck(false), false], ['Ja, stimmt', () => writer.confirmCheck(true), true]); return; }
        {
          const stimmt = st.how === 'log' ? st.result?.kind === 'match' : o === 'checked';
          zustand.title = stimmt ? `${vor(i)}Stimmt. Auf der Karte: ${was}` : st.how === 'log' ? `${vor(i)}Auf der Karte steht etwas anderes (${(st.result as { read?: string })?.read})` : 'Die Box spielt etwas anderes';
          zustand.subtitle = ruhe;
          if (!stimmt) zustand.add_css_class('warning');
          const weiter = !eine && offen() > 0 ? 'Nächste Karte' : 'Fertig';
          if (stimmt) knopfe([weiter, () => void writer.next(), true]);
          else knopfe([weiter, () => void writer.next(), false], ['Noch einmal schreiben', () => void writer.start(i), true]);
        }
        return;
      case 'problem': {
        const [tt, x] = PROBLEM[st.problem] ?? ['Das hat nicht geklappt', ''];
        zustand.title = `${vor(i)}${tt}`; zustand.subtitle = [x, st.detail].filter(Boolean).join(' '); zustand.add_css_class('warning');
        if (st.problem !== 'not-possible') knopfe(['Noch einmal versuchen', () => void writer.start(i), true]);
        else if (eine) knopfe(['Zurück', () => writer.reset(), false]);
        else knopfe(['Überspringen', () => void writer.next(), true]);
        return;
      }
      case 'done': {
        if (eine) {
          const ok = o === 'written' || o === 'checked';
          zustand.title = ok ? 'Die Karte ist beschrieben' : 'Die Karte ist nicht beschrieben';
          // Weiter mit der nächsten Karte wie beim NFC-Leser (Audit R3 Sticker 1).
          const n = ok ? naechste?.() : null;
          knopfe(['Noch einmal', () => writer.reset(), false], ...(n ? [[n.label, n.tun, true]] : []));
          return;
        }
        const gut = writer.cards.filter((c) => { const x = writer.outcomes.get(c.key); return x === 'written' || x === 'checked'; }).length;
        zustand.title = gut === karten.length ? 'Alle Karten sind beschrieben' : `${gut} von ${karten.length} Karten beschrieben`;
        knopfe(['Zur Übersicht', () => writer.reset(), false]);
        return;
      }
    }
  };
  const gemerkt = new Set();
  const ohr = writer.onChange(() => {
    writer.cards.forEach((c, i) => { const o = writer.outcomes.get(c.key); if ((o === 'written' || o === 'checked') && karten[i].folder && !gemerkt.has(c.key)) { gemerkt.add(c.key); karteGemerkt(karten[i].folder); } });
    zeichne();
  });
  const aus = effect(() => { void logSession.link.value; void logSession.writeAbility.value; zeichne(); });
  const uhr = setInterval(() => writer.tick(), 200);
  return {
    laeuft: () => writer.running,
    stop: (behalten = false) => {
      ohr(); aus(); clearInterval(uhr);
      // Weg von der Seite, während die Box auf die Karte wartet: sie hört auf zu warten (UsbPanel.tsx).
      if (writer.running) void writer.cancel();
      writer.dispose();
      if (gruppe) { rechts.remove(gruppe); gruppe = null; }
      if (!behalten) { t.seite._usbAn = false; anschlussFreigeben(f); }
    },
  };
}
