// „SD-Karte testen“: behält die SD-Karte, was darauf geschrieben wird? Schreibt Testdateien auf freien Platz, wirft aus,
// wartet, bis die SD-Karte heraus und wieder hinein ist, liest zurück, räumt auf (cardtestRun.ts, Texte in cardtestTexts.ts).
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { card, volumeInfo } from '../../src/app/state';
import type { TestMode } from '../../src/core/tonuino/cardtest';
import { canTestCard, CardTest, cardTestLimits, offerOf } from '../../src/features/box/cardtestRun';
import { modeText, resultText, stepText, TEST_ABOUT, TEST_BUSY, TEST_FAKE_WARNING, TEST_ROW, TEST_TITLE, TEST_TOO_FULL } from '../../src/features/box/cardtestTexts';
import { istKopie } from './arbeitskopie';

// Für Tests: TONUINO_KARTENTEST=8,24 schreibt bei „Schnell“ 8 MB und bei „Ganz“ 24 MB, in Dateien von 4 MB.
const klein = (__PROBEN__ ? GLib.getenv('TONUINO_KARTENTEST') : null)?.split(',').map((x) => Number(x) * 1024 ** 2);
if (klein) Object.assign(cardTestLimits, { quick: klein[0], max: klein[1], fileBytes: 4 * 1024 ** 2 });

/** Nur für echte SD-Karten, nicht für die Arbeitskopie oder einen Ordner auf dem Computer. */
export const kartentestGeht = () => { const s = card.peek(); return canTestCard(s) && !istKopie(s.volume); };

/** Die Zeile, die hierher führt; null, wenn es hier nichts zu testen gibt. */
export function kartentestZeile(f: Fenster, vorher: () => void, zurueck?: () => void): Adw.ActionRow | null {
  if (!kartentestGeht()) return null;
  const z = new Adw.ActionRow({ title: `${TEST_TITLE} …`, subtitle: TEST_ROW, activatable: true });
  z.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
  z.connect('activated', () => { vorher(); kartentest(f, zurueck); });
  return z;
}

export function kartentest(f: Fenster, zurueck?: () => void) {
  const s = card.peek();
  if (!kartentestGeht()) { f.meldung('Keine SD-Karte geöffnet.'); return; }
  const test = new CardTest();
  let wahl: TestMode = 'quick';

  // Bewusst nicht an die offene SD-Karte gebunden (zurKarte): Sie muss ja heraus.
  const dlg = new Adw.Dialog({ title: TEST_TITLE, content_width: 560, can_close: false });
  dlg.connect('close-attempt', () => {
    if (!test.running) { dlg.force_close(); return; }
    const d = new Adw.AlertDialog({ heading: 'Test anhalten?', body: 'Ein Ergebnis gibt es dann nicht.' });
    d.add_response('nein', 'Weiterlaufen lassen'); d.add_response('ja', 'Anhalten');
    d.set_default_response('nein'); d.set_close_response('nein');
    d.connect('response', (_d, r) => { if (r === 'ja') test.stop(); });
    d.present(f.win);
  });
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar());
  const sw = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true, propagate_natural_height: true, max_content_height: 560 });
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 14, margin_top: 12, margin_bottom: 18, margin_start: 24, margin_end: 24 });
  sw.set_child(box); tv.set_content(sw);
  const fuss = new Gtk.Box({ spacing: 12, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  tv.add_bottom_bar(fuss);
  dlg.set_child(tv);

  const leeren = (b) => { for (let k = b.get_first_child(); k; k = b.get_first_child()) b.remove(k); };
  const text = (t: string, kl: string[] = []) => new Gtk.Label({ label: t, wrap: true, xalign: 0, css_classes: kl, use_markup: false });
  const hinweis = (zeilen: string[], art: 'ok' | 'warning' | 'error') => {
    const b = new Gtk.Box({ spacing: 10, css_classes: ['card'] });
    b.append(new Gtk.Image({ icon_name: art === 'ok' ? 'emblem-ok-symbolic' : art === 'error' ? 'dialog-error-symbolic' : 'dialog-warning-symbolic', css_classes: [art === 'ok' ? 'success' : art], valign: Gtk.Align.START, margin_start: 12, margin_top: 12 }));
    const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, hexpand: true, margin_top: 10, margin_bottom: 10, margin_end: 12 });
    zeilen.forEach((z, i) => v.append(text(z, i === 0 && zeilen.length > 1 ? ['heading'] : [])));
    b.append(v); return b;
  };
  const knoepfe = (...k: [string, () => void, string[]?][]) => {
    leeren(fuss); dlg.set_default_widget(null);
    fuss.append(new Gtk.Box({ hexpand: true }));
    return k.map(([label, tun, kl = []]) => { const b = new Gtk.Button({ label, css_classes: kl }); b.connect('clicked', tun); fuss.append(b); if (kl.length) dlg.set_default_widget(b); return b; });
  };
  /** So hoch wie der Inhalt: der Dialog wächst sonst nicht mit (wie in gruendlich.ts). */
  const hoehe = () => { const [, hoch] = box.measure(Gtk.Orientation.VERTICAL, Math.max(300, Math.min(560, f.win.get_width()) - 48)); sw.min_content_height = Math.max(80, Math.min(hoch + 30, 560, f.win.get_height() - 220)); };

  const los = () => {
    // Ein Titel, der gerade spielt, hielte seine Datei auf der SD-Karte fest.
    if (f.spielerPfad && !f.nichtAufKarte(f.spielerPfad)) f.stoppe(true);
    if (!test.start(wahl)) f.meldung(TEST_BUSY);
  };
  const frage = (frei: number | undefined) => {
    leeren(box);
    const o = offerOf(frei);
    if (o.only) wahl = o.only;
    box.append(text(TEST_ABOUT));
    if (o.tooFull) box.append(hinweis([TEST_TOO_FULL], 'warning'));
    else {
      const g = new Adw.PreferencesGroup();
      let erste: Gtk.CheckButton | null = null;
      for (const m of (o.only ? [o.only] : ['quick', 'full']) as TestMode[]) {
        const t = modeText(m, m === 'quick' ? o.quick : o.full);
        const r = new Adw.ActionRow({ title: o.only ? 'Der ganze freie Platz' : t.title, subtitle: t.subtitle, subtitle_lines: 0, use_markup: false });
        if (!o.only) {
          const c = new Gtk.CheckButton({ valign: Gtk.Align.CENTER, ...(erste ? { group: erste } : {}) });
          erste ??= c;
          c.active = m === wahl;
          r.add_prefix(c); r.activatable_widget = c;
          c.connect('toggled', () => { if (c.active) { wahl = m; } });
        }
        g.add(r);
      }
      box.append(g); box.append(hinweis([TEST_FAKE_WARNING], 'warning'));
    }
    const go = knoepfe(...(zurueck ? [['Zurück', () => { dlg.force_close(); zurueck(); }] as [string, () => void]] : []), [TEST_TITLE, los, ['suggested-action']]).at(-1)!;
    go.sensitive = !o.tooFull;
    hoehe();
  };

  const bar = new Gtk.ProgressBar(), titel = text('', ['heading']), stand = text('', ['dim-label']);
  const dreh = new Gtk.Spinner({ spinning: true, height_request: 32 });
  let gezeigt = '';
  const ab = test.state.subscribe((st) => {
    if (st.step === 'ask') return;
    if (st.step === 'done' || st.step === 'failed' || st.step === 'stopped') {
      gezeigt = st.step;
      const r = resultText(st);
      leeren(box);
      box.append(hinweis([r.title, ...r.lines], r.tone));
      knoepfe(...(r.move && card.peek()?.status === 'ready' ? [['Auf eine neue SD-Karte umziehen …', () => { dlg.force_close(); f.win.activate_action('umziehen', null); }] as [string, () => void]] : []), ['Fertig', () => dlg.force_close(), ['suggested-action']]);
      hoehe();
      return;
    }
    const t = stepText(st);
    titel.label = t.title; stand.label = t.text; stand.visible = !!t.text;
    if (st.step === 'write' || st.step === 'check') { if (st.total) bar.fraction = Math.min(1, st.done / st.total); else bar.pulse(); }
    if (gezeigt === st.step) return;
    gezeigt = st.step;
    leeren(box);
    box.append(titel);
    if (st.step === 'write' || st.step === 'check') box.append(bar);
    else if (st.step === 'eject' || st.step === 'delete' || st.step === 'in') box.append(dreh);
    box.append(stand);
    if (st.step === 'eject' || st.step === 'delete') knoepfe();
    else knoepfe(...(st.step === 'other' ? [['Es ist dieselbe SD-Karte', () => test.itIsTheSame()] as [string, () => void]] : []), ['Anhalten', () => test.stop()]);
    hoehe();
  });
  dlg.connect('closed', () => { ab(); test.stop(); });

  frage(s.info.freeBytes);
  dlg.present(f.win);
  // Frisch gefragt: Seit dem Einlesen kann Platz dazugekommen oder verschwunden sein.
  void volumeInfo(s.volume, s.info).then((i) => { if (test.state.peek().step === 'ask' && i.freeBytes !== s.info.freeBytes) frage(i.freeBytes); });
  return dlg;
}
