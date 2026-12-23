// Box testen: Kartenleser (wie ReaderTestTool.tsx in 0.7.4). Die Prüfung macht ReaderTest aus 0.7.4,
// hier nur die Seiten: verbinden, Kartenleser prüfen, Karten testen, Ergebnis.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { effect } from '@preact/signals';
import { logSession } from '../../src/features/workshop/logsession';
import { hasBootFacts } from '../../src/features/workshop/boxfacts';
import { ReaderTest, cardLabel, cardStats, cardTypeText, cardVerdict, failureText, overallVerdict, rateText, readerChipNote, readerText, resultOf, resultText } from '../../src/features/workshop/readertest';
import { anschlussFreigeben, verbindenGruppe, seiteAbbauen } from './bastler';
import { beimWeg } from './weg';
import { anleitungZeile } from './ziffer';

const fehlerText = (e: any) => (e?.message ?? String(e));
export const ICON = { ok: ['emblem-ok-symbolic', 'success'], warn: ['dialog-warning-symbolic', 'warning'], error: ['dialog-error-symbolic', 'error'], neutral: ['dialog-information-symbolic', 'dim-label'] };
const AUSGANG = { read: 'Gelesen.', 'bad-version': 'Gelesen.', foreign: 'Gelesen.', unreadable: 'Bemerkt, aber die Box konnte die Karte nicht lesen.', missed: 'Nicht bemerkt.', skipped: 'Zu kurz aufgelegt, oder die Box war beschäftigt. Diese Runde zählt nicht, sie kommt noch einmal.' };

let test = new ReaderTest();

/** Ein Kasten wie eine Karte: Symbol, Überschrift, Text. */
export function kopf(titel: string, text: string, ton?: string, ueber?: string) {
  const g = new Adw.PreferencesGroup();
  const box = new Gtk.Box({ spacing: 14, margin_bottom: 6 });
  if (ton) { const [i, k] = ICON[ton]; box.append(new Gtk.Image({ icon_name: i, pixel_size: 32, css_classes: [k], valign: Gtk.Align.START })); }
  const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, hexpand: true });
  if (ueber) v.append(new Gtk.Label({ label: ueber, xalign: 0, css_classes: ['caption-heading', 'dim-label'] }));
  v.append(new Gtk.Label({ label: titel, xalign: 0, wrap: true, css_classes: ['title-3'] }));
  if (text) v.append(new Gtk.Label({ label: text, xalign: 0, wrap: true }));
  box.append(v);
  g.add(box);
  return g;
}
export function knoepfe(...b: Gtk.Widget[]) {
  const box = new Gtk.Box({ spacing: 8, margin_top: 8 });
  for (const x of b) box.append(x);
  const g = new Adw.PreferencesGroup(); g.add(box);
  return g;
}
export function knopf(label: string, fn: () => void, haupt = false) {
  const b = new Gtk.Button({ label, css_classes: haupt ? ['suggested-action', 'pill'] : ['pill'] });
  b.connect('clicked', fn);
  return b;
}

export function kartenleser(f: Fenster) {
  const seite = new Adw.PreferencesPage();
  let gruppen = [], schluessel = '', fortschritt = null, name = '';
  const verbinden = verbindenGruppe(f, { ohneTitel: true }); // „Schritt 1 von 4: Box verbinden“ steht schon darüber (Audit 0.4.8, L15)
  const neu = () => { const t = new ReaderTest(); if (logSession.link.peek().kind === 'connected') { t.connected(Date.now()); if (hasBootFacts(logSession.book.info)) t.seed(logSession.book.info); } test = t; name = ''; zeichne(true); };
  const neuStart = async () => { test.restartRequested(Date.now()); zeichne(); try { await logSession.restartBox(); } catch (e) { f.meldung(`Der Neustart hat nicht geklappt: ${fehlerText(e)}`); } };
  const add = (g) => { seite.add(g); gruppen.push(g); };
  const ratschlag = (a, summary?) => {
    add(kopf(a.title, a.text, a.tone, summary));
    if (a.steps.length) { const g = new Adw.PreferencesGroup({ title: 'Was jetzt?' }); a.steps.forEach((s, i) => g.add(anleitungZeile(i + 1, s))); add(g); }
    for (const n of a.notes) { const g = new Adw.PreferencesGroup(); const r = new Adw.ActionRow({ title: n, title_lines: 0, use_markup: false }); r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] })); g.add(r); add(g); }
  };
  const kartenListe = (titel, nur?) => {
    const g = new Adw.PreferencesGroup({ title: titel });
    test.cards.forEach((card, i) => {
      if (nur && !nur.includes(i)) return;
      const v = cardVerdict(card, test.box), s = cardStats(card), typ = cardTypeText(card), fail = failureText(card);
      const r = new Adw.ActionRow({ title: `${card.name || `Karte ${i + 1}`}${typ ? ` · ${typ}` : ''}`, subtitle: [v.title, v.text, fail].filter(Boolean).join('\n'), subtitle_lines: 0, use_markup: false });
      const [ic, k] = ICON[v.tone]; r.add_prefix(new Gtk.Image({ icon_name: ic, css_classes: [k] }));
      r.add_suffix(new Gtk.Label({ label: s.total ? `${rateText(card)} gelesen` : 'nicht gezählt', css_classes: ['numeric', k] }));
      g.add(r);
    });
    add(g);
  };

  const zeichne = (zwingend = false) => {
    const t = test, p = t.phase, link = logSession.link.value, live = link.kind === 'connected';
    const card = 'card' in p ? t.cards[p.card] : null;
    const k = [p.kind, 'card' in p && p.card, live, t.interrupted, t.poweredOff, card?.rounds.length, t.last?.outcome, t.cards.length, link.kind].join('|');
    // Nur der Balken ändert sich: dann nicht neu bauen (sonst springt der Fokus).
    if (!zwingend && k === schluessel) { if (fortschritt) { const left = t.remaining(Date.now()); fortschritt.fraction = left ?? 0; fortschritt.visible = left !== undefined; } return; }
    schluessel = k; fortschritt = null;
    for (const g of gruppen.splice(0)) seite.remove(g);
    const keineKarten = p.kind === 'results' && !t.cards.length;
    const schritte = keineKarten ? ['Box verbinden', 'Kartenleser prüfen', 'Ergebnis'] : ['Box verbinden', 'Kartenleser prüfen', 'Karten testen', 'Ergebnis'];
    const schritt = p.kind === 'results' ? schritte.length - 1 : !live || p.kind === 'connect' ? 0 : p.kind.startsWith('reader') ? 1 : 2;
    seite.title = '';
    const sg = new Adw.PreferencesGroup({ title: `Schritt ${schritt + 1} von ${schritte.length}: ${schritte[schritt]}` });
    add(sg);
    if (t.poweredOff && live && p.kind !== 'results') {
      const g = kopf('Die Box hat sich ausgeschaltet', 'Einschalten und die Karte noch einmal testen.', 'warn'); add(g);
      add(knoepfe(knopf('Box neu starten', neuStart)));
    }
    if (p.kind === 'results') {
      const r = resultOf(t);
      ratschlag(overallVerdict(r), `Kartenleser: ${readerText(r)}`);
      add(knoepfe(knopf('Ergebnis kopieren', () => { f.win.get_clipboard().set(resultText(r, t.rounds, Date.now())); f.meldung('Ergebnis kopiert'); }, true), knopf('Noch einmal testen', neu)));
      if (t.cards.length) kartenListe('Karten');
      const g = new Adw.PreferencesGroup({ title: 'Was der Test nicht sieht', description: 'Nur Fehler, die gerade passieren.' });
      add(g);
    } else if (!live) {
      if (p.kind === 'connect' && !t.cards.length) {
        const g = new Adw.PreferencesGroup({ title: 'So geht der Test', description: `Es wird nichts geschrieben. 2 bis ${t.maxCards} Karten bereitlegen.` });
        ['Box per USB verbinden.', `Jede Karte ${t.rounds}-mal auflegen und abnehmen.`].forEach((s, i) => g.add(anleitungZeile(i + 1, s)));
        add(g);
      }
      if (t.interrupted) add(kopf('Die Verbindung zur Box war weg', 'Neu verbinden und die Karte noch einmal testen.', 'warn'));
      if (verbinden.get_parent()) (verbinden.get_parent() as Gtk.Box).remove?.(verbinden);
      seite.add(verbinden); gruppen.push(verbinden);
    } else if (p.kind === 'reader-check' || p.kind === 'connect') {
      const g = kopf('Die Box startet …', '');
      g.add(new Gtk.Spinner({ spinning: true, halign: Gtk.Align.START, width_request: 24, height_request: 24 }));
      add(g);
    } else if (p.kind === 'reader-missed') {
      add(kopf('Die Box ist nicht neu gestartet', t.restarts ? 'Box aus- und einschalten, USB-Kabel stecken lassen.' : 'Box neu starten.'));
      add(knoepfe(knopf('Box neu starten', neuStart, true), knopf('Ohne Prüfung weiter', () => { t.skipReaderCheck(); zeichne(); })));
    } else if (p.kind === 'reader-done') {
      const r = t.reader;
      if (r.state === 'broken') { ratschlag(overallVerdict(resultOf(t))); add(knoepfe(knopf('Noch einmal prüfen', neuStart, true), knopf('Zum Ergebnis', () => { t.finish(); zeichne(); }))); }
      else if (t.cardsUntestable) { ratschlag(overallVerdict(resultOf(t))); const b = new Gtk.Button({ label: 'Box-Logbuch öffnen', css_classes: ['pill'], action_name: 'win.logbuch' }); add(knoepfe(b)); }
      else {
        const known = r.state !== 'unknown';
        add(kopf(known ? 'Der Kartenleser antwortet' : 'Keine Meldung vom Kartenleser', r.state === 'ok' ? `${r.chip}` : r.state === 'warn' ? `${readerChipNote(r) ?? ''}` : 'Testen geht trotzdem.', r.state === 'ok' ? 'ok' : r.state === 'warn' ? 'warn' : 'neutral'));
        add(knoepfe(knopf('Karten testen', () => { t.startCards(); zeichne(); }, true), ...(known ? [] : [knopf('Box neu starten', neuStart)])));
      }
    } else if (p.kind === 'card-ready') {
      const erste = p.card === 0;
      const g = kopf(`Karte ${p.card + 1}`, `${t.rounds}-mal auflegen und abnehmen.`);
      add(g);
      if (t.interrupted) add(kopf('Die Verbindung zur Box war kurz weg', 'Karte noch einmal testen.', 'warn'));
      if (erste) {
        const tg = new Adw.PreferencesGroup({ title: 'Tipps' });
        for (const s of ['Box leise stellen.', 'Nur Karten mit Musik, keine leere Karte, keine Admin-Karte.']) tg.add(new Adw.ActionRow({ title: s, title_lines: 0, use_markup: false }));
        add(tg);
      }
      const ng = new Adw.PreferencesGroup({ description: '' });
      const e = new Adw.EntryRow({ title: 'Name der Karte (freiwillig), z. B. Feuerwehr', text: name });
      const los = () => { t.startCard(e.text.trim(), Date.now()); name = ''; zeichne(); };
      e.connect('changed', () => (name = e.text));
      e.connect('entry-activated', los);
      ng.add(e); add(ng);
      add(knoepfe(knopf('Los', los, true), ...(t.cards.length ? [knopf('Fertig, zum Ergebnis', () => { t.finish(); zeichne(); })] : [])));
    } else if (p.kind === 'card-done') {
      const v = cardVerdict(card, t.box), menu = ['blank', 'admin', 'busy'].includes(card.stop), more = t.cards.length < t.maxCards;
      add(kopf(`${cardStats(card).total ? `${rateText(card)} gelesen: ` : ''}${v.title}`, v.text, v.tone, cardLabel(card, p.card)));
      if (menu) { add(kopf('Die Box ist vielleicht in einem Menü', 'Vor der nächsten Karte neu starten.', 'neutral')); add(knoepfe(knopf('Box neu starten', neuStart))); }
      if (!more) add(kopf(`Das waren ${t.maxCards} Karten`, 'Mehr gehen in einem Test nicht.'));
      add(knoepfe(...(more ? [knopf('Nächste Karte testen', () => { t.nextCard(); zeichne(); }, true)] : []), knopf('Fertig, zum Ergebnis', () => { t.finish(); zeichne(); }, !more), knopf('Diese Karte noch einmal', () => { t.repeatCard(Date.now()); zeichne(); })));
    } else if (card) {
      // Eine Runde: auflegen, lesen, wegnehmen.
      const runde = Math.min(card.rounds.length + 1, t.rounds);
      const last = t.last?.card === p.card ? t.last.outcome : undefined;
      const [sag, sub] = p.kind === 'clear' ? ['Karte abnehmen.', ''] : p.kind === 'lay' ? ['Karte auflegen.', ''] : p.kind === 'reading' ? ['Die Box liest die Karte …', 'Liegen lassen.'] : ['Karte abnehmen.', ''];
      const g = new Adw.PreferencesGroup({ title: cardLabel(card, p.card), description: `Runde ${runde} von ${t.rounds}` });
      const punkte = new Gtk.Box({ spacing: 6, margin_bottom: 10 });
      for (let i = 0; i < t.rounds; i++) {
        const r = card.rounds[i];
        const zeichen = !r ? String(i + 1) : r.outcome === 'missed' ? '–' : r.outcome === 'unreadable' ? '!' : '✓';
        const k = !r ? (i === card.rounds.length ? ['accent'] : ['dim-label']) : r.outcome === 'missed' ? ['error'] : r.outcome === 'unreadable' ? ['warning'] : ['success'];
        punkte.append(new Gtk.Label({ label: zeichen, css_classes: ['title-4', 'card', ...k], width_request: 36, height_request: 36 }));
      }
      g.add(punkte);
      if (last && (p.kind === 'lay' || p.kind === 'remove' || p.kind === 'clear')) g.add(new Gtk.Label({ label: AUSGANG[last], xalign: 0, wrap: true, css_classes: [last === 'missed' ? 'error' : last === 'unreadable' ? 'warning' : last === 'skipped' ? 'dim-label' : 'success'] }));
      g.add(new Gtk.Label({ label: sag, xalign: 0, wrap: true, css_classes: ['title-1'], margin_top: 6 }));
      g.add(new Gtk.Label({ label: sub, xalign: 0, wrap: true, css_classes: ['dim-label'] }));
      fortschritt = new Gtk.ProgressBar({ margin_top: 10, visible: false });
      g.add(fortschritt);
      add(g);
      if (last === 'skipped') { add(kopf('Karte liegen lassen', 'Passiert das öfter, ist die Box vielleicht in einem Menü: neu starten.', 'neutral')); add(knoepfe(knopf('Box neu starten', neuStart))); }
      add(knoepfe(knopf('Karte abbrechen', () => { t.cancelCard(); zeichne(); })));
    }
    const frueher = p.kind === 'results' ? [] : t.cards.map((_, i) => i).filter((i) => !('card' in p) || i !== p.card);
    if (frueher.length) kartenListe('Bisher getestet', frueher);
  };

  // Zeilen der Box an den Test geben (wie useFeed).
  let book = logSession.book, lastId = book.entries.length ? book.entries[book.entries.length - 1].id : 0;
  let linked = logSession.link.peek().kind === 'connected';
  if (linked) { test.connected(Date.now()); if (hasBootFacts(book.info)) test.seed(book.info); }
  const aus1 = effect(() => {
    const now = logSession.link.value.kind === 'connected';
    if (now === linked) { GLib.idle_add(0, () => { zeichne(); return false; }); return; }
    linked = now;
    if (now) test.connected(Date.now()); else test.disconnected();
    GLib.idle_add(0, () => { zeichne(); return false; });
  });
  const aus2 = effect(() => {
    void logSession.revision.value;
    const b = logSession.book;
    if (b !== book) { book = b; lastId = 0; }
    const entries = b.entries;
    let i = entries.length;
    while (i > 0 && entries[i - 1].id > lastId) i--;
    let changed = false;
    for (; i < entries.length; i++) { const e = entries[i]; lastId = e.id; if (e.kind === 'line' && test.observe(e.text, e.time ?? Date.now())) changed = true; }
    if (changed) GLib.idle_add(0, () => { zeichne(); return false; });
  });
  // Die Uhr läuft nur, solange die Seite zu sehen ist (Audit 0.4.5, T5). Liegt eine andere Seite darüber
  // (Logbuch), geht der Test beim Zurückkommen weiter; erst beim Schließen ist alles weg.
  let uhr = 0;
  const uhrAn = () => { if (!uhr) uhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => { test.tick(Date.now()); zeichne(); return true; }); };
  const uhrAus = () => { if (uhr) GLib.source_remove(uhr); uhr = 0; };
  uhrAn();

  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite);
  const page = new Adw.NavigationPage({ title: 'Kartenleser testen', child: tv, tag: 'box-test-leser' });
  page.connect('showing', () => { uhrAn(); zeichne(); });
  page.connect('hidden', () => { uhrAus(); anschlussFreigeben(f); });
  beimWeg(page, () => { uhrAus(); aus1(); aus2(); test.disconnected(); });
  seiteAbbauen(page); // Audit 0.4.8, T1/F2
  f.nav.push(page);
  zeichne(true);
  return page;
}
