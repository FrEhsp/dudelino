// Box testen: Tasten und Teile (wie PartsTestTool.tsx in 0.7.4). Die Prüfung macht PartsTest aus 0.7.4.
// Ohne die gezeichnete Box: die Liste zeigt, was angekommen ist.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { effect } from '@preact/signals';
import { logSession } from '../../src/features/workshop/logsession';
import { hasBootFacts } from '../../src/features/workshop/boxfacts';
import { clockTime } from '../../src/features/workshop/logbook';
import { PartsTest, allArrived, instruction, otherHint, rowHint, summary } from '../../src/features/workshop/partstest';
import { anschlussFreigeben, verbindenGruppe } from './bastler';
import { kopf, knoepfe, knopf, ICON } from './leser';
import { beimWeg } from './weg';
import { anleitungZeile } from './ziffer';

const fehlerText = (e: any) => (e?.message ?? String(e));
let test = new PartsTest();

export function teileTesten(f: Fenster) {
  const seite = new Adw.PreferencesPage();
  const verbinden = verbindenGruppe(f);
  let gruppen = [], schluessel = '';
  const add = (g) => { seite.add(g); gruppen.push(g); };
  const neuStart = async () => { try { await logSession.restartBox(); } catch (e) { f.meldung(`Der Neustart hat nicht geklappt: ${fehlerText(e)}`); } };
  const neu = () => { const t = new PartsTest(); if (hasBootFacts(logSession.book.info)) t.seed(logSession.book.info); test = t; zeichne(true); };

  const zeichne = (zwingend = false) => {
    const t = test, live = logSession.link.value.kind === 'connected', rows = t.rows();
    const started = rows.some((r) => r.at !== undefined);
    const k = JSON.stringify([live, t.support, t.finished, t.progress(), t.lastHit?.id, t.lastHit?.at, t.lastMismatch, t.others.length, t.variantKnown, rows.map((r) => r.at)]);
    if (!zwingend && k === schluessel) return;
    schluessel = k;
    for (const g of gruppen.splice(0)) seite.remove(g);
    if (!live) {
      if (!started) {
        const g = new Adw.PreferencesGroup({ title: 'So geht der Test', description: 'Es wird nichts geschrieben.' });
        ['Box per USB verbinden.', 'Karte auflegen, jede Taste einmal kurz und einmal lang drücken.'].forEach((s, i) => g.add(anleitungZeile(i + 1, s)));
        add(g);
      }
      seite.add(verbinden); gruppen.push(verbinden);
    } else if (t.support !== 'ok') {
      const aio = t.support === 'aio';
      add(kopf('Mit dieser Firmware geht der Test nicht', aio ? 'Die AiO-Firmware meldet Tasten nicht über USB (AiO+ schon).' : 'Braucht TonUINO TNG.', 'warn'));
      const lb = new Gtk.Button({ label: 'Box-Logbuch öffnen', css_classes: ['pill'], action_name: 'win.logbuch' });
      add(knoepfe(lb, ...(aio ? [] : [new Gtk.Button({ label: 'Kartenleser testen', css_classes: ['pill'], action_name: 'win.kartenleser' })])));
    } else if (t.finished) {
      const s = summary(t);
      add(kopf(s.title, s.text, s.tone === 'ok' ? 'ok' : 'warn'));
      add(knoepfe(knopf('Weiter testen', () => { t.resume(); zeichne(); }, true), knopf('Noch einmal testen', neu)));
    } else {
      const { done, total } = t.progress();
      const next = t.current();
      const say = next ? instruction(t, next) : { say: 'Alles abgehakt.', sub: '' };
      const hitRow = t.lastHit ? rows.find((r) => r.id === t.lastHit?.id) : undefined;
      const mismatch = t.lastMismatch && next?.id === t.lastMismatch.want ? t.lastMismatch : undefined;
      const g = new Adw.PreferencesGroup({ title: 'Jede Taste einmal kurz und einmal lang', description: `${done} von ${total}` });
      if (mismatch) g.add(new Gtk.Label({ label: `Die Box hat „${mismatch.got}“ gemeldet.`, xalign: 0, wrap: true, css_classes: ['warning'] }));
      else if (hitRow) g.add(new Gtk.Label({ label: `${hitRow.label}: angekommen.`, xalign: 0, wrap: true, css_classes: ['success'] }));
      g.add(new Gtk.Label({ label: say.say, xalign: 0, wrap: true, css_classes: ['title-1'], margin_top: 6 }));
      g.add(new Gtk.Label({ label: say.sub, xalign: 0, wrap: true, css_classes: ['dim-label'] }));
      const balken = new Gtk.ProgressBar({ fraction: total ? done / total : 0, margin_top: 10 });
      g.add(balken);
      add(g);
      if (!t.variantKnown) { add(kopf('Wie viele Tasten?', 'Die Box meldet es beim Start.', 'neutral')); add(knoepfe(knopf('Box neu starten', neuStart))); }
      add(knoepfe(knopf('Fertig', () => { t.finish(); zeichne(); }, !next)));
    }
    if (rows.length && (live || started)) {
      const next = t.finished ? undefined : t.current();
      const g = new Adw.PreferencesGroup({ title: 'Was die Box gemeldet hat' });
      for (const r of rows) {
        const hint = rowHint(t, r);
        const ton = r.at !== undefined ? (r.doubled || r.unreadable ? 'warn' : 'ok') : t.finished ? 'error' : null;
        const z = new Adw.ActionRow({ title: `${r.label}${r.id === next?.id ? ' · jetzt' : t.lastHit?.id === r.id ? ' · gerade gemeldet' : ''}`, subtitle: [r.detail, hint?.text].filter(Boolean).join('\n'), subtitle_lines: 0, use_markup: false });
        z.add_prefix(new Gtk.Image({ icon_name: ton ? ICON[ton][0] : 'content-loading-symbolic', css_classes: ton ? [ICON[ton][1]] : ['dim-label'] }));
        z.add_suffix(new Gtk.Label({ label: r.at !== undefined ? clockTime(r.at) : t.finished ? 'fehlt' : 'wartet', css_classes: ['numeric', 'dim-label'] }));
        if (hint?.readerTest) { z.activatable = true; z.action_name = 'win.kartenleser'; }
        else if (hint?.logbook) { z.activatable = true; z.action_name = 'win.logbuch'; }
        if (r.id === next?.id) z.add_css_class('accent');
        g.add(z);
      }
      if (t.variantKnown && t.buttonCount === 3 && t.buttons !== '3x3') g.description = 'Firmware für 3 Tasten. Bei 5 Tasten melden sich Lauter und Leiser nie.';
      add(g);
    }
    if (t.others.length) {
      const g = new Adw.PreferencesGroup({ title: 'Andere Meldungen' });
      for (const o of t.others) g.add(new Adw.ActionRow({ title: `${o.label} · ${clockTime(o.at)}`, subtitle: `${o.text}\n${otherHint(o)}`, subtitle_lines: 0, use_markup: false }));
      add(g);
    }
  };

  let book = logSession.book, lastId = book.entries.length ? book.entries[book.entries.length - 1].id : 0;
  if (hasBootFacts(book.info)) test.seed(book.info);
  const aus1 = effect(() => { void logSession.link.value; GLib.idle_add(0, () => { zeichne(); return false; }); });
  const aus2 = effect(() => {
    void logSession.revision.value;
    const b = logSession.book;
    if (b !== book) { book = b; lastId = 0; }
    const entries = b.entries;
    let i = entries.length;
    while (i > 0 && entries[i - 1].id > lastId) i--;
    let changed = false;
    const vorher = allArrived(test);
    for (; i < entries.length; i++) { const e = entries[i]; lastId = e.id; if (e.kind === 'line' && test.observe(e.text, e.time ?? Date.now())) changed = true; }
    if (changed) { GLib.idle_add(0, () => { zeichne(); return false; }); }
  });
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite);
  const page = new Adw.NavigationPage({ title: 'Tasten und Teile testen', child: tv, tag: 'box-test-teile' });
  // Liegt der Kartenleser-Test darüber, geht dieser Test beim Zurückkommen weiter; erst beim Schließen ist alles weg.
  page.connect('hidden', () => anschlussFreigeben(f));
  beimWeg(page, () => { aus1(); aus2(); });
  f.nav.push(page);
  zeichne(true);
  return page;
}
