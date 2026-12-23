// „Karte neu aufbauen“, „Auf eine neue Karte umziehen“ und „Sicherung zurückspielen“ wie RebuildDialog.tsx in 0.7.4:
// sichern auf den Computer, formatieren (mit dem Werkzeug des Systems), in der Reihenfolge der Box zurückspielen.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { effect, signal } from '@preact/signals';
import { beimWeg } from './weg';
import { kv } from '../../src/platform/web/idb';
import { formatBytes, plural } from '../../src/app/format';
import { isCard } from '../../src/app/cardkey';
import { card, ejectCard, ejectVolume, healthContext, openCardKey, openVolume, plat, settings, updateCatalog, volumes } from '../../src/app/state';
import { writeGuard } from '../../src/app/writeguard';
import { formatStep } from '../../src/core/tonuino/guide';
import { CATALOG_FILE } from '../../src/core/tonuino/sd';
import { sdWords } from '../../src/core/tonuino/sdwords';
import { aufgabe } from './hintergrund';
import { backupBlocker, bytesOnCard, checkUnfinished, copyEntries, findBackups, leftOut, markRestoreStarted, restoreOrder, totalBytes } from '../../src/core/tonuino/rebuild';
import { checkTargetAgain, DOCUMENTS_HINT, FOLDER_NOT_FORMATTED, isFolderCard, neverFormat, PlaceError, prepareBackupPlace, readCardForBackup, runBackup, targetCandidates, tidyAfterRestore } from '../../src/features/box/rebuildFlow';
import { type RebuildStart, backupErrorText, canRestoreTo, CARD_UNCHANGED, KEEPS_NUMBERS, MOVE_TEXT, namesText, notInBackupText, restoreErrorText, sizeAndTime, unreadCount, unreadList, unreadText, verdictText, WHY_TEXT } from '../../src/features/box/rebuildTexts';

const TITLES = { rebuild: 'SD-Karte neu aufbauen', move: 'Auf eine neue SD-Karte umziehen', restore: 'Sicherung zurückspielen', backup: 'SD-Karte sichern' };
const LINUX_NOTES = [
  'In „Laufwerke“: „Löschen“ einschalten.',
  '„Laufwerke“ wählt die Größe der Zuordnungseinheit selbst, oft kleiner als 32 KB. Das geht.',
];
/** „3 von 1.493 Dateien fehlen, auch die Namen der Ordner.“ */
const fehltText = (m) => `${zahl(m.missing)} von ${plural(m.planned.files, 'Datei', 'Dateien')} ${m.missing === 1 ? 'fehlt' : 'fehlen'}${m.files.some((x) => x.path === CATALOG_FILE) ? '' : ', auch die Namen'}.`;
/** Was nicht in der Sicherung ist: nicht lesbar auf der SD-Karte, oder das Sichern wurde nicht fertig. */
const luecke = (m) => (m.unreadable?.length ? `${unreadText(m.unreadable)} und ${m.missing === 1 ? 'fehlt' : 'fehlen'} in der Sicherung.${m.missing > m.unreadable.length ? ` Zusammen fehlen ${zahl(m.missing)} Dateien.` : ''}` : `Diese Sicherung ist nicht fertig geworden. ${fehltText(m)}`);
const isAbort = (e) => e?.name === 'AbortError';
const errorText = (e) => sdWords(e?.message ?? String(e));
const where = (place) => place.dir.path ?? (place.name || place.dir.name);

// ---- Zuletzt gesichert: je SD-Karte (Nummer ihres Verzeichnisses), auf diesem Computer gemerkt ----
interface Gesichert { am: number; ort: string; /** So viele Dateien ließen sich nicht lesen. */ fehlt?: number }
const gesichertSchluessel = (id) => `gesichert:${id}`;
const gesichertNeu = signal(0);
const merkeSicherung = async (id, am: number, ort: string, fehlt = 0) => {
  if (!id) return;
  const alt = await kv.get<Gesichert>(gesichertSchluessel(id));
  if ((alt?.am ?? 0) <= am) await kv.set(gesichertSchluessel(id), { am, ort, ...(fehlt ? { fehlt } : {}) });
  gesichertNeu.value++;
};
const tag = (am: number) => { const d = new Date(am); return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); };
// ---- Das Sichern, das gerade läuft (höchstens eines); `wartet`: im Hintergrund zu Ende, der Dialog wartet auf den nächsten Klick ----
const sichertGerade = signal(null);
const zahl = (n: number) => n.toLocaleString('de-DE');
// Dasselbe Maß wie der Balken: Dateien gezählt stand da „523 von 1.397“, wo der Balken bei 4 % war (viele kleine zuerst).
const standText = (p) => (p.waiting ? 'Wartet, bis die SD-Karte fertig beschrieben ist' : `${p.total ? Math.min(100, Math.floor((p.done / p.total) * 100)) : 0} %${p.unread ? `, ${plural(p.unread, 'Datei', 'Dateien')} nicht lesbar` : ''}`);

/** Die Zeilen, von denen aus gesichert wird, je Weg in den Dialog: solange es läuft, steht der Stand an der Zeile (Fund B1); ein Klick darauf zeigt den Dialog wieder. */
export function sichernStand(zeilen: Record<string, Adw.ActionRow>, seite) {
  for (const [start, zeile] of Object.entries(zeilen)) {
    const sonst = zeile.subtitle;
    const dreh = new Gtk.Spinner({ visible: false, valign: Gtk.Align.CENTER });
    zeile.add_suffix(dreh);
    beimWeg(seite, effect(() => {
      const l = sichertGerade.value, hier = l?.start === start;
      dreh.visible = dreh.spinning = hier && !l.wartet;
      zeile._pfeil.visible = !dreh.visible;
      if (hier) zeile.subtitle = l.wartet ? l.text : `Wird gesichert … ${l.text}`;
      else if (start !== 'backup') zeile.subtitle = sonst;
    }));
  }
  if (zeilen.backup) zuletztGesichert(zeilen.backup, seite);
}

/** Unter „SD-Karte sichern“ steht, wann und wohin (der gewählte Ordner, nicht der mit dem Datum darin) zuletzt gesichert wurde; nach dem Sichern gleich neu. */
function zuletztGesichert(zeile, seite) {
  const zeige = async () => {
    const id = card.peek()?.catalog?.id;
    if (!id || sichertGerade.peek()?.start === 'backup') return;
    const g = await kv.get<Gesichert>(gesichertSchluessel(id)).catch(() => undefined);
    if (sichertGerade.peek()?.start === 'backup') return;
    zeile.subtitle_lines = 0;
    zeile.subtitle = g?.am ? `Zuletzt gesichert: ${tag(g.am)}, Ordner „${GLib.path_get_basename(GLib.path_get_dirname(g.ort))}“${g.fehlt ? `, ${plural(g.fehlt, 'Datei', 'Dateien')} nicht lesbar` : ''}` : 'Noch keine Sicherung bekannt';
    zeile.tooltip_text = g?.ort ?? null;
  };
  beimWeg(seite, effect(() => { gesichertNeu.value; card.value?.catalog?.id; if (!sichertGerade.value) void zeige(); }));
}

export function karteAufbauen(f: Fenster, start: RebuildStart | 'backup' = 'rebuild') {
  // Es sichert schon: denselben Dialog wieder zeigen, kein zweites Sichern daneben.
  const schon = start === 'restore' ? null : sichertGerade.peek();
  if (schon && (schon.start === start || !schon.wartet)) { if (schon.start === start) schon.zeigen(); else f.meldung('Die SD-Karte wird gerade gesichert', { aktion: { label: 'Anzeigen', run: schon.zeigen } }); return; }
  const s = card.peek();
  if (start !== 'restore' && (!s || s.status !== 'ready' || !s.catalog)) { f.meldung('Keine SD-Karte geöffnet.'); return; }
  const key = start === 'restore' ? undefined : openCardKey(); // die SD-Karte, die gesichert wird
  const st = { view: start === 'restore' ? 'pick-backup' : 'why', source: null, saved: null, error: null, note: null, busy: false, progress: null, found: null, target: null, report: null };
  let ctrl = null, laeuft = false, uhr = 0;
  const namenListe = s?.catalog ?? null;
  /** Läuft das Sichern im Hintergrund (Frank 15.11.), ist der Dialog zu und oben in der Kopfleiste steht der Fortschritt. */
  let hinten = null, versteckt = false;
  const wiederZeigen = () => { if (!versteckt) return; versteckt = false; if (sichertGerade.peek()?.wartet) sichertGerade.value = null; uhrAn(); dlg.present(f.win); };
  // Ohne feste Höhe (Audit 0.4.5, L11): so hoch wie der Inhalt, höchstens 560, darüber rollt er.
  const dlg = new Adw.Dialog({ title: TITLES[start], content_width: 640, can_close: false });
  dlg.connect('close-attempt', () => fragZu());
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar());
  const schritte = new Gtk.Label({ css_classes: ['heading'], margin_top: 4, margin_start: 12, margin_end: 12, wrap: true, justify: Gtk.Justification.CENTER });
  tv.add_top_bar(schritte);
  const inhaltSw = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true });
  const clamp = new Adw.Clamp({ maximum_size: 640, tightening_threshold: 640 });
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
  const stepLabels = start === 'backup' ? ['Größe', 'Sichern'] : start === 'restore' ? ['Sicherung', 'SD-Karte', 'Zurückspielen'] : ['Warum', 'Sichern', start === 'move' ? 'Neue SD-Karte' : 'Formatieren', 'Zurückspielen'];
  const stepIndex = (v) => { if (start === 'backup') return v === 'why' ? 0 : v === 'save' || v === 'saving' || v === 'luecken' ? 1 : 2; const off = start === 'restore' ? -1 : 0; return v === 'why' || v === 'pick-backup' ? 0 : v === 'save' || v === 'saving' || v === 'luecken' ? 1 : v === 'target' ? 2 + off : v === 'restoring' ? 3 + off : 4 + off; };
  let lauf = null; // Balken der laufenden Ansicht: Fortschritt ändert nur ihn, nicht die Knöpfe (Audit 2, 1.8)
  const set = (patch) => { lauf = null; Object.assign(st, patch); zeige(); };
  let gezeigt = 0;
  const tick = (progress) => {
    st.progress = progress;
    hinten?.stand(progress.total ? progress.done / progress.total : null, standText(progress));
    const jetzt = Date.now();
    if (hinten && jetzt - gezeigt > 300) { gezeigt = jetzt; sichertGerade.value = { start, text: standText(progress), zeigen: wiederZeigen }; }
    if (!lauf) { zeige(); return; }
    lauf.kopf.label = `${lauf.titel} ${standText(progress)}`;
    lauf.bar.fraction = progress.total ? progress.done / progress.total : 0;
    lauf.akt.label = progress.current ?? '';
  };
  // Oben gezeigt, nicht noch einmal unten; der Fehler bleibt bis zum nächsten Versuch stehen: der Dialog zeichnet sich
  // auch neu, während er im Hintergrund zu ist, und zeigte ihn danach nicht mehr.
  let obenGezeigt = false;
  const fehlerOben = () => { if (!st.error) return; obenGezeigt = true; box.append(hinweis(st.error.join('\n'), 'error')); };
  const fehlerUndNotiz = () => { if (st.note) box.append(hinweis(st.note, 'info')); if (st.error && !obenGezeigt) box.append(hinweis(st.error.join('\n'), 'error')); };
  const fortschritt = (titel, warn) => {
    const p = st.progress;
    const kopf = text(`${titel} ${p ? standText(p) : ''}`, ['heading']);
    box.append(kopf);
    const bar = new Gtk.ProgressBar({ fraction: p?.total ? p.done / p.total : 0 });
    if (!p) bar.pulse();
    box.append(bar);
    const akt = text(p?.current ?? '', ['caption', 'dim-label']);
    box.append(akt);
    box.append(hinweis(warn, 'warning'));
    lauf = { kopf, bar, akt, titel };
  };
  /** Was sich nicht lesen ließ, mit den Namen aus der Liste der SD-Karte. */
  const unlesbarListe = (m) => {
    const namen = unreadList(m.unreadable, namenListe);
    const l = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
    for (const x of namen.slice(0, 200)) l.append(new Adw.ActionRow({ title: x.title, subtitle: x.where, use_markup: false, title_lines: 0, subtitle_lines: 0 }));
    if (namen.length > 200) l.append(new Adw.ActionRow({ title: `und ${zahl(namen.length - 200)} weitere`, use_markup: false }));
    return l;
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
      try {
        const info = await plat().volumes.info(v).catch(() => v.info);
        const check = await checkTargetAgain(v, st.saved.manifest, info, looked, { force });
        // Wo die Sicherung liegt und bei Ordnern auf dem Computer heißt es nie „muss zuerst formatiert werden“.
        const nie = canRestoreTo(check.judgement) ? undefined : await neverFormat(plat(), v.root, st.saved.place.dir);
        if (!nie) out.push({ volume: v, check });
        else if (gewaehlt.includes(v) || v.id !== open?.id) out.push({ volume: v, error: nie });
      }
      catch (e) { if (gewaehlt.includes(v)) out.push({ volume: v, error: errorText(e) }); }
    }
    suche = false;
    const alt = JSON.stringify(zeilen.map((r) => [r.volume.id, r.check?.judgement?.verdict, r.error]));
    zeilen = out;
    if (st.view === 'target' && alt !== JSON.stringify(out.map((r) => [r.volume.id, r.check?.judgement?.verdict, r.error]))) zeige();
  };

  const zeige = () => {
    lauf = null; obenGezeigt = false;
    leeren(box);
    dlg.title = TITLES[start];
    const i = stepIndex(st.view);
    // Wie überall: „Schritt N von M: Titel“ (Audit 0.4.5, L9).
    schritte.label = i < stepLabels.length ? `Schritt ${i + 1} von ${stepLabels.length}: ${stepLabels[i]}` : 'Fertig';
    // Nur sichern ist ein einziger Schritt (Frank 15.11.: „hätte nicht gedacht, auf Weiter zu klicken“): Größe,
    // Ordner, Knöpfe auf einer Seite; nichts sieht aus, als liefe es schon.
    schritte.visible = start !== 'backup';
    // Die Höhe folgt dem Inhalt nicht immer (umbrechende Zeilen): so viel ist mindestens zu sehen.
    inhaltSw.min_content_height = 80;
    const v = start === 'backup' && st.view === 'save' ? 'why' : st.view;
    if (v === 'why' && start === 'backup') {
      fehlerOben();
      if (st.source) {
        box.append(text(sizeAndTime(st.source.bytes, true), ['title-4']));
        box.append(text(`${plural(st.source.entries.length, 'Datei', 'Dateien')}.`, ['dim-label']));
      } else { const r = new Gtk.Box({ spacing: 8 }); r.append(new Gtk.Spinner({ spinning: true })); r.append(text('SD-Karte wird gelesen …', ['dim-label'])); box.append(r); }
      if (st.source?.blocked) box.append(hinweis('Auf der SD-Karte ist noch eine Änderung unterbrochen. Erst „SD-Karte prüfen“ und reparieren.', 'warning'));
      if (st.source?.left.length) box.append(hinweis(notInBackupText(st.source.left), 'warning'));
      fehlerUndNotiz();
      // Immer im Hintergrund (Frank 15.11.: „warum sollte ich das im Vordergrund wollen“).
      knoepfe([], [['Abbrechen', () => dlg.force_close()], ['Ordner auswählen und sichern', () => void ordnerWaehlen(true), ['suggested-action']]]);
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
      if (st.source?.left.length) box.append(hinweis(start === 'move' ? `Nicht in der Sicherung: ${namesText(st.source.left)}. Die Box spielt das nicht ab, auf die neue SD-Karte kommt es nicht. Es bleibt auf der alten.` : notInBackupText(st.source.left), 'warning'));
      fehlerUndNotiz();
      knoepfe([], [['Abbrechen', () => dlg.force_close()], ['Weiter', () => set({ view: 'save', error: null }), ['suggested-action']]]);
      fuss.get_last_child().sensitive = !!st.source && !st.source.blocked && st.source.entries.length > 0;
    } else if (v === 'save') {
      // Der Fehler zuerst: unten stand er außerhalb des sichtbaren Teils (Bildschirmfoto 15.11.).
      fehlerOben();
      box.append(text(`Ordner für die Sicherung wählen, mindestens ${formatBytes(st.source?.bytes ?? 0)} frei, ${DOCUMENTS_HINT}.`));
      box.append(text('Jede Datei wird nach dem Kopieren geprüft.', ['caption', 'dim-label']));
      fehlerUndNotiz();
      knoepfe([], [['Zurück', () => set({ view: 'why', error: null })], ['Ordner auswählen und sichern', () => void ordnerWaehlen(), ['suggested-action']]]);
      for (let k = fuss.get_first_child(); k; k = k.get_next_sibling()) k.sensitive = !st.busy;
    } else if (v === 'saving') {
      fortschritt('SD-Karte wird gesichert …', 'SD-Karte stecken lassen.');
      knoepfe([['Im Hintergrund', () => { versteckt = true; dlg.force_close(); }]], [['Anhalten', () => ctrl?.abort()]]);
    } else if (v === 'pick-backup') {
      box.append(text('Ordner „TonUINO-Sicherung …“ wählen.'));
      if (st.found) {
        const g = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
        for (const b of st.found.list) {
          const r = new Adw.ActionRow({ title: b.name || b.manifest.boxName, subtitle: [formatBytes(totalBytes(b.manifest.files)), ...(b.manifest.missing ? [b.manifest.unreadable?.length ? luecke(b.manifest) : `Nicht fertig geworden. ${fehltText(b.manifest)}`] : [])].join('\n'), subtitle_lines: 0, use_markup: false });
          const k = new Gtk.Button({ label: 'Diese nehmen', valign: Gtk.Align.CENTER }); k.connect('clicked', () => sicherungNehmen(st.found.parent, b));
          r.add_suffix(k); g.append(r);
        }
        box.append(text('Welche Sicherung?', ['heading'])); box.append(g);
      }
      fehlerUndNotiz();
      knoepfe([], [['Abbrechen', () => dlg.force_close()], ['Ordner auswählen', sicherungWaehlen, ['suggested-action']]]);
    } else if (v === 'target') {
      const backupAt = where(st.saved.place);
      const fits = `Auf die SD-Karte müssen ${formatBytes(bytesOnCard(restoreOrder(st.saved.manifest.files)))} passen.`;
      if (st.saved.manifest.missing) box.append(hinweis(luecke(st.saved.manifest), 'warning'));
      if (start !== 'restore') box.append(hinweis(`${st.saved.manifest.missing ? 'Der Rest ist gesichert und geprüft' : 'Die Sicherung ist fertig und geprüft'} (${formatBytes(totalBytes(st.saved.manifest.files))}).`, 'ok'));
      if (start === 'rebuild') { box.append(text('Jetzt die SD-Karte formatieren:')); box.append(formatHilfe(backupAt, st.source?.left ?? [])); }
      else {
        box.append(text(start === 'move' ? `Neue SD-Karte einstecken, leer und FAT32. ${fits}` : `Die Sicherung „${st.saved.place.name || st.saved.manifest.boxName}“ (${formatBytes(totalBytes(st.saved.manifest.files))}) ist bereit. SD-Karte einstecken, leer und FAT32. ${fits}`));
        const ex = new Gtk.Expander({ label: 'Formatieren' });
        ex.set_child(formatHilfe(backupAt)); box.append(ex);
        ex.connect('notify::expanded', () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { hoehe(); return GLib.SOURCE_REMOVE; }));
      }
      box.append(text(start === 'rebuild' ? 'Danach: die SD-Karte wieder einstecken' : 'SD-Karte', ['heading']));
      const ready = zeilen.filter((r) => r.check && canRestoreTo(r.check.judgement));
      if (zeilen.length) {
        const g = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
        for (const r of zeilen) {
          const c = r.check, ok = !!c && canRestoreTo(c.judgement);
          const z = new Adw.ActionRow({ title: r.volume.label, subtitle: c ? verdictText(c.judgement, { browser: false, start: start as RebuildStart, oldCard: c.sameBox, unread: st.saved.manifest.unreadable }) : r.error, subtitle_lines: 0, use_markup: false });
          z.add_prefix(new Gtk.Image({ icon_name: ok ? 'emblem-ok-symbolic' : 'dialog-warning-symbolic', css_classes: [ok ? 'success' : 'warning'] }));
          if (ok) { const k = new Gtk.Button({ label: c.judgement.verdict === 'resume' ? 'Weiter zurückspielen' : 'Zurückspielen', css_classes: ['suggested-action'], valign: Gtk.Align.CENTER }); k.connect('clicked', () => zurueckspielen(c)); z.add_suffix(k); }
          g.append(z);
        }
        box.append(g);
      }
      if (!ready.length) { const r = new Gtk.Box({ spacing: 8 }); r.append(new Gtk.Spinner({ spinning: true })); r.append(text(zeilen.length ? 'Wartet auf eine leere SD-Karte …' : 'Wartet auf die SD-Karte …', ['dim-label'])); box.append(r); }
      const kz = new Gtk.Box({ spacing: 12 });
      const wahl = new Gtk.Button({ label: 'SD-Karte selbst wählen' });
      wahl.connect('clicked', async () => { try { const v = await plat().volumes.pick(); if (v) { gewaehlt = [...gewaehlt.filter((x) => x.id !== v.id), v]; void pruefeZiele(); } } catch (e) { f.meldung(`Die SD-Karte ließ sich nicht öffnen: ${errorText(e)}`); } });
      const neu = new Gtk.Button({ label: 'Noch einmal suchen' });
      neu.connect('clicked', () => { zwingen = true; void plat().volumes.refresh().catch(() => undefined).finally(() => pruefeZiele()); });
      kz.append(wahl); kz.append(neu); box.append(kz);
      fehlerUndNotiz();
      knoepfe([], [[st.saved ? 'Später' : 'Abbrechen', fragZu]]);
    } else if (v === 'restoring') {
      fortschritt('Sicherung wird zurückgespielt …', 'SD-Karte stecken lassen.');
      knoepfe([], [['Anhalten', () => ctrl?.abort()]]);
    } else if (v === 'gesichert') {
      const m = st.saved.manifest;
      if (m.unreadable?.length) {
        box.append(hinweis(`${luecke(m)} Die SD-Karte geht vermutlich kaputt.`, 'warning'));
        box.append(unlesbarListe(m));
      }
      box.append(hinweis(`${m.unreadable?.length ? 'Der Rest ist gesichert und geprüft' : 'Gesichert und geprüft'} (${formatBytes(totalBytes(m.files))}) in „${where(st.saved.place)}“.`, 'ok'));
      fehlerUndNotiz();
      knoepfe([], [...(m.unreadable?.length ? [['Noch einmal lesen', () => void nochmalLesen()]] : []), ['Fertig', () => dlg.force_close(), ['suggested-action']]]);
    } else if (v === 'luecken') {
      // Vor dem Formatieren: erst wenn klar ist, was dabei verloren geht, geht es weiter.
      const m = st.saved.manifest, n = m.unreadable.length;
      fehlerOben();
      box.append(hinweis(`${luecke(m)} ${start === 'move' ? `Auf die neue SD-Karte ${n === 1 ? 'kommt das' : 'kommen sie'} nicht, auf der alten ${n === 1 ? 'bleibt es' : 'bleiben sie'}.` : `Nach dem Formatieren ${n === 1 ? 'ist das' : 'sind sie'} weg.`}`, 'warning'));
      box.append(unlesbarListe(m));
      box.append(text('Manchmal liest ein anderer Kartenleser sie noch.', ['caption', 'dim-label']));
      fehlerUndNotiz();
      knoepfe([], [['Abbrechen', fragZu], ['Noch einmal lesen', () => void nochmalLesen()], [n > 1 ? `Ohne ${unreadCount(m.unreadable)} weiter` : /Titel/.test(unreadCount(m.unreadable)) ? 'Ohne diesen Titel weiter' : 'Ohne diese Datei weiter', () => set({ view: 'target', error: null, note: null }), [start === 'rebuild' ? 'destructive-action' : 'suggested-action']]]);
    } else if (v === 'done') {
      box.append(hinweis(start === 'rebuild' ? 'Die SD-Karte ist frisch aufgebaut.' : start === 'move' ? 'Die neue SD-Karte ist bereit.' : 'Die Sicherung ist zurück auf der SD-Karte.', 'ok'));
      box.append(text(KEEPS_NUMBERS));
      if (st.saved.manifest.missing) box.append(hinweis(st.saved.manifest.unreadable?.length ? luecke(st.saved.manifest) : fehltText(st.saved.manifest), 'warning'));
      const problems = st.report ? st.report.issues.filter((i) => i.severity !== 'info') : [];
      if (problems.length) box.append(hinweis(`„SD-Karte prüfen“ meldet noch etwas: ${sdWords(problems[0].title)}${problems.length > 1 ? ' und mehr' : ''}.`, 'warning'));
      box.append(text(`Die Sicherung bleibt in „${where(st.saved.place)}“.`, ['caption', 'dim-label']));
      fehlerUndNotiz();
      const links = st.saved?.place.name ? [['Sicherung löschen …', loeschenFragen, ['flat']]] : [];
      const rechts = [];
      if (st.target?.canEject && plat().capabilities.eject) rechts.push(['Auswerfen', async () => {
        try { const n = card.peek()?.volume.id === st.target.id ? await ejectCard() : await ejectVolume(st.target); f.meldung(`SD-Karte ausgeworfen.${n ? ` ${n}` : ''}`); dlg.force_close(); }
        catch (e) { set({ error: ['Die SD-Karte ließ sich nicht auswerfen.', errorText(e), 'Fenster mit Inhalt der SD-Karte schließen und noch einmal versuchen.'] }); }
      }]);
      rechts.push(['Fertig', () => dlg.force_close(), ['suggested-action']]);
      knoepfe(links, rechts);
    }
    hoehe();
  };
  function hoehe() {
    // Mindesthöhe nach dem Inhalt bei der wirklichen Breite (umbrechende Zeilen, Listen): sonst blieb der Dialog so
    // klein wie der erste Schritt und die Karten-Liste lag unter dem Rand. Höchstens 560 und nie höher als das Fenster.
    // Gemessen wird die Klemme samt Inhalt bei der Breite des Dialogs: der Kasten allein war schmaler, als hier angenommen, und die letzte Zeile lag unter dem Rand (Fund B2).
    const [, hoch] = clamp.measure(Gtk.Orientation.VERTICAL, Math.min(640, f.win.get_width()));
    inhaltSw.min_content_height = Math.max(80, Math.min(hoch, 560, f.win.get_height() - 220));
  }

  function fragZu() {
    if (laeuft) return;
    if (!(st.saved && (st.view === 'target' || st.view === 'pick-backup' || st.view === 'luecken'))) { dlg.force_close(); return; }
    const d = new Adw.AlertDialog({ heading: 'Jetzt aufhören?', body: `Die Sicherung bleibt in „${where(st.saved.place)}“.\n\nZurückspielen: Werkstatt, „Sichern und umziehen“.` });
    d.add_response('weiter', 'Zurück'); d.add_response('zu', 'Später weitermachen');
    d.set_default_response('weiter'); d.set_close_response('weiter');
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
      if (key && isCard(card.peek(), key) && !card.peek()?.catalogOnCard) await updateCatalog(() => undefined, { key }).catch((e) => printerr(`Sichern ohne Namensliste, die SD-Karte lässt sich nicht beschreiben: ${errorText(e)}`));
      const fresh = await readCardForBackup(source.volume.root);
      const place = await prepareBackupPlace(p, parent, source.volume.root, { boxName: source.boxName, catalogId: source.catalogId, bytes: totalBytes(fresh.entries) });
      st.source = { ...source, entries: fresh.entries, bytes: totalBytes(fresh.entries), left: leftOut(fresh.scan) };
      await sichern(place, fresh.entries, imHintergrund);
    } catch (e) {
      st.error = e instanceof PlaceError ? [e.message] : ['Der Ordner ließ sich nicht verwenden.', errorText(e)];
    } finally { st.busy = false; zeige(); }
  }

  /** Dieselbe Sicherung noch einmal: was schon gut darin liegt, wird nur geprüft, der Rest noch einmal gelesen. */
  async function nochmalLesen() {
    const source = st.source;
    if (!source || laeuft) return;
    try {
      const fresh = await readCardForBackup(source.volume.root);
      st.source = { ...source, entries: fresh.entries, bytes: totalBytes(fresh.entries), left: leftOut(fresh.scan) };
      st.error = null; st.note = null;
      await sichern(st.saved.place, fresh.entries);
    } catch (e) { st.error = ['Die SD-Karte ließ sich nicht lesen.', errorText(e)]; }
    zeige();
  }

  async function sichern(place, entries, imHintergrund = false) {
    const source = st.source;
    ctrl = new AbortController(); laeuft = true;
    set({ view: 'saving', progress: null });
    sichertGerade.value = { start, text: '', zeigen: wiederZeigen };
    hinten = aufgabe('SD-Karte wird gesichert', { oeffnen: wiederZeigen, anhalten: () => ctrl?.abort() });
    // „Im Hintergrund sichern“ (Frank 15.11.: „Wo ist das mit dem Knopf für den Hintergrund“): gleich zu.
    if (imHintergrund) { versteckt = true; dlg.force_close(); }
    try {
      const manifest = await runBackup(source.volume.root, place, entries, { boxName: source.boxName, catalogId: source.catalogId, skipUnreadable: true, signal: ctrl.signal, onProgress: tick });
      st.saved = { place, manifest };
      void merkeSicherung(source.catalogId, Date.now(), where(place), manifest.missing).catch(() => undefined);
      st.view = start === 'backup' ? 'gesichert' : manifest.unreadable?.length ? 'luecken' : 'target';
      looked.clear(); zwingen = true;
    } catch (e) {
      if (isAbort(e)) st.note = `Angehalten. ${CARD_UNCHANGED} Mit demselben Ordner geht es dort weiter.`;
      else st.error = backupErrorText(e).map(sdWords);
      // Beim zweiten Lesen angehalten oder gescheitert: die Sicherung von vorher gilt weiter.
      st.view = st.saved ? (start === 'backup' ? 'gesichert' : 'luecken') : 'save';
    } finally {
      ctrl = null; laeuft = false; hinten?.fertig(); hinten = null; sichertGerade.value = null;
      // Im Hintergrund fertig: eine Meldung; bei Umzug und Neuaufbau geht es im Dialog weiter.
      if (versteckt) {
        const ok = !!st.saved && (st.view === 'gesichert' || st.view === 'target' || st.view === 'luecken');
        const offen = ok && st.saved.manifest.unreadable?.length ? unreadText(st.saved.manifest.unreadable) : '';
        if (ok && start === 'backup') { versteckt = false; f.meldung(offen ? `SD-Karte gesichert, aber ${offen}.` : `SD-Karte gesichert (${formatBytes(st.saved.manifest.planned.bytes)}).`, { fehler: !!offen, aktion: { label: 'Anzeigen', run: () => { versteckt = true; zeige(); wiederZeigen(); } } }); }
        else sichertGerade.value = { start, text: offen ? `Sicherung fertig, ${offen}` : ok ? 'Sicherung fertig, weiter mit der SD-Karte' : 'Sichern hat nicht geklappt', zeigen: () => { zeige(); wiederZeigen(); }, wartet: true };
        if (versteckt) f.meldung(offen ? `Sicherung fertig, aber ${offen}.` : ok ? 'Sicherung fertig.' : 'Sichern hat nicht geklappt.', { fehler: !ok || !!offen, aktion: { label: ok ? 'Weiter' : 'Anzeigen', run: () => { zeige(); wiederZeigen(); } } });
      }
    }
  }

  async function sicherungWaehlen() {
    set({ error: null, busy: true });
    try {
      const parent = await plat().pickBackupFolder({ purpose: 'backup' });
      if (!parent) return;
      const all = await findBackups(parent);
      // Auch unfertige: was darin liegt, lässt sich zurückspielen; wie viel fehlt, steht dabei (Fund W2).
      const list = [];
      for (const b of all) {
        const manifest = await checkUnfinished(b.name ? await parent.dir(b.name) : parent, b.manifest);
        if (manifest.files.length) list.push({ ...b, manifest });
      }
      if (!list.length) { st.error = [all.length ? 'Diese Sicherung ist leer.' : 'Keine Sicherung in diesem Ordner.']; return; }
      if (list.length === 1 && !list[0].manifest.missing) await sicherungNehmen(parent, list[0]);
      else st.found = { parent, list };
    } catch (e) { st.error = ['Der Ordner ließ sich nicht lesen.', errorText(e)]; }
    finally { st.busy = false; zeige(); }
  }

  async function sicherungNehmen(parent, b) {
    const dir = b.name ? await parent.dir(b.name) : parent;
    st.saved = { place: { parent, dir, name: b.name, resumed: false }, manifest: b.manifest };
    if (!b.manifest.missing) void merkeSicherung(b.manifest.catalogId, b.manifest.updatedAt, where(st.saved.place)).catch(() => undefined);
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
      if (isAbort(e)) st.note = 'Angehalten. Mit derselben SD-Karte geht es dort weiter.';
      else st.error = restoreErrorText(e, { need: check.plan ? bytesOnCard(check.plan.entries) : undefined }).map(sdWords);
      st.view = 'target';
    } finally { ctrl = null; laeuft = false; zeige(); }
  }

  // Die Karte, wie sie jetzt ist, einmal lesen: das kommt in die Sicherung.
  if (start !== 'restore') {
    Promise.all([readCardForBackup(s.volume.root), start === 'rebuild' && isFolderCard(plat(), s.volume.root)])
      // Ohne source geht es nicht weiter: Formatieren träfe das Laufwerk des Computers.
      .then(([{ scan, entries }, ordner]) => ordner ? set({ error: [FOLDER_NOT_FORMATTED] }) : set({ source: { volume: s.volume, boxName: s.catalog?.name ?? s.volume.label, catalogId: s.catalog.id, entries, bytes: totalBytes(entries), left: leftOut(scan), blocked: backupBlocker(scan) === 'temp' } }))
      .catch((e) => set({ error: ['Die SD-Karte ließ sich nicht lesen.', errorText(e), `Neu einstecken und „${TITLES[start]}“ noch einmal öffnen.`] }));
  }
  // Laufwerke alle paar Sekunden ansehen, solange auf die Karte gewartet wird; auch wieder, wenn der Dialog aus dem Hintergrund zurückkommt (Fund R6).
  function uhrAn() {
    if (uhr) return;
    uhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => { void pruefeZiele(); return true; });
    beimWeg(dlg, () => { if (uhr) GLib.source_remove(uhr); uhr = 0; });
  }
  uhrAn();
  zeige();
  dlg.present(f.win);
  return dlg;
}
