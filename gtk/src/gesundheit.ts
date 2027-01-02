// „Karte prüfen“: was mit der SD-Karte nicht stimmt, einzeln oder alles reparieren.
// Die Reparaturen selbst (planFix, runRepair, repairAll) sind die der App.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import { card, cardError, catalogAfterRepair, CoverNamesError, healthContext, needCard, rescan, runRepair, saveAfterRepair, setCover, settings, updateCatalog, watchCard, workOnCard } from '../../src/app/state';
import { grundFuer, kartePruefen, zurKarte } from './kartenwechsel';
import { CLOSE_RISKS, writeGuard } from '../../src/app/writeguard';
import { checkHealth } from '../../src/core/tonuino/health';
import { isAutoFixable, KEEP_WORDS_LINE, noteNewFolder, planFix, repairAll, touchedFolders } from '../../src/core/tonuino/repair';
import { folderName } from '../../src/core/tonuino/sd';
import { sdWords } from '../../src/core/tonuino/sdwords';
import { normalizeCover } from '../../src/ui/image';
import { discoverFolder } from '../../src/features/box/discover';
import { ansagenDialog } from './ansagen';
import { hilfeLink } from './hilfe';
import { gruendlichPruefen } from './gruendlich';
import { kartentestZeile } from './kartentest';
import { kartenNeu } from './kartenstand';
import { cardsAfterRenames, type CardChange } from '../../src/core/tonuino/movetracks';
import type { Issue } from '../../src/core/tonuino/health';

const ICON = { error: ['dialog-error-symbolic', 'error'], warning: ['dialog-warning-symbolic', 'warning'], info: ['dialog-information-symbolic', 'accent'] };
const HELPER_WAITING = 'Es ging nichts verloren. Ein Teil der Dateien wartet im Hilfsordner der App: „Dateien zurücklegen“ bringt alles wieder an seinen Platz.';
function itemsLabel(items, total = items.length) {
  const folders = items.filter((x) => x.endsWith('/')).length;
  const n = Math.max(total, items.length);
  const label = folders === items.length ? `${n} ${n === 1 ? 'betroffener Ordner' : 'betroffene Ordner'}` : `${n} betroffene ${folders ? 'Dateien und Ordner' : n === 1 ? 'Datei' : 'Dateien'}`;
  return n > items.length ? `${label}, hier die ersten ${items.length}` : label;
}
const sd = sdWords;
const coverZeile = (fehler) => (fehler ? [`Die Cover ließen sich nicht neu ablegen: ${fehler}`] : []);
const message = (e) => sd(e instanceof Error ? e.message : String(e));

async function fillFromFiles(scan, n, key) {
  if (key) needCard(key);
  const s = card.value;
  const name = folderName(n);
  const d = await discoverFolder(s.volume.root, scan, n);
  if (!d) throw new Error(`Keine Titel in Ordner ${name}.`);
  await updateCatalog((c) => {
    const known = c.folders[name];
    if (known?.tracks.length) return;
    c.folders[name] = known ? { ...d.entry, ...known, tracks: d.entry.tracks, updatedAt: Date.now() } : d.entry;
  }, { touchFolders: [n], key });
  return d.cover;
}
async function takeCover(scan, take, key) {
  if (key) needCard(key);
  const s = card.value;
  const name = folderName(take.folder);
  if (!s.catalog?.folders[name]) await fillFromFiles(scan, take.folder, key);
  const bytes = await (await s.volume.root.dir(name)).read(take.file);
  const img = await normalizeCover(bytes, /\.png$/i.test(take.file) ? 'image/png' : 'image/jpeg');
  await setCover(take.folder, img.data, img.mimeType, 'Datei', undefined, key);
  if (!card.value?.catalog?.folders[name]?.cover) throw new Error('Das Cover ließ sich nicht im Katalog speichern.');
}
async function completeNewFolder(scan, n, key) {
  try { const cover = await fillFromFiles(scan, n, key); if (cover && !card.value?.catalog?.folders[folderName(n)]?.cover) await setCover(n, cover.data, cover.mimeType, 'Datei', undefined, key); } catch { /* Titel kommen später */ }
}
function skippedHints(skipped) {
  if (!skipped.length) return [];
  const topLevelOnly = skipped.every((x) => x.step.op === 'delete' && x.step.path.length === 1);
  return [topLevelOnly ? 'Liegen außerhalb der Ordner, stören meist nicht.' : 'Noch einmal versuchen oder von Hand löschen.'];
}

/** Der Gesundheitscheck. `fix`: gleich diese eine Reparatur (aus „Noch zu tun“), danach zu. `mehrere`: gleich diese zusammen. */
export function gesundheit(f: Fenster, fix?, mehrere?) {
  const s = card.value;
  if (!s?.report) { f.meldung('Keine SD-Karte geöffnet.'); return; }
  if (f.wartet()) return;
  if (fix?.fix?.kind === 'install-system-sounds') { ansagenDialog(f); return; }
  // Ohne feste Höhe: so hoch wie der Inhalt, höchstens 620, darüber rollt die Seite.
  const dlg = new Adw.Dialog({ title: 'SD-Karte prüfen', content_width: 640 });
  const stack = new Gtk.Stack({ transition_type: Gtk.StackTransitionType.CROSSFADE, vexpand: true });
  const tv = new Adw.ToolbarView(); const kopf = new Adw.HeaderBar(); tv.add_top_bar(kopf); tv.set_content(stack);
  const fuss = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  tv.add_bottom_bar(fuss);
  dlg.set_child(tv);
  let laeuft = false, zeigtErgebnis = false;
  const key = zurKarte(f, dlg, () => laeuft || zeigtErgebnis);
  // Schließen mitten im Reparieren fragt wie beim Übertragen „Wirklich schließen?“; vorher blieb alles stumm offen. Kam das Schließen vom Fenster, geht danach auch das Fenster zu.
  let offen = true;
  dlg.connect('closed', () => { offen = false; });
  // Adwaita fängt das Schließen des Fensters ab, bevor ein eigener close-request-Handler läuft, und schickt nur
  // close-attempt. Darum merkt sich der Dialog, wann er selbst geschlossen werden sollte (Esc oder sein ×);
  // jedes andere close-attempt kommt vom Fenster (Strg+Q, × des Fensters).
  let nurDialog = false;
  let nurDialogUhr = 0;
  const merkNurDialog = () => {
    nurDialog = true;
    if (nurDialogUhr) GLib.source_remove(nurDialogUhr);
    nurDialogUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => { nurDialog = false; nurDialogUhr = 0; return GLib.SOURCE_REMOVE; });
  };
  const esc = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  esc.connect('key-pressed', (_c, kv, _k, mod) => {
    if (kv === Gdk.KEY_Escape && !(mod & Gtk.accelerator_get_default_mod_mask())) merkNurDialog();
    return false;
  });
  dlg.add_controller(esc);
  const klick = new Gtk.GestureClick({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  klick.connect('pressed', (_g, _n, x, y) => {
    for (let w = kopf.pick(x, y, Gtk.PickFlags.DEFAULT); w && w !== kopf; w = w.get_parent()) {
      if (w instanceof Gtk.WindowControls) { merkNurDialog(); break; }
    }
  });
  kopf.add_controller(klick);
  dlg.connect('closed', () => { if (nurDialogUhr) GLib.source_remove(nurDialogUhr); nurDialogUhr = 0; });
  const zu = (ganz, bestaetigt = false) => { dlg.force_close(); if (ganz) { if (bestaetigt) f._trotzdemZu = true; f.win.close(); } };
  dlg.connect('close-attempt', () => {
    const ganz = !nurDialog; nurDialog = false;
    // Nur der Dialog (Esc, ×): zu, die Reparatur läuft weiter und meldet sich am Ende unten.
    if (!laeuft || !ganz) { zu(ganz); return; }
    const d = new Adw.AlertDialog({ heading: 'Wirklich schließen?', body: CLOSE_RISKS.repair });
    d.add_response('nein', 'Weiterlaufen lassen'); d.add_response('ja', 'Trotzdem schließen');
    d.set_response_appearance('ja', Adw.ResponseAppearance.DESTRUCTIVE);
    d.set_default_response('nein'); d.set_close_response('nein');
    d.connect('response', (_d, r) => { if (r === 'ja') zu(ganz, true); });
    d.present(f.win);
  });
  dlg.can_close = false;
  const knoepfe = (...k) => { dlg.set_default_widget(null); for (let c = fuss.get_first_child(); c; c = fuss.get_first_child()) fuss.remove(c); for (const [label, tun, haupt] of k) { const b = new Gtk.Button({ label, css_classes: haupt ? ['suggested-action'] : [] }); b.connect('clicked', tun); fuss.append(b); if (haupt) dlg.set_default_widget(b); } };
  const zeige = (w, titel) => { w = w.w ?? w; const alt = stack.get_child_by_name('x'); if (alt) stack.remove(alt); stack.add_named(w, 'x'); stack.set_visible_child_name('x'); dlg.title = titel; };
  const back = () => { zeigtErgebnis = false; if (fix || mehrere || !card.value?.report || (key && grundFuer(key))) dlg.force_close(); else liste(); };
  /** Wie Adw.PreferencesPage, aber nur so hoch wie der Inhalt. */
  const neueSeite = () => {
    const sw = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, propagate_natural_height: true, max_content_height: 620 });
    const spalte = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, margin_top: 24, margin_bottom: 24, margin_start: 12, margin_end: 12 });
    const clamp = new Adw.Clamp({ maximum_size: 600 }); clamp.set_child(spalte); sw.set_child(clamp);
    return { w: sw, add: (g) => spalte.append(g) };
  };
  const textSeite = (zeilen, oben?) => {
    const p = neueSeite(); const g = new Adw.PreferencesGroup({ description: oben ?? '' });
    for (const z of zeilen) g.add(new Adw.ActionRow({ title: z, title_lines: 0, use_markup: false }));
    p.add(g); return p;
  };

  const liste = () => {
    const report = card.value?.report;
    if (!report) return; // Karte weg: Der Dialog geht gleich zu
    const fixable = report.issues.filter(isAutoFixable);
    const okTitle = report.issues.some((i) => i.id === 'fs-unknown' || i.id === 'not-a-card') ? 'Ordner und Dateien sind in Ordnung' : 'Die SD-Karte ist in Ordnung';
    const p = neueSeite();
    if (!report.issues.length) {
      const sp = new Adw.StatusPage({ icon_name: 'emblem-ok-symbolic', title: okTitle, description: 'Keine Probleme gefunden.' });
      const g = new Adw.PreferencesGroup(); g.add(sp); p.add(g);
    } else {
      const g = new Adw.PreferencesGroup();
      // Gleiche Probleme in mehreren Ordnern: eine Zeile, aufgeklappt die Ordner. Erklärung einmal, aufgeklappt.
      const gruppen = new Map();
      for (const issue of report.issues) {
        const k = issue.folder !== undefined ? issue.id.split(':')[0] : issue.id;
        if (!gruppen.has(k)) gruppen.set(k, []);
        gruppen.get(k).push(issue);
      }
      const hilfeZeile = (issue, z) => {
        const h = new Adw.ActionRow({ title: 'Mehr dazu in der Hilfe', activatable: true });
        h.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
        h.connect('activated', () => { dlg.force_close(); hilfeLink(f, issue.help); });
        z.add_row(h);
      };
      const fixKnopf = (issue, label?) => {
        const b = new Gtk.Button({ label: label ?? (issue.fix?.kind === 'install-system-sounds' ? 'Ansagen aufspielen' : issue.fixLabel) ?? 'Reparieren', valign: Gtk.Align.CENTER, css_classes: issue.severity === 'error' && !fixable.length ? ['suggested-action'] : [] });
        b.connect('clicked', () => startFix(issue));
        return b;
      };
      for (const liste of gruppen.values()) {
        const issue = liste[0];
        const [icon, kl] = ICON[issue.severity];
        if (liste.length > 1) {
          const z = new Adw.ExpanderRow({ title: sd(issue.title.replace(/^[^:]+:\s*/, '')), subtitle: `${liste.length} Ordner`, title_lines: 0, use_markup: false });
          z.add_prefix(new Gtk.Image({ icon_name: icon, css_classes: [kl] }));
          const alle = liste.filter(isAutoFixable);
          if (alle.length > 1) { const b = new Gtk.Button({ label: 'Alle reparieren', valign: Gtk.Align.CENTER }); b.connect('clicked', () => alleFragen(alle)); z.add_suffix(b); }
          if (issue.detail) z.add_row(new Adw.ActionRow({ title: sd(issue.detail), title_lines: 0, use_markup: false, css_classes: ['dim-label'] }));
          for (const x of liste) {
            const n = folderName(x.folder);
            const r = new Adw.ActionRow({ title: `${n}  ${card.value.catalog?.folders[n]?.title ?? ''}`.trim(), use_markup: false });
            if (x.fix) r.add_suffix(fixKnopf(x));
            z.add_row(r);
          }
          if (issue.help) hilfeZeile(issue, z);
          g.add(z);
          continue;
        }
        const aufklappen = !!(issue.detail || issue.items?.length || issue.help);
        const z = aufklappen ? new Adw.ExpanderRow({ title: sd(issue.title), title_lines: 0, use_markup: false })
          : new Adw.ActionRow({ title: sd(issue.title), title_lines: 0, use_markup: false });
        z.add_prefix(new Gtk.Image({ icon_name: icon, css_classes: [kl] }));
        if (issue.fix) z.add_suffix(fixKnopf(issue));
        if (z instanceof Adw.ExpanderRow && issue.detail) z.add_row(new Adw.ActionRow({ title: sd(issue.detail), title_lines: 0, use_markup: false, css_classes: ['dim-label'] }));
        if (z instanceof Adw.ExpanderRow && issue.items?.length) {
          z.add_row(new Adw.ActionRow({ title: itemsLabel(issue.items, issue.itemsTotal), css_classes: ['dim-label'] }));
          for (const x of issue.items) z.add_row(new Adw.ActionRow({ title: x, use_markup: false, css_classes: ['monospace'] }));
        }
        if (issue.fix?.kind === 'rebuild-card' && z instanceof Adw.ExpanderRow) {
          const weg = new Adw.ActionRow({ title: 'Die Box spielt alles', use_markup: false });
          const b = new Gtk.Button({ label: 'Hinweis ausblenden', valign: Gtk.Align.CENTER });
          b.connect('clicked', () => stueckeAusblenden());
          weg.add_suffix(b); z.add_row(weg);
        }
        if (issue.help) hilfeZeile(issue, z);
        g.add(z);
      }
      p.add(g);
    }
    const mehr = new Adw.PreferencesGroup({ title: 'Spielt die Box trotzdem nicht richtig?' });
    const nb = new Adw.ActionRow({ title: 'SD-Karte neu aufbauen …', activatable: true });
    nb.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    nb.connect('activated', () => { dlg.force_close(); f.win.activate_action('neu_aufbauen', null); });
    mehr.add(nb);
    if (card.peek()?.scan) {
      const gr = new Adw.ActionRow({ title: 'Gründlich prüfen …', subtitle: 'Liest jede MP3 einmal ganz. Findet kaputte Dateien, eine SD-Karte, die schwächelt, und doppelte Titel.', activatable: true });
      gr.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      gr.connect('activated', () => { dlg.force_close(); gruendlichPruefen(f, () => gesundheit(f)); });
      mehr.add(gr);
    }
    const kt = kartentestZeile(f, () => dlg.force_close(), () => gesundheit(f));
    if (kt) mehr.add(kt);
    p.add(mehr);
    zeige(p, report.status === 'ok' ? okTitle : 'SD-Karte prüfen');
    knoepfe(...(fixable.length ? [['Alles reparieren', () => alleFragen(fixable), true]] : []));
  };

  /** „Viele Änderungen auf der SD-Karte“: die Zählung beginnt neu, der Hinweis kommt erst nach ebenso vielen Änderungen wieder. */
  const stueckeAusblenden = () => {
    void updateCatalog((c) => { delete c.pieces; }, { key }).then(() => { f.meldung('Hinweis ausgeblendet'); if (offen && !laeuft && !zeigtErgebnis) back(); })
      .catch((e) => f.meldung(`Das ließ sich nicht auf der SD-Karte speichern: ${message(e)}`));
  };
  const startFix = (issue) => {
    const sc = card.value;
    if (!issue.fix || !sc?.scan) return back();
    if (issue.fix.kind === 'rebuild-card') { dlg.force_close(); f.win.activate_action('neu_aufbauen', null); return; }
    if (issue.fix.kind === 'install-system-sounds') { dlg.force_close(); ansagenDialog(f, () => gesundheit(f)); return; }
    if (issue.fix.kind === 'confirm-fat32') {
      void updateCatalog((c) => { c.formatChecked = Date.now(); }, { key }).then(() => f.meldung('Notiert')).catch((e) => f.meldung(`Das ließ sich nicht auf der SD-Karte speichern: ${message(e)}`));
      return back();
    }
    let plan;
    try { plan = planFix(sc.scan, issue.fix, { pureNumbers: settings.value.pureNumbers, catalog: sc.catalog }); }
    catch (e) { f.meldung(`Diese Reparatur geht gerade nicht: ${message(e)}`); return back(); }
    const p = neueSeite();
    if (issue.fixWarning) { const g = new Adw.PreferencesGroup(); const w = new Adw.ActionRow({ title: issue.fixWarning, title_lines: 0, use_markup: false, css_classes: ['warning'] }); w.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' })); g.add(w); p.add(g); }
    const g = new Adw.PreferencesGroup({ title: 'Das passiert' });
    for (const l of plan.summary.filter((l) => l && !(issue.fixWarning && l === KEEP_WORDS_LINE)).slice(0, 30)) g.add(new Adw.ActionRow({ title: l, title_lines: 0, use_markup: false }));
    if (plan.steps.length) p.add(g);
    if (plan.leftovers.length) { const lg = new Adw.PreferencesGroup({ title: 'Nicht sicher lösbar' }); for (const l of plan.leftovers) lg.add(new Adw.ActionRow({ title: l, title_lines: 0, use_markup: false })); p.add(lg); }
    zeige(p, plan.title);
    if (plan.steps.length) knoepfe(['Abbrechen', back], ['Jetzt reparieren', () => runPlan(plan), true]);
    else knoepfe([fix ? 'Schließen' : 'Zurück', back]);
  };

  const balken = new Gtk.ProgressBar();
  const laufText = new Gtk.Label({ wrap: true, css_classes: ['dim-label'] });
  const laufend = (titel, done, total) => {
    laeuft = true;
    laufText.label = titel;
    balken.fraction = total ? done / total : 0;
    if (stack.get_visible_child()?._lauf) return;
    const b = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 14, valign: Gtk.Align.CENTER, margin_start: 32, margin_end: 32 });
    b._lauf = true;
    if (balken.get_parent()) (balken.get_parent() as Gtk.Box).remove(balken);
    if (laufText.get_parent()) (laufText.get_parent() as Gtk.Box).remove(laufText);
    b.append(laufText); b.append(balken);
    b.append(new Gtk.Label({ label: 'SD-Karte stecken lassen.', wrap: true, css_classes: ['warning'] }));
    zeige(b, 'SD-Karte wird repariert …');
    knoepfe();
  };
  const ergebnis = (titel, zeilen, ok) => {
    laeuft = false; zeigtErgebnis = offen; kartePruefen();
    if (!offen) { f.meldung(titel, ok ? undefined : { fehler: true }); return; }
    zeige(textSeite(zeilen), titel);
    knoepfe(['Weiter', back, true]);
    void ok;
  };

  const runPlan = async (plan) => {
    const sc = card.value;
    if (plan.takeCover && sc?.scan) {
      laufend(`${plan.takeCover.file} wird als Cover übernommen …`, 0, 1);
      try { await takeCover(sc.scan, plan.takeCover, key); }
      catch (e) { return ergebnis('Das Cover ließ sich nicht übernehmen', [message(e), 'Gelöscht wurde nichts.'], false); }
    }
    laufend(plan.title, 0, plan.steps.length);
    try {
      const { result, done, scan, coverError, cards } = await runRepair(plan, { kind: 'repair', key, onProgress: (p) => laufend(plan.title, p.done, p.total), prepare: (c, sofar) => noteNewFolder(c, plan, sofar) });
      if (plan.newTitle && done.length && scan) await completeNewFolder(scan, plan.newTitle.folder, key);
      void kartenNeu(f, cards);
      const problems = [...result.skipped.map((x) => x.message), ...plan.leftovers, ...coverZeile(coverError)];
      if (result.error) ergebnis('Die Reparatur wurde unterbrochen', [result.error.message, scan?.tempDirs.length ? HELPER_WAITING : 'Es ging nichts verloren.'], false);
      else if (problems.length) ergebnis('Nicht alles hat geklappt', [...problems.map((p) => `• ${p}`), ...skippedHints(result.skipped)], false);
      else { laeuft = false; f.meldung(`${plan.title}: erledigt.`); if (offen) back(); kartePruefen(); }
    } catch (e) { ergebnis('Die Reparatur wurde unterbrochen', [message(e)], false); }
  };

  const alleFragen = (issues: Issue[]) => {
    const warnings = [...new Set(issues.map((i) => i.fixWarning).filter(Boolean))];
    const p = textSeite(issues.map((i) => sd(i.title)), 'Wird repariert:');
    const g = new Adw.PreferencesGroup({ description: 'Titel werden nur umbenannt oder verschoben, nie gelöscht.' });
    if (warnings[0]) { const w = new Adw.ActionRow({ title: warnings[0], title_lines: 0, use_markup: false, css_classes: ['warning'] }); w.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' })); g.add(w); }
    p.add(g);
    zeige(p, mehrere ? 'Alle reparieren?' : 'Alles reparieren?');
    knoepfe(['Abbrechen', back], ['Jetzt reparieren', () => runAll(issues), true]);
  };

  const runAll = async (issues) => {
    const sc = card.value;
    if (!sc?.catalog) return back();
    // „Alle reparieren“ für einen Befund: nur, was in der Liste stand, nicht alles andere auf der SD-Karte mit.
    const gemeint = issues.length < sc.report.issues.filter(isAutoFixable).length ? new Set(issues.map((i) => i.id)) : null;
    const pruefe = (scan) => { const r = checkHealth(scan, healthContext(card.value ?? sc)); return gemeint ? { ...r, issues: r.issues.filter((i) => gemeint.has(i.id)) } : r; };
    laufend('Alles reparieren', 0, 1);
    const wache = watchCard(key);
    let cover = '';
    const karten: CardChange[] = [];
    try {
      const touched = new Set<number>(), renamed = [];
      const result = await writeGuard.during('repair', () =>
        workOnCard(key, (root) => repairAll(root, pruefe, {
          planOptions: { pureNumbers: settings.value.pureNumbers, catalog: sc.catalog },
          onExecuted: async (_i, plan, done) => {
            let folgt: CardChange[] = [];
            await catalogAfterRepair(plan, done, (c) => { noteNewFolder(c, plan, done); folgt = cardsAfterRenames(c, done, done.length === plan.steps.length); }, key);
            karten.push(...folgt);
            for (const n of touchedFolders(done)) touched.add(n);
            if (plan.newTitle && done.length) renamed.push(plan.newTitle.folder);
          },
          onProgress: (p) => laufend(sd(p.issue.title), p.done, p.total),
        })).then(async (r) => { const scan = await rescan(key).catch(() => undefined); await saveAfterRepair([...touched], scan, key).catch((e) => { if (e instanceof CoverNamesError) cover = e.message; }); return { ...r, fresh: scan }; }));
      if (result.fresh) for (const n of renamed) await completeNewFolder(result.fresh, n, key);
      const skipped = result.steps.flatMap((st) => st.skipped);
      const lines = result.steps.map((st) => (st.error ? `✗ ${sd(st.issue.title)}: ${st.error}` : st.skipped.length ? `✗ ${sd(st.issue.title)} (nur zum Teil)` : `✓ ${sd(st.issue.title)}`));
      for (const l of result.leftovers) lines.push(`• ${l}`);
      lines.push(...skippedHints(skipped), ...coverZeile(cover));
      if (result.error) { const e = new Error(''), warum = await cardError(sc.volume.root, wache, e); if (warum !== e) lines.unshift(message(warum)); }
      if (result.error && result.scan.tempDirs.length) lines.push(HELPER_WAITING);
      const ok = !result.error && !skipped.length && !result.leftovers.length && !cover;
      ergebnis(ok ? 'Fertig repariert' : 'Nicht alles hat geklappt', lines, ok);
      void kartenNeu(f, karten);
    } catch (e) { ergebnis('Die Reparatur wurde unterbrochen', [message(await cardError(sc.volume.root, wache, e))], false); }
    finally { wache.stop(); }
  };

  if (fix) startFix(fix); else if (mehrere) alleFragen(mehrere); else liste();
  dlg.present(f.win);
  return dlg;
}
