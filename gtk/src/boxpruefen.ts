// Box testen: der geführte Test einer frisch gelöteten Box (wie BoxTestTool.tsx in 0.7.4).
// Die Logik ist BoxTest aus 0.7.4. Statt der gezeichneten Box zeigt eine Liste jedes Teil grün oder rot.
import type { Fenster } from './main';
import { USB_HELP_TITLE } from './usbhilfe';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { logSession } from '../../src/features/workshop/logsession';
import { hasBootFacts } from '../../src/features/workshop/boxfacts';
import { clockTime } from '../../src/features/workshop/logbook';
import { eintragArt, folgeLog } from '../../src/features/workshop/boxwatch';
import { stellenText, TEIL_NAMEN } from '../../src/features/workshop/boxbefund';
import { ausstattungAus, BoxTest, SCHRITT_NAMEN } from '../../src/features/workshop/boxtest';
import { loetplanWahl, PLATINEN_NAMEN } from '../../src/features/workshop/loetplan';
import { anschlussFreigeben, verbindenGruppe, seiteAbbauen } from './bastler';
import { kopf, knoepfe, knopf, ICON } from './leser';
import { menueMitTipp } from './weg';

const fehlerText = (e: any) => (e?.message ?? String(e));
let test = new BoxTest(ausstattungAus(loetplanWahl.peek()));

const EXTRA_FRAGE = {
  ring: ['Leuchtet der LED-Ring?', 'Wartet die Box, pulsiert er grün. Spielt sie, läuft ein Regenbogen.'],
  knopf: ['Am Lautstärke-Knopf drehen.', 'Die Zahl unten muss sich ändern.'],
  akku: ['Der Akku', 'USB-Kabel stecken lassen.'],
};
const STATUS_ICON = { ok: ICON.ok, fehler: ICON.error, offen: ['content-loading-symbolic', 'dim-label'] };

export function boxTesten(f: Fenster) {
  const seite = new Adw.PreferencesPage();
  const verbinden = verbindenGruppe(f);
  let gruppen = [];
  const add = (g) => { seite.add(g); gruppen.push(g); };
  let geplant = 0;
  const bump = () => { if (geplant) return; geplant = GLib.idle_add(0, () => { geplant = 0; zeichne(); return false; }); };
  const tu = (fn) => () => { fn(test); bump(); };
  const neuStart = async () => { try { await logSession.restartBox(); } catch (e) { f.meldung(`Der Neustart hat nicht geklappt: ${fehlerText(e)}`); } };
  const neu = () => {
    const t = new BoxTest(ausstattungAus(loetplanWahl.peek()));
    if (logSession.connected) { t.verbindet(Date.now()); if (hasBootFacts(logSession.book.info)) t.kennt(logSession.book.info); }
    test = t; bump();
  };

  const say = (g, main, sub?) => {
    g.add(new Gtk.Label({ label: main, xalign: 0, wrap: true, css_classes: ['title-2'] }));
    if (sub) g.add(new Gtk.Label({ label: sub, xalign: 0, wrap: true, css_classes: ['dim-label'], margin_top: 4 }));
  };
  const leiste = (...w) => { const b = new Gtk.Box({ spacing: 8, margin_top: 12 }); for (const x of w) if (x) b.append(x); return b; };
  const fueller = () => new Gtk.Box({ hexpand: true });
  const nav = (t, { weiter = true, weiterText = 'Weiter', skip = null, skipText = 'Überspringen' } = {}) => leiste(
    t.position().nr > 1 ? knopf('Zurück', tu((x) => x.zurueck())) : null,
    fueller(),
    skip ? knopf(skipText, () => { skip(); bump(); }) : null,
    weiter ? knopf(weiterText, tu((x) => x.weiter()), true) : null,
  );
  const jaNein = (t, teil, ja, nein) => {
    const a = t.antworten[teil];
    const bj = knopf(ja, tu((x) => x.antwort(teil, true, Date.now())), a === true);
    const bn = knopf(nein, tu((x) => x.antwort(teil, false, Date.now())));
    if (a === false) bn.add_css_class('destructive-action');
    return leiste(bj, bn);
  };
  const lautstaerke = (g, t) => {
    if (t.lautstaerke === undefined) return;
    const b = new Gtk.Box({ spacing: 10, margin_top: 10 });
    b.append(new Gtk.Label({ label: 'Lautstärke', css_classes: ['dim-label'] }));
    b.append(new Gtk.LevelBar({ min_value: 0, max_value: 30, value: Math.min(30, t.lautstaerke), hexpand: true, valign: Gtk.Align.CENTER }));
    b.append(new Gtk.Label({ label: String(t.lautstaerke), css_classes: ['heading', 'numeric'] }));
    g.add(b);
  };

  const schritt = (g, t, live) => {
    switch (t.schritt) {
      case 'verbinden':
        say(g, t.gestartet ? 'Die Box ist verbunden.' : 'Verbunden. Die Box startet …',
          t.gestartet ? `Sie hat sich gemeldet${t.board ? `: ${t.board === 'aio' || t.board === 'aioplus' ? PLATINEN_NAMEN[t.board] : 'Arduino Nano'}, ${t.ausstattung.tasten} Tasten` : ''}.` : 'Keine Meldung: Box neu starten.');
        if (!t.gestartet) g.add(leiste(knopf('Box neu starten', neuStart)));
        g.add(nav(t, { weiterText: 'Test starten' }));
        return;
      case 'tasten': {
        if (!t.liestTasten) {
          say(g, 'Jede Taste nacheinander drücken.', 'Diese Firmware meldet Tasten nicht über USB. Reagiert die Box auf jede Taste?');
          g.add(jaNein(t, 'tasten', 'Ja, jede Taste geht', 'Eine Taste tut nichts'));
          g.add(nav(t));
          return;
        }
        const want = t.wantTaste();
        if (want?.statt) g.add(new Gtk.Label({ label: `Die Box hat „${want.statt}“ gemeldet. Noch einmal.`, xalign: 0, wrap: true, css_classes: ['warning'], margin_bottom: 6 }));
        say(g, want ? `${want.name} kurz drücken.` : 'Alle Tasten sind durch.', want?.name === 'Play/Pause' ? 'Lang drücken schaltet die Box aus.' : ''); // nur bei Play/Pause (Audit R1 Werkstatt 16)
        g.add(nav(t, { weiter: !want, skipText: 'Passiert nichts', skip: want ? () => test.passiertNichts(Date.now()) : null }));
        
        return;
      }
      case 'karte':
        say(g, 'Karte mit Musik auflegen.', '');
        if (!t.liestKarten) g.add(jaNein(t, 'leser', 'Die Box spielt', 'Es passiert nichts'));
        g.add(nav(t, { weiter: t.karteGelesen || t.teilStatus('leser') !== 'offen', skipText: 'Passiert nichts', skip: t.teilStatus('leser') === 'offen' ? () => test.passiertNichts(Date.now()) : null }));
        return;
      case 'ton':
        if (t.titelGestartet) say(g, 'Musik aus dem Lautsprecher?', `Die Box spielt Titel ${t.titelGestartet}.`);
        else say(g, 'Warten, bis die Box spielt.', '');
        lautstaerke(g, t);
        g.add(jaNein(t, 'lautsprecher', 'Ja', 'Nein, still'));
        g.add(nav(t, { weiter: t.antworten.lautsprecher !== undefined }));
        return;
      case 'kopfhoerer':
        say(g, 'Kopfhörer einstecken.', 'Kommt die Musik aus dem Kopfhörer?');
        if (t.kopfhoererGemeldet !== undefined) g.add(new Gtk.Label({ label: t.kopfhoererGemeldet ? 'Die Box hat den Kopfhörer bemerkt.' : 'Die Box meldet: kein Kopfhörer.', xalign: 0, margin_top: 6 }));
        g.add(jaNein(t, 'kopfhoerer', 'Ja, im Kopfhörer', 'Nein, nichts im Kopfhörer'));
        g.add(nav(t, { weiter: t.antworten.kopfhoerer !== undefined, skip: t.antworten.kopfhoerer === undefined ? () => { test.ueberspringe('kopfhoerer'); test.weiter(); } : null }));
        return;
      case 'extras': {
        const a = t.ausstattung, jetzt = t.extraJetzt();
        const [m, s] = jetzt ? EXTRA_FRAGE[jetzt] : ['Was ist noch eingebaut?', ''];
        say(g, m, s);
        const wahl = new Gtk.Box({ spacing: 16, margin_top: 10 });
        for (const [id, name] of [['ring', 'LED-Ring'], ['knopf', 'Lautstärke-Knopf'], ['akku', 'Akku']] as const) {
          const c = new Gtk.CheckButton({ label: name, active: !!a[id] });
          c.connect('toggled', () => { test.setzeExtra(id, c.active); bump(); });
          wahl.append(c);
        }
        g.add(wahl);
        if (jetzt === 'ring') g.add(jaNein(t, 'ring', 'Ja, er leuchtet', 'Nein, er bleibt dunkel'));
        if (jetzt === 'knopf') { lautstaerke(g, t); g.add(leiste(knopf('Die Zahl ändert sich nicht', tu((x) => x.antwort('knopf', false, Date.now()))))); }
        if (jetzt === 'akku') g.add(new Gtk.Label({ label: t.akkuVolt !== undefined ? `Akku: ${t.akkuVolt.toFixed(2).replace('.', ',')} V` : 'Diese Firmware meldet die Akkuspannung nicht.', xalign: 0, wrap: true, margin_top: 8 }));
        g.add(nav(t, { weiter: !jetzt, skip: jetzt ? () => test.ueberspringe(jetzt) : null }));
        return;
      }
      case 'wackeln': {
        const laeuft = t.wackelStart !== undefined && t.wackelEnde === undefined;
        if (!laeuft) {
          say(g, 'Wackeltest', 'Musik laufen lassen und mit einem Holzstab sanft auf Platine, Kabel und Lötstellen klopfen.');
          
          g.add(leiste(knopf('Zurück', tu((x) => x.zurueck())), fueller(), knopf('Wackeltest starten', tu((x) => x.starteWackeln(Date.now())), true)));
          return;
        }
        say(g, 'Jetzt sanft überall klopfen.', 'Platine, Kabel, Lötstellen, Kartenleser, Lautsprecher, USB-Buchse. Die Musik soll weiterlaufen.');
        g.add(leiste(fueller(), knopf('Fertig geklopft', tu((x) => x.beendeWackeln(Date.now())), true)));
        g.add(new Gtk.Label({ label: `Die Box meldet sich: ${t.zeilen} Zeilen bisher.`, xalign: 0, css_classes: ['dim-label', 'caption', 'numeric'], margin_top: 8 }));
        const log = [...t.wackelLog].reverse().slice(0, 30);
        if (!log.length) g.add(new Gtk.Label({ label: 'Bisher ist nichts ausgefallen.', xalign: 0, margin_top: 4 }));
        else {
          const lb = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE, margin_top: 8 });
          for (const e of log) {
            const r = new Adw.ActionRow({ title: e.text, title_lines: 0, use_markup: false });
            const [i, k] = e.ton === 'fehler' ? ICON.error : e.ton === 'warn' ? ICON.warn : ICON.ok;
            r.add_prefix(new Gtk.Image({ icon_name: i, css_classes: [k] }));
            r.add_suffix(new Gtk.Label({ label: clockTime(e.at), css_classes: ['numeric', 'dim-label'] }));
            lb.append(r);
          }
          g.add(lb);
        }
        return;
      }
    }
  };

  const teileGruppe = (t, ergebnis) => {
    const g = new Adw.PreferencesGroup({ title: ergebnis ? '' : 'Teile der Box' });
    const jetzt = ergebnis ? undefined : t.teilJetzt();
    for (const x of t.teile()) {
      if (ergebnis && x.status === 'aus') continue;
      const { wort, hinweis } = t.teilWort(x.id);
      const r = new Adw.ActionRow({ title: TEIL_NAMEN[x.id] + (x.id === jetzt ? ' · jetzt' : ''), use_markup: false });
      const [i, k] = hinweis ? ICON.warn : (STATUS_ICON[x.status] ?? STATUS_ICON.offen);
      r.add_prefix(new Gtk.Image({ icon_name: i, css_classes: [k] }));
      r.add_suffix(new Gtk.Label({ label: wort, css_classes: ['dim-label'] }));
      if (x.id === jetzt) r.add_css_class('accent');
      g.add(r);
    }
    return g;
  };

  const stellen = (t, list) => {
    const g = new Adw.PreferencesGroup({ title: 'Prüfen' });
    const platine = t.ausstattung.platine;
    for (const b of list) {
      const teile = [b.text];
      if (b.stellen.length) teile.push(`Stelle: ${stellenText(b.stellen, platine)}${b.stellen.some((s) => s.startsWith('nano:')) ? ' (nach dem Aufdruck am Nano)' : ''}.`);
      const r = new Adw.ActionRow({ title: b.titel + (b.anzahl > 1 ? ` (${b.anzahl}-mal)` : ''), subtitle: teile.join('\n'), subtitle_lines: 0, use_markup: false });
      const [i, k] = b.ton === 'fehler' ? ICON.error : ICON.warn;
      r.add_prefix(new Gtk.Image({ icon_name: i, css_classes: [k], valign: Gtk.Align.START, margin_top: 14 }));
      g.add(r);
    }
    if (list.some((b) => b.stellen.length)) {
      const r = new Adw.ActionRow({ title: 'Lötplan öffnen', subtitle: PLATINEN_NAMEN[platine], activatable: true, action_name: 'win.loetplan' });
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      g.add(r);
    }
    return g;
  };

  const mehr = () => {
    const g = new Adw.PreferencesGroup({ title: 'Einzelne Tests' });
    for (const [t, a] of [['Tasten und Teile testen', 'win.teile'], ['Kartenleser testen', 'win.kartenleser'], ['Box-Logbuch', 'win.logbuch'], [USB_HELP_TITLE, 'win.usbhilfe']]) {
      const r = new Adw.ActionRow({ title: t, activatable: true, action_name: a });
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      g.add(r);
    }
    return g;
  };

  let warFertig = test.schritt === 'ergebnis', schluessel = '';
  const zeichne = () => {
    const t = test, live = logSession.link.value.kind === 'connected';
    const wackelt = t.schritt === 'wackeln' && t.wackelStart !== undefined && t.wackelEnde === undefined;
    const k = JSON.stringify([live, t.schritt, t.gestartet, t.board, t.ausstattung, t.antworten, t.wantTaste(), t.teile(), t.befunde.list().map((b) => [b.id, b.anzahl]),
      t.lautstaerke, t.kopfhoererGemeldet, t.akkuVolt, t.titelGestartet, t.karteGelesen, t.liestTasten, t.liestKarten, t.wackelStart, t.wackelEnde, t.wackelLog.length, wackelt ? t.zeilen : 0]);
    if (k === schluessel) return;
    schluessel = k;
    for (const g of gruppen.splice(0)) seite.remove(g);
    const s = t.schritte(), { nr, von } = t.position();
    const problems = t.befunde.list();
    const fertig = t.schritt === 'ergebnis';
    warFertig = fertig;

    if (!fertig && problems.length) {
      const fehler = problems.some((b) => b.ton === 'fehler');
      add(kopf(problems.length === 1 ? 'Die Box meldet ein Problem' : `Die Box meldet ${problems.length} Probleme`,
        problems.map((b) => `• ${b.titel}${b.anzahl > 1 ? ` (${b.anzahl}-mal)` : ''}`).join('\n') , fehler ? 'error' : 'warn'));
    }

    const g = new Adw.PreferencesGroup({ title: `Schritt ${nr} von ${von}: ${SCHRITT_NAMEN[t.schritt]}` });
    if (nr > 1) {
      // Fertige Schritte führen zurück.
      const pop = new Gtk.Popover();
      const lb = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['navigation-sidebar'] });
      s.forEach((x, i) => {
        const r = new Gtk.ListBoxRow({ child: new Gtk.Label({ label: `${i + 1}. ${SCHRITT_NAMEN[x]}`, xalign: 0, margin_start: 6, margin_end: 12 }), sensitive: i < nr - 1 || x === t.schritt });
        lb.append(r);
      });
      lb.connect('row-activated', (_l, r) => { pop.popdown(); test.gehe(s[r.get_index()]); bump(); });
      pop.set_child(lb);
      const mb = menueMitTipp({ icon_name: 'view-list-symbolic', css_classes: ['flat'], popover: pop, tooltip_text: 'Zu einem Schritt springen', valign: Gtk.Align.CENTER });
      g.header_suffix = mb;
    }
    if (fertig) {
      const e = t.ergebnis();
      add(kopf(e.titel, e.text, e.ton === 'fehler' ? 'error' : e.ton));
      add(teileGruppe(t, true));
      add(knoepfe(knopf('Zurück', tu((x) => x.zurueck())), fueller(), knopf('Noch einmal testen', neu)));
      if (problems.length) add(stellen(t, problems));
    } else if (!live && t.schritt === 'verbinden') {
      add(verbinden);
    } else if (!live) {
      add(kopf('Die Box ist nicht verbunden.', '', 'warn'));
      add(verbinden);
    } else {
      schritt(g, t, live);
      add(g);
      add(teileGruppe(t, false));
    }
    add(mehr());
  };

  // Was die Box über USB meldet, geht in den Test.
  // Was die Box über USB meldet, geht in den Test, solange die Seite zu sehen ist.
  let aus = null;
  const an = () => {
    if (aus) return;
    if (logSession.connected && !test.verbunden) { test.verbindet(Date.now()); if (hasBootFacts(logSession.book.info)) test.kennt(logSession.book.info); }
    const aus1 = folgeLog((e) => {
      if (logSession.source.kind !== 'live') return;
      const art = eintragArt(e), at = e.time ?? Date.now();
      if (art === 'verbunden') test.verbindet(at);
      else if (art === 'neustart') test.neustartAngestossen(at);
      else if (art === 'zeile') test.zeile(e.text, at);
      else return;
      bump();
    });
    let link = logSession.link.peek();
    const aus2 = logSession.link.subscribe((l) => {
      if (l.kind !== link.kind && (l.kind === 'lost' || l.kind === 'error' || l.kind === 'idle') && link.kind === 'connected') test.getrennt(Date.now(), l.kind !== 'idle');
      link = l; bump();
    });
    aus = () => { aus1(); aus2(); };
    bump();
  };

  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite);
  const page = new Adw.NavigationPage({ title: 'Box testen', child: tv, tag: 'box-test' });
  page.connect('showing', an);
  // Erst beim Verlassen von Box testen und seinen Einzeltests den Anschluss freigeben.
  page.connect('hidden', () => {
    aus?.(); aus = null;
    anschlussFreigeben(f);
  });
  an();
  seiteAbbauen(page); // Audit 0.4.8, T1/F2
  f.nav.push(page);
  zeichne();
  return page;
}
