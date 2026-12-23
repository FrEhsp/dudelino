// „Karte neu aufbauen“, „Auf eine neue Karte umziehen“ und „Sicherung zurückspielen“ wie RebuildDialog.tsx in 0.7.4:
// sichern auf den Computer, formatieren (mit dem Werkzeug des Systems), in der Reihenfolge der Box zurückspielen.
// @ts-nocheck
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { beimWeg } from './weg';
import { formatBytes, plural } from '../../src/app/format';
import { card, ejectCard, ejectVolume, healthContext, openVolume, plat, settings, updateCatalog, volumes } from '../../src/app/state';
import { writeGuard } from '../../src/app/writeguard';
import { formatStep } from '../../src/core/tonuino/guide';
import { aufgabe } from './hintergrund';
import { backupBlocker, bytesOnCard, copyEntries, findBackups, leftOut, markRestoreStarted, restoreOrder, totalBytes } from '../../src/core/tonuino/rebuild';
import { checkTargetAgain, DOCUMENTS_HINT, PlaceError, prepareBackupPlace, readCardForBackup, runBackup, targetCandidates, tidyAfterRestore } from '../../src/features/box/rebuildFlow';
import { backupErrorText, canRestoreTo, CARD_UNCHANGED, KEEPS_NUMBERS, MOVE_TEXT, namesText, notInBackupText, restoreErrorText, sizeAndTime, verdictText, WHY_TEXT } from '../../src/features/box/rebuildTexts';

const TITLES = { rebuild: 'SD-Karte neu aufbauen', move: 'Auf eine neue SD-Karte umziehen', restore: 'Sicherung zurückspielen', backup: 'SD-Karte sichern' };
const LINUX_NOTES = [
  'In „Laufwerke“: „Löschen“ einschalten.',
  '„Laufwerke“ wählt die Größe der Zuordnungseinheit selbst, oft kleiner als 32 KB. Das geht.',
];
const isAbort = (e) => e?.name === 'AbortError';
const errorText = (e) => (e?.message ?? String(e));
const where = (place) => place.dir.path ?? (place.name || place.dir.name);

export function karteAufbauen(f, start = 'rebuild') {
  const s = card.peek();
  if (start !== 'restore' && (!s || s.status !== 'ready' || !s.catalog)) { f.meldung('Keine SD-Karte geöffnet.'); return; }
  const st = { view: start === 'restore' ? 'pick-backup' : 'why', source: null, saved: null, error: null, note: null, busy: false, progress: null, found: null, target: null, report: null };
  let ctrl = null, laeuft = false, uhr = 0;
  /** Läuft das Sichern im Hintergrund (Frank 15.11.), ist der Dialog zu und oben in der Kopfleiste steht der Fortschritt. */
  let hinten = null, versteckt = false;
  const wiederZeigen = () => { if (!versteckt) return; versteckt = false; dlg.present(f.win); };
  // Ohne feste Höhe (Audit 0.4.5, L11): so hoch wie der Inhalt, höchstens 560, darüber rollt er.
  const dlg = new Adw.Dialog({ title: TITLES[start], content_width: 640, can_close: false });
  dlg.connect('close-attempt', () => fragZu());
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar());
  const schritte = new Gtk.Label({ css_classes: ['heading'], margin_top: 4, margin_start: 12, margin_end: 12, wrap: true, justify: Gtk.Justification.CENTER });
  tv.add_top_bar(schritte);
  const inhaltSw = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true, propagate_natural_height: true, max_content_height: 560 });
  const clamp = new Adw.Clamp({ maximum_size: 620 });
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 14, margin_top: 18, margin_bottom: 18, margin_start: 18, margin_end: 18 });
  clamp.set_child(box); inhaltSw.set_child(clamp); tv.set_content(inhaltSw);
  const fuss = new Gtk.Box({ spacing: 12, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  tv.add_bottom_bar(fuss);
  dlg.set_child(tv);

  const leeren = (b) => { for (let k = b.get_first_child(); k; k = b.get_first_child()) b.remove(k); };
  const text = (t, kl = []) => new Gtk.Label({ label: t, wrap: true, xalign: 0, css_classes: kl, use_markup: false });
  const hinweis = (t, art) => {
    const b = new Gtk.Box({ spacing: 10, css_classes: ['card'] });
    b.append(new Gtk.Image({ icon_name: art === 'ok' ? 'emblem-ok-symbolic' : art === 'error' ? 'dialog-error-symbolic' : art === 'warning' ? 'dialog-warning-symbolic' : 'dialog-information-symbolic', css_classes: [art === 'ok' ? 'success' : art === 'error' ? 'error' : art === 'warning' ? 'warning' : 'accent'], valign: Gtk.Align.START, margin_start: 12, margin_top: 12 }));
    const l = text(t); l.hexpand = true; l.margin_top = l.margin_bottom = 10; l.margin_end = 12;
    b.append(l); return b;
  };
  const knoepfe = (links, rechts) => {
    leeren(fuss);
    const mk = ([label, tun, kl = []]) => { const b = new Gtk.Button({ label, css_classes: kl }); b.connect('clicked', tun); return b; };
    for (const k of links) fuss.append(mk(k));
    fuss.append(new Gtk.Box({ hexpand: true }));
    for (const k of rechts) fuss.append(mk(k));
  };
  // Nur sichern (Frank 15.11.: „Wo mach ich hier die Sicherung“): Größe sehen, Ordner wählen, fertig.
  const stepLabels = start === 'backup' ? ['Größe', 'Sichern'] : start === 'restore' ? ['Sicherung', 'Karte', 'Zurückspielen'] : ['Warum', 'Sichern', start === 'move' ? 'Neue Karte' : 'Formatieren', 'Zurückspielen'];
  const stepIndex = (v) => { if (start === 'backup') return v === 'why' ? 0 : v === 'save' || v === 'saving' ? 1 : 2; const off = start === 'restore' ? -1 : 0; return v === 'why' || v === 'pick-backup' ? 0 : v === 'save' || v === 'saving' ? 1 : v === 'target' ? 2 + off : v === 'restoring' ? 3 + off : 4 + off; };
  let lauf = null; // Balken der laufenden Ansicht: Fortschritt ändert nur ihn, nicht die Knöpfe (Audit 2, 1.8)
  const set = (patch) => { lauf = null; Object.assign(st, patch); zeige(); };
  const tick = (progress) => {
    st.progress = progress;
    hinten?.stand(progress.total ? progress.done / progress.total : null, `${plural(progress.files, 'Datei', 'Dateien')} von ${progress.totalFiles}`);
    if (!lauf) { zeige(); return; }
    lauf.kopf.label = `${lauf.titel} ${plural(progress.files, 'Datei', 'Dateien')} von ${progress.totalFiles}`;
    lauf.bar.fraction = progress.total ? progress.done / progress.total : 0;
    lauf.akt.label = progress.current ?? '';
  };
  const fehlerUndNotiz = () => { if (st.note) box.append(hinweis(st.note, 'info')); if (st.error) box.append(hinweis(st.error.join('\n'), 'error')); };
  const fortschritt = (titel, warn) => {
    const p = st.progress;
    const kopf = text(`${titel} ${p ? `${plural(p.files, 'Datei', 'Dateien')} von ${p.totalFiles}` : ''}`, ['heading']);
    box.append(kopf);
    const bar = new Gtk.ProgressBar({ fraction: p?.total ? p.done / p.total : 0 });
    if (!p) bar.pulse();
    box.append(bar);
    const akt = text(p?.current ?? '', ['caption', 'dim-label']);
    box.append(akt);
    box.append(hinweis(warn, 'warning'));
    lauf = { kopf, bar, akt, titel };
  };
  const formatHilfe = (backupAt, left = []) => {
    const step = formatStep('linux', [`Formatieren löscht alles auf der SD-Karte. Die Sicherung liegt in „${backupAt}“.`, ...(left.length ? [notInBackupText(left)] : []), ...LINUX_NOTES]);
    const b = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8 });
    b.append(text(step.text.replace(/\*\*/g, '')));
    for (const w of step.warnings ?? []) b.append(hinweis(w, 'warning'));
    return b;
  };

  // ---- Ziel: die Karte, auf die die Sicherung soll ----
  const looked = new Map();
  let zeilen = [], suche = false, gewaehlt = [], zwingen = true;
  const pruefeZiele = async () => {
    if (suche || st.view !== 'target' || !st.saved) return;
    suche = true;
    const kandidaten = new Map();
    for (const v of targetCandidates(volumes.peek())) kandidaten.set(v.id, v);
    const open = card.peek()?.volume;
    if (open && open.access !== 'snapshot') kandidaten.set(open.id, open);
    for (const v of gewaehlt) kandidaten.set(v.id, v);
    const out = [];
    const force = zwingen; zwingen = false;
    for (const v of kandidaten.values()) {
      try { const info = await plat().volumes.info(v).catch(() => v.info); out.push({ volume: v, check: await checkTargetAgain(v, st.saved.manifest, info, looked, { force }) }); }
      catch (e) { if (gewaehlt.includes(v)) out.push({ volume: v, error: errorText(e) }); }
    }
    suche = false;
    const alt = JSON.stringify(zeilen.map((r) => [r.volume.id, r.check?.judgement?.verdict, r.error]));
    zeilen = out;
    if (st.view === 'target' && alt !== JSON.stringify(out.map((r) => [r.volume.id, r.check?.judgement?.verdict, r.error]))) zeige();
  };

  const zeige = () => {
    lauf = null;
    leeren(box);
    dlg.title = TITLES[start];
    const i = stepIndex(st.view);
    // Wie überall: „Schritt N von M: Titel“ (Audit 0.4.5, L9).
    schritte.label = i < stepLabels.length ? `Schritt ${i + 1} von ${stepLabels.length}: ${stepLabels[i]}` : 'Fertig';
    // Nur sichern ist ein einziger Schritt (Frank 15.11.: „hätte nicht gedacht, auf Weiter zu klicken“): Größe,
    // Ordner, Knöpfe auf einer Seite; nichts sieht aus, als liefe es schon.
    schritte.visible = start !== 'backup';
    // Die Höhe folgt dem Inhalt nicht immer (umbrechende Zeilen): so viel ist mindestens zu sehen.
    inhaltSw.min_content_height = 140;
    const v = start === 'backup' && st.view === 'save' ? 'why' : st.view;
    if (v === 'why' && start === 'backup') {
      if (st.error) { box.append(hinweis(st.error.join('\n'), 'error')); st.error = null; }
      if (st.source) {
        box.append(text(sizeAndTime(st.source.bytes), ['title-4']));
        box.append(text(`${plural(st.source.entries.length, 'Datei', 'Dateien')}.`, ['dim-label']));
      } else { const r = new Gtk.Box({ spacing: 8 }); r.append(new Gtk.Spinner({ spinning: true })); r.append(text('SD-Karte wird gelesen …', ['dim-label'])); box.append(r); }
      if (st.source?.blocked) box.append(hinweis('Auf der SD-Karte ist noch eine Änderung unterbrochen. Erst „SD-Karte prüfen“ und reparieren.', 'warning'));
      if (st.source?.left.length) box.append(hinweis(notInBackupText(st.source.left), 'warning'));
      fehlerUndNotiz();
      // Immer im Hintergrund (Frank 15.11.: „warum sollte ich das im Vordergrund wollen“).
      knoepfe([], [['Abbrechen', () => dlg.force_close()], ['Sichern …', () => void ordnerWaehlen(true), ['suggested-action']]]);
      const geht = !!st.source && !st.source.blocked && st.source.entries.length > 0 && !st.busy;
      for (let k = fuss.get_first_child(); k; k = k.get_next_sibling()) if (k instanceof Gtk.Button && k.label !== 'Abbrechen') k.sensitive = geht;
    } else if (v === 'why') {
      if (start !== 'backup') { box.append(text(start === 'move' ? MOVE_TEXT : WHY_TEXT)); box.append(text(KEEPS_NUMBERS)); }
      if (st.source) {
        box.append(text(sizeAndTime(st.source.bytes), ['title-4']));
        box.append(text(`${plural(st.source.entries.length, 'Datei', 'Dateien')}.`, ['caption', 'dim-label']));
      } else if (!st.error) { const r = new Gtk.Box({ spacing: 8 }); r.append(new Gtk.Spinner({ spinning: true })); r.append(text('SD-Karte wird gelesen …', ['dim-label'])); box.append(r); }
      box.append(text(start === 'move' ? `Nötig: Platz für die Sicherung und eine neue SD-Karte bis 32 GB${st.source ? ` (mindestens ${formatBytes(bytesOnCard(st.source.entries))})` : ''}.` : 'Nötig: Platz für die Sicherung.', ['caption', 'dim-label']));
      if (st.source?.blocked) box.append(hinweis('Auf der SD-Karte ist noch eine Änderung unterbrochen. Erst „SD-Karte prüfen“ und reparieren.', 'warning'));
      if (st.source?.left.length) box.append(hinweis(start === 'move' ? `Nicht in der Sicherung: ${namesText(st.source.left)}. Die Box spielt das nicht ab, auf die neue Karte kommt es nicht. Es bleibt auf der alten Karte.` : notInBackupText(st.source.left), 'warning'));
      fehlerUndNotiz();
      knoepfe([], [['Abbrechen', () => dlg.force_close()], ['Weiter', () => set({ view: 'save', error: null }), ['suggested-action']]]);
      fuss.get_last_child().sensitive = !!st.source && !st.source.blocked && st.source.entries.length > 0;
    } else if (v === 'save') {
      // Der Fehler zuerst: unten stand er außerhalb des sichtbaren Teils (Bildschirmfoto 15.11.).
      if (st.error) { box.append(hinweis(st.error.join('\n'), 'error')); st.error = null; }
      box.append(text(`Ordner für die Sicherung wählen, mindestens ${formatBytes(st.source?.bytes ?? 0)} frei, ${DOCUMENTS_HINT}.`));
      box.append(text('Jede Datei wird nach dem Kopieren geprüft.', ['caption', 'dim-label']));
      fehlerUndNotiz();
      knoepfe([], [['Zurück', () => set({ view: 'why' })], ['Ordner auswählen und sichern', () => void ordnerWaehlen(), ['suggested-action']]]);
      for (let k = fuss.get_first_child(); k; k = k.get_next_sibling()) k.sensitive = !st.busy;
    } else if (v === 'saving') {
      fortschritt('SD-Karte wird gesichert …', '');
      knoepfe([['Im Hintergrund', () => { versteckt = true; dlg.force_close(); }]], [['Anhalten', () => ctrl?.abort()]]);
    } else if (v === 'pick-backup') {
      box.append(text('Ordner „TonUINO-Sicherung …“ wählen.'));
      if (st.found) {
        const g = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
        for (const b of st.found.list) {
          const r = new Adw.ActionRow({ title: b.name || b.manifest.boxName, subtitle: formatBytes(b.manifest.planned.bytes), use_markup: false });
          const k = new Gtk.Button({ label: 'Diese nehmen', valign: Gtk.Align.CENTER }); k.connect('clicked', () => sicherungNehmen(st.found.parent, b));
          r.add_suffix(k); g.append(r);
        }
        box.append(text('Welche Sicherung?', ['heading'])); box.append(g);
      }
      fehlerUndNotiz();
      knoepfe([], [['Abbrechen', () => dlg.force_close()], ['Ordner auswählen', sicherungWaehlen, ['suggested-action']]]);
    } else if (v === 'target') {
      const backupAt = where(st.saved.place);
      const fits = `Auf die Karte müssen ${formatBytes(bytesOnCard(restoreOrder(st.saved.manifest.files)))} passen.`;
      if (start !== 'restore') box.append(hinweis(`Die Sicherung ist fertig und geprüft (${formatBytes(st.saved.manifest.planned.bytes)}).`, 'ok'));
      if (start === 'rebuild') { box.append(text('Jetzt die Karte formatieren:')); box.append(formatHilfe(backupAt, st.source?.left ?? [])); }
      else {
        box.append(text(start === 'move' ? `Neue Karte einstecken, leer und FAT32. ${fits}` : `Die Sicherung „${st.saved.place.name || st.saved.manifest.boxName}“ (${formatBytes(st.saved.manifest.planned.bytes)}) ist bereit. Ziel-Karte einstecken, leer und FAT32. ${fits}`));
        const ex = new Gtk.Expander({ label: 'Formatieren' });
        ex.set_child(formatHilfe(backupAt)); box.append(ex);
      }
      box.append(text(start === 'rebuild' ? 'Danach: die Karte wieder einstecken' : 'Die Karte', ['heading']));
      const ready = zeilen.filter((r) => r.check && canRestoreTo(r.check.judgement));
      if (zeilen.length) {
        const g = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
        for (const r of zeilen) {
          const c = r.check, ok = !!c && canRestoreTo(c.judgement);
          const z = new Adw.ActionRow({ title: r.volume.label, subtitle: c ? verdictText(c.judgement, { browser: false, start, oldCard: c.sameBox }) : r.error, subtitle_lines: 0, use_markup: false });
          z.add_prefix(new Gtk.Image({ icon_name: ok ? 'emblem-ok-symbolic' : 'dialog-warning-symbolic', css_classes: [ok ? 'success' : 'warning'] }));
          if (ok) { const k = new Gtk.Button({ label: c.judgement.verdict === 'resume' ? 'Weiter zurückspielen' : 'Zurückspielen', css_classes: ['suggested-action'], valign: Gtk.Align.CENTER }); k.connect('clicked', () => zurueckspielen(c)); z.add_suffix(k); }
          g.append(z);
        }
        box.append(g);
      }
      if (!ready.length) { const r = new Gtk.Box({ spacing: 8 }); r.append(new Gtk.Spinner({ spinning: true })); r.append(text(zeilen.length ? 'Wartet auf eine leere SD-Karte …' : 'Wartet auf die SD-Karte …', ['dim-label'])); box.append(r); }
      const kz = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, halign: Gtk.Align.START });
      const wahl = new Gtk.Button({ label: 'SD-Karte selbst wählen', css_classes: ['flat'] });
      wahl.connect('clicked', async () => { try { const v = await plat().volumes.pick(); if (v) { gewaehlt = [...gewaehlt.filter((x) => x.id !== v.id), v]; void pruefeZiele(); } } catch (e) { f.meldung(`Die Karte ließ sich nicht öffnen: ${errorText(e)}`); } });
      const neu = new Gtk.Button({ label: 'Noch einmal suchen', css_classes: ['flat'] });
      neu.connect('clicked', () => { zwingen = true; void plat().volumes.refresh().catch(() => undefined).finally(() => pruefeZiele()); });
      kz.append(wahl); kz.append(neu); box.append(kz);
      fehlerUndNotiz();
      knoepfe([], [[st.saved ? 'Später' : 'Abbrechen', fragZu]]);
    } else if (v === 'restoring') {
      fortschritt('Sicherung wird zurückgespielt …', 'SD-Karte stecken lassen.');
      knoepfe([], [['Anhalten', () => ctrl?.abort()]]);
    } else if (v === 'gesichert') {
      box.append(hinweis(`Gesichert und geprüft (${formatBytes(st.saved.manifest.planned.bytes)}) in „${where(st.saved.place)}“.`, 'ok'));
      knoepfe([], [['Fertig', () => dlg.force_close(), ['suggested-action']]]);
    } else if (v === 'done') {
      box.append(hinweis(start === 'rebuild' ? 'Die SD-Karte ist frisch aufgebaut.' : start === 'move' ? 'Die neue SD-Karte ist bereit.' : 'Die Sicherung ist zurück auf der SD-Karte.', 'ok'));
      box.append(text(KEEPS_NUMBERS));
      const problems = st.report ? st.report.issues.filter((i) => i.severity !== 'info') : [];
      if (problems.length) box.append(hinweis(`„SD-Karte prüfen“ meldet noch etwas: ${problems[0].title.replace(/auf der Karte/g, 'auf der SD-Karte')}${problems.length > 1 ? ' und mehr' : ''}.`, 'warning'));
      box.append(text(`Die Sicherung bleibt in „${where(st.saved.place)}“.`, ['caption', 'dim-label']));
      fehlerUndNotiz();
      const links = st.saved?.place.name ? [['Sicherung löschen …', loeschenFragen, ['flat']]] : [];
      const rechts = [];
      if (st.target?.canEject && plat().capabilities.eject) rechts.push(['Auswerfen', async () => {
        try { const n = card.peek()?.volume.id === st.target.id ? await ejectCard() : await ejectVolume(st.target); f.meldung(`Karte ausgeworfen.${n ? ` ${n}` : ''}`); dlg.force_close(); }
        catch (e) { set({ error: ['Die Karte ließ sich nicht auswerfen.', errorText(e), 'Fenster mit Inhalt der Karte schließen und noch einmal versuchen.'] }); }
      }]);
      rechts.push(['Fertig', () => dlg.force_close(), ['suggested-action']]);
      knoepfe(links, rechts);
    }
    // Mindesthöhe nach dem Inhalt bei der wirklichen Breite (umbrechende Zeilen, Listen): sonst blieb der Dialog so
    // klein wie der erste Schritt und die Karten-Liste lag unter dem Rand. Höchstens 560 und nie höher als das Fenster.
    const [, hoch] = box.measure(Gtk.Orientation.VERTICAL, 620);
    inhaltSw.min_content_height = Math.max(140, Math.min(hoch, 560, f.win.get_height() - 220));
  };

  function fragZu() {
    if (laeuft) return;
    if (!(st.saved && (st.view === 'target' || st.view === 'pick-backup'))) { dlg.force_close(); return; }
    const d = new Adw.AlertDialog({ heading: 'Später weitermachen?', body: `Die Sicherung bleibt in „${where(st.saved.place)}“.\n\nZurückspielen: Werkstatt, „Sichern und umziehen“.` });
    d.add_response('zu', 'Schließen'); d.add_response('weiter', 'Weitermachen');
    d.set_response_appearance('weiter', Adw.ResponseAppearance.SUGGESTED); d.set_close_response('weiter');
    d.connect('response', (_d, r) => { if (r === 'zu') dlg.force_close(); });
    d.present(f.win);
  }

  function loeschenFragen() {
    const d = new Adw.AlertDialog({ heading: 'Sicherung löschen?', body: `„${where(st.saved.place)}“ (${formatBytes(st.saved.manifest.planned.bytes)}) wird gelöscht.` });
    d.add_response('nein', 'Behalten'); d.add_response('ja', 'Löschen');
    d.set_response_appearance('ja', Adw.ResponseAppearance.DESTRUCTIVE); d.set_close_response('nein');
    d.connect('response', async (_d, r) => {
      if (r !== 'ja') return;
      try { await st.saved.place.parent.remove(st.saved.place.name, { recursive: true }); f.meldung('Sicherung gelöscht'); dlg.force_close(); }
      catch (e) { set({ error: ['Die Sicherung ließ sich nicht löschen.', errorText(e), ''] }); }
    });
    d.present(f.win);
  }

  async function ordnerWaehlen(imHintergrund = false) {
    const source = st.source;
    if (!source) return;
    set({ error: null, note: null, busy: true });
    try {
      const p = plat();
      const parent = await p.pickBackupFolder({ purpose: 'backup' });
      if (!parent) return;
      if (card.peek()?.volume.id === source.volume.id && !card.peek()?.catalogOnCard) await updateCatalog(() => undefined);
      const fresh = await readCardForBackup(source.volume.root);
      const place = await prepareBackupPlace(p, parent, source.volume.root, { boxName: source.boxName, catalogId: source.catalogId, bytes: totalBytes(fresh.entries) });
      st.source = { ...source, entries: fresh.entries, bytes: totalBytes(fresh.entries), left: leftOut(fresh.scan) };
      await sichern(place, fresh.entries, imHintergrund);
    } catch (e) {
      st.error = e instanceof PlaceError ? [e.message] : ['Der Ordner ließ sich nicht verwenden.', errorText(e)];
    } finally { st.busy = false; zeige(); }
  }

  async function sichern(place, entries, imHintergrund = false) {
    const source = st.source;
    ctrl = new AbortController(); laeuft = true;
    set({ view: 'saving', progress: null });
    hinten = aufgabe('SD-Karte wird gesichert', { oeffnen: wiederZeigen, anhalten: () => ctrl?.abort() });
    // „Im Hintergrund sichern“ (Frank 15.11.: „Wo ist das mit dem Knopf für den Hintergrund“): gleich zu.
    if (imHintergrund) { versteckt = true; dlg.force_close(); }
    try {
      const manifest = await runBackup(source.volume.root, place, entries, { boxName: source.boxName, catalogId: source.catalogId, signal: ctrl.signal, onProgress: tick });
      st.saved = { place, manifest };
      st.view = start === 'backup' ? 'gesichert' : 'target';
      looked.clear(); zwingen = true;
    } catch (e) {
      if (isAbort(e)) st.note = `Angehalten. ${CARD_UNCHANGED} Mit demselben Ordner geht es dort weiter.`;
      else st.error = backupErrorText(e);
      st.view = 'save';
    } finally {
      ctrl = null; laeuft = false; hinten?.fertig(); hinten = null;
      // Im Hintergrund fertig: eine Meldung; bei Umzug und Neuaufbau geht es im Dialog weiter.
      if (versteckt) {
        const ok = !!st.saved && (st.view === 'gesichert' || st.view === 'target');
        if (ok && start === 'backup') { versteckt = false; f.meldung(`SD-Karte gesichert (${formatBytes(st.saved.manifest.planned.bytes)}).`, { aktion: { label: 'Anzeigen', run: () => { versteckt = true; zeige(); wiederZeigen(); } } }); }
        else f.meldung(ok ? 'Sicherung fertig.' : 'Sichern hat nicht geklappt.', { fehler: !ok, aktion: { label: ok ? 'Weiter' : 'Anzeigen', run: () => { zeige(); wiederZeigen(); } } });
      }
    }
  }

  async function sicherungWaehlen() {
    set({ error: null, busy: true });
    try {
      const parent = await plat().pickBackupFolder({ purpose: 'backup' });
      if (!parent) return;
      const all = await findBackups(parent);
      const list = all.filter((b) => b.manifest.complete);
      if (!list.length) { st.error = [all.length ? 'Diese Sicherung ist nicht fertig geworden.' : 'Keine Sicherung in diesem Ordner.']; return; }
      if (list.length === 1) await sicherungNehmen(parent, list[0]);
      else st.found = { parent, list };
    } catch (e) { st.error = ['Der Ordner ließ sich nicht lesen.', errorText(e)]; }
    finally { st.busy = false; zeige(); }
  }

  async function sicherungNehmen(parent, b) {
    const dir = b.name ? await parent.dir(b.name) : parent;
    st.saved = { place: { parent, dir, name: b.name, resumed: false }, manifest: b.manifest };
    st.error = null; st.view = 'target'; zwingen = true;
    zeige(); void pruefeZiele();
  }

  async function zurueckspielen(check) {
    if (!st.saved || !check.plan) return;
    ctrl = new AbortController(); laeuft = true;
    const target = check.volume;
    set({ error: null, note: null, view: 'restoring', target, progress: null });
    try {
      const report = await writeGuard.during('tracks', async () => {
        let manifest = st.saved.manifest;
        manifest = await markRestoreStarted(st.saved.place.dir, manifest).catch(() => ({ ...manifest, restoreStartedAt: Date.now() }));
        st.saved = { ...st.saved, manifest };
        await copyEntries(st.saved.place.dir, target.root, check.plan.entries, { expected: manifest.files, signal: ctrl.signal, onProgress: tick });
        return tidyAfterRestore(target, (cat) => healthContext({ catalog: cat, info: check.info, volume: target }), settings.peek().pureNumbers).catch(() => null);
      });
      await openVolume(target);
      st.report = report; st.view = 'done';
    } catch (e) {
      if (isAbort(e)) st.note = 'Angehalten. Mit derselben Karte geht es dort weiter.';
      else st.error = restoreErrorText(e, { need: check.plan ? bytesOnCard(check.plan.entries) : undefined });
      st.view = 'target';
    } finally { ctrl = null; laeuft = false; zeige(); }
  }

  // Die Karte, wie sie jetzt ist, einmal lesen: das kommt in die Sicherung.
  if (start !== 'restore') {
    readCardForBackup(s.volume.root)
      .then(({ scan, entries }) => set({ source: { volume: s.volume, boxName: s.catalog?.name ?? s.volume.label, catalogId: s.catalog.id, entries, bytes: totalBytes(entries), left: leftOut(scan), blocked: backupBlocker(scan) === 'temp' } }))
      .catch((e) => set({ error: ['Die Karte ließ sich nicht lesen.', errorText(e), `Neu einstecken und „${TITLES[start]}“ noch einmal öffnen.`] }));
  }
  // Laufwerke alle paar Sekunden ansehen, solange auf die Karte gewartet wird.
  uhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => { void pruefeZiele(); return true; });
  beimWeg(dlg, () => { if (uhr) GLib.source_remove(uhr); uhr = 0; });
  zeige();
  dlg.present(f.win);
  return dlg;
}
