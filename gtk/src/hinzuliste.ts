// Die Titel in „Titel hinzufügen“: auswählen (Klick, Strg, Umschalt, Strg+A oder Kästchen), verschieben, weglassen.
// Bedienung wie in der Titelliste eines Ordners (fach.ts), nur liegt hier noch nichts auf der SD-Karte.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import { formatDuration, plural } from '../../src/app/format';
import { isPlayableAsIs } from '../../src/core/library/grouping';
import { restoreAlbum, session, untrimTrack, updateTracks, type ImportAlbum } from '../../src/features/add/session';
import { textDialog } from './fachdialoge';
import { hoerKnopf, zuschneiden } from './hinzuteile';

/** So viele Titel zeigt eine Liste höchstens (mehr als 255 passen in keinen Ordner). */
const HOECHSTENS = 250;
const nurText = (t: string) => t.replace(/\s+/g, ' ').trim();

/** `anker`: ein Widget, das den ganzen Dialog über bleibt; daran hängen die Menüs. */
export function titelListen(f: Fenster, dlg, anker) {
  const listen = new Map<string, any>(); // Album → { a, lb, zeilen, kopf }
  let album = ''; // nur in einem Album ist etwas gewählt
  let gewaehlt = new Set<object>(); // die Dateien der gewählten Titel
  let modus = false; // Kästchen an den Zeilen
  let baut = false, fokusAuf: { id: string; source: object } | null = null;
  /** `ganz`: der Schritt nahm den letzten Titel; dann ist das Album samt Platz in der Liste darin. */
  const schritte: { id: string; tracks: any[]; ganz?: any; platz?: number }[] = [];

  const leiste = new Gtk.ActionBar({ revealed: false });
  const text = new Gtk.Label({ xalign: 0, ellipsize: 3, css_classes: ['heading'] });
  const ab = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Auswahl aufheben', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  const hoch = new Gtk.Button({ icon_name: 'go-up-symbolic', tooltip_text: 'Nach oben', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  const runter = new Gtk.Button({ icon_name: 'go-down-symbolic', tooltip_text: 'Nach unten', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  const weg = new Gtk.Button({ label: 'Weglassen', valign: Gtk.Align.CENTER });
  leiste.pack_start(ab); leiste.pack_start(text);
  leiste.pack_end(weg); leiste.pack_end(runter); leiste.pack_end(hoch);

  const albumJetzt = (id = album) => session.peek().albums.find((a) => a.id === id);
  const zeigeAuswahl = () => {
    for (const [id, l] of listen) {
      const hier = id === album, an = hier && modus;
      for (const z of l.zeilen) {
        const allein = hier && !modus && gewaehlt.size === 1 && gewaehlt.has(z._quelle);
        if (allein) z.add_css_class('titel-gewaehlt'); else z.remove_css_class('titel-gewaehlt');
        if (an && !z._haken) { z._haken = new Gtk.CheckButton({ valign: Gtk.Align.CENTER, can_target: false, can_focus: false }); z.add_prefix(z._haken); }
        if (z._haken) { z._haken.visible = an; z._haken.active = hier && gewaehlt.has(z._quelle); }
        for (const k of z._knoepfe) k.visible = !an;
      }
      l.wahlKnopf.visible = l.zeile.expanded && l.zeilen.length > 1;
      if (l.wahlKnopf.active !== an) l.wahlKnopf.active = an;
      l.wahlKnopf.tooltip_text = an ? 'Auswahl beenden' : 'Titel auswählen';
      l.alle.visible = an && l.zeile.expanded;
      l.alle.label = hier && gewaehlt.size >= l.zeilen.length ? 'Keine' : 'Alle';
    }
    const n = gewaehlt.size, l = listen.get(album)?.zeilen.map((z) => z._quelle) ?? [];
    leiste.revealed = modus || n > 1;
    text.label = n ? `${plural(n, 'Titel', 'Titel')} gewählt` : 'Nichts gewählt';
    weg.sensitive = n > 0;
    hoch.sensitive = l.some((x, i) => i > 0 && gewaehlt.has(x) && !gewaehlt.has(l[i - 1]));
    runter.sensitive = l.some((x, i) => i < l.length - 1 && gewaehlt.has(x) && !gewaehlt.has(l[i + 1]));
  };
  const auswahlSetzen = (id: string, neu: Set<object>) => {
    baut = true;
    for (const [x, l] of listen) { l.lb?.unselect_all(); if (x === id) for (const z of l.zeilen) if (neu.has(z._quelle)) l.lb.select_row(z); }
    baut = false;
    album = id; gewaehlt = neu;
    zeigeAuswahl();
  };
  const setzeModus = (id: string, an: boolean) => { modus = an; auswahlSetzen(id, an && id === album ? gewaehlt : new Set()); };
  const zeileVon = (id: string, quelle) => listen.get(id)?.zeilen.find((z) => z._quelle === quelle);
  /** Album und Zeile, in der `w` steckt. */
  const zeileMit = (w) => { for (; w && w !== dlg; w = w.get_parent()) if (w._quelle) return w; return null; };

  // ---- Ändern: Strg+Z nimmt den letzten Schritt zurück ----
  /** `danach`: der Titel, an dem der Zeiger nach dem Neubau steht. */
  const setze = (id: string, tracks, danach, merken = true) => {
    const a = albumJetzt(id);
    if (!a) return;
    if (merken) schritte.push({ id, tracks: a.tracks, ...(tracks.length ? {} : { ganz: a, platz: session.peek().albums.indexOf(a) }) });
    if (danach) fokusAuf = { id, source: danach };
    updateTracks(id, () => tracks);
  };
  const verschiebe = (id: string, was: Set<object>, um: -1 | 1, danach?) => {
    const a = albumJetzt(id);
    if (!a) return;
    const l = [...a.tracks], n = l.length;
    let anders = false;
    for (let k = 0; k < n; k++) {
      const i = um < 0 ? k : n - 1 - k, j = i + um;
      if (!was.has(l[i].source) || j < 0 || j >= n || was.has(l[j].source)) continue;
      [l[i], l[j]] = [l[j], l[i]]; anders = true;
    }
    if (anders) setze(id, l, danach ?? [...was][0]);
  };
  const weglassen = (id: string, was: Set<object>) => {
    const a = albumJetzt(id);
    if (!a) return;
    const rest = a.tracks.filter((t) => !was.has(t.source));
    if (rest.length === a.tracks.length) return;
    // Gewählt ist danach der nächste Titel: so geht es mit Entf weiter.
    const letzter = a.tracks.findLastIndex((t) => was.has(t.source));
    const weiter = rest[Math.min(rest.length - 1, a.tracks.slice(0, letzter).filter((t) => !was.has(t.source)).length)]?.source;
    modus = false; album = id; gewaehlt = new Set(weiter ? [weiter] : []);
    setze(id, rest, weiter);
    // Ohne Titel ist das Album aus der Liste, manchmal bleibt nur die Startseite: dort steht sonst nichts mehr zum Zurücknehmen.
    const schritt = schritte.at(-1);
    if (!rest.length) f.meldung(a.title ? `„${a.title}“ weggelassen` : 'Alle Titel weggelassen', { fehler: false, aktion: { label: 'Rückgängig', run: () => { if (lebt && schritte.at(-1) === schritt && session.peek().phase !== 'reading') zurueck(); } } });
  };
  const zurueck = () => {
    const s = schritte.pop(), a = s && albumJetzt(s.id);
    if (s?.ganz && !a) {
      modus = false; album = s.id; gewaehlt = new Set(s.tracks.map((t) => t.source)); fokusAuf = { id: s.id, source: s.tracks[0].source };
      restoreAlbum(s.ganz, s.platz);
      return;
    }
    if (!a) return;
    // Neue Namen und seither Dazugekommenes bleiben.
    const vorher = new Map(a.tracks.map((t) => [t.source, t]));
    const damals = new Set(s.tracks.map((t) => t.source));
    const wieder = s.tracks.filter((t) => !vorher.has(t.source)).map((t) => t.source);
    if (wieder.length) { modus = false; album = s.id; gewaehlt = new Set(wieder); }
    setze(s.id, [...s.tracks.map((t) => vorher.get(t.source) ?? t), ...a.tracks.filter((t) => !damals.has(t.source))], wieder[0] ?? [...gewaehlt][0], false);
  };
  /** Gezogen: `quelle` (oder alle gewählten) an den Platz von `ziel`. */
  const ablegenAuf = (id: string, quelle, ziel) => {
    const a = albumJetzt(id);
    const was = id === album && gewaehlt.has(quelle) ? gewaehlt : new Set([quelle]);
    if (!a || was.has(ziel)) return;
    const l = a.tracks, runter = l.findIndex((t) => t.source === quelle) < l.findIndex((t) => t.source === ziel);
    const rest = l.filter((t) => !was.has(t.source));
    rest.splice(rest.findIndex((t) => t.source === ziel) + (runter ? 1 : 0), 0, ...l.filter((t) => was.has(t.source)));
    setze(id, rest, quelle);
  };
  const umbenennen = (id: string, quelle) => {
    const t = albumJetzt(id)?.tracks.find((x) => x.source === quelle);
    if (!t) return;
    void textDialog(f, { titel: 'Titel umbenennen', feld: 'Name des Titels', text: t.title, knopf: 'Übernehmen', ohneKarte: true }).then((neu) => {
      const n = nurText(neu ?? '');
      if (n && n !== t.title) { fokusAuf = { id, source: quelle }; updateTracks(id, (ts) => ts.map((x) => (x.source === quelle ? { ...x, title: n, titleAuto: undefined } : x))); }
      else zeileVon(id, quelle)?.grab_focus();
    });
  };
  const gemeint = (id: string, quelle) => (id === album && gewaehlt.size > 1 && gewaehlt.has(quelle) ? gewaehlt : new Set([quelle]));

  ab.connect('clicked', () => setzeModus(album, false));
  hoch.connect('clicked', () => verschiebe(album, gewaehlt, -1));
  runter.connect('clicked', () => verschiebe(album, gewaehlt, 1));
  weg.connect('clicked', () => weglassen(album, gewaehlt));

  // ---- Menüs: eins für einen Titel, eins für mehrere. Sie hängen fest am Anker und zeigen nur auf die Zeile (wie fach.ts: an
  // der Zeile hängend und mit ihr abgebaut stürzt GTK ab, solange der Mauszeiger noch auf dem Menü gilt).
  let fuer: { id: string; quelle: any } | null = null, von = null;
  const tg = new Gio.SimpleActionGroup();
  const ta = (name, tun) => { const a = new Gio.SimpleAction({ name }); a.connect('activate', () => { if (fuer) tun(fuer.id, fuer.quelle); }); tg.add_action(a); };
  ta('name', umbenennen);
  ta('schnitt', (id, q) => { const a = albumJetzt(id), t = a?.tracks.find((x) => x.source === q); if (t) void zuschneiden(f, a, t); });
  ta('ganz', (id, q) => untrimTrack(id, q));
  ta('hoch', (id, q) => verschiebe(id, gemeint(id, q), -1, q));
  ta('runter', (id, q) => verschiebe(id, gemeint(id, q), 1, q));
  ta('weg', (id, q) => weglassen(id, gemeint(id, q)));
  dlg.insert_action_group('ht', tg);
  const teil = (m, ...e) => { const s = new Gio.Menu(); for (const [l, x] of e) s.append(l, `ht.${x}`); m.append_section(null, s); return s; };
  const eins = new Gio.Menu();
  const sSchnitt = teil(eins, ['Umbenennen …', 'name'], ['Zuschneiden …', 'schnitt']);
  teil(eins, ['Weglassen', 'weg']);
  const viele = new Gio.Menu();
  teil(viele, ['Nach oben', 'hoch'], ['Nach unten', 'runter']);
  teil(viele, ['Gewählte weglassen', 'weg']);
  const pops = [eins, viele].map((m) => {
    const p = Gtk.PopoverMenu.new_from_model(m);
    p.set_parent(anker);
    p.connect('closed', () => { if (von?._tipp) von.tooltip_text = von._tipp; if (von?.get_mapped()) von.grab_focus(); von = null; });
    return p;
  });
  const menueZeigen = (id: string, t, an, x?: number, y?: number) => {
    fuer = { id, quelle: t.source }; von = an;
    if (sSchnitt.get_n_items() > 2) sSchnitt.remove(2);
    if (t.trimmed) sSchnitt.append('Schnitt zurücknehmen', 'ht.ganz');
    const p = pops[gemeint(id, t.source).size > 1 ? 1 : 0];
    const [ok, b] = an.compute_bounds(anker);
    if (!ok) return;
    const r = new Gdk.Rectangle();
    r.x = Math.round(b.get_x() + (x ?? 0)); r.y = Math.round(b.get_y() + (y ?? 0));
    r.width = x === undefined ? Math.round(b.get_width()) : 1; r.height = y === undefined ? Math.round(b.get_height()) : 1;
    if (an.tooltip_text) { an._tipp = an.tooltip_text; an.tooltip_text = null; }
    p.pointing_to = r;
    p.popup();
  };

  // ---- Tasten (nichts Neues mit Promises in der Tastenbehandlung, GJS 1.80: Dialoge erst im Leerlauf) ----
  let lebt = true;
  const danach = (fn: () => void) => { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (lebt) fn(); return GLib.SOURCE_REMOVE; }); return true; };
  const umschalten = (id: string, z) => { const neu = new Set(gewaehlt); if (!neu.delete(z._quelle)) neu.add(z._quelle); auswahlSetzen(id, neu); z.grab_focus(); };
  const tasten = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  tasten.connect('key-pressed', (_c, key, _code, mods) => {
    const fokus = dlg.get_root()?.get_focus();
    const phase = session.peek().phase, zurueckTaste = (key === Gdk.KEY_z || key === Gdk.KEY_Z) && (mods & Gtk.accelerator_get_default_mod_mask()) === Gdk.ModifierType.CONTROL_MASK;
    // Auf der Startseite (alles weggelassen) geht nur Strg+Z.
    if (phase === 'pick' && zurueckTaste && schritte.at(-1)?.ganz && !(fokus instanceof Gtk.Text)) { zurueck(); return true; }
    if (phase !== 'review' || !fokus || fokus instanceof Gtk.Text || fokus.get_ancestor(Gtk.Popover.$gtype)) return false;
    const m = mods & Gtk.accelerator_get_default_mod_mask(), STRG = Gdk.ModifierType.CONTROL_MASK, ALT = Gdk.ModifierType.ALT_MASK, UM = Gdk.ModifierType.SHIFT_MASK;
    const z = zeileMit(fokus), id = z?._album ?? album;
    const auf = key === Gdk.KEY_Up || key === Gdk.KEY_KP_Up, abw = key === Gdk.KEY_Down || key === Gdk.KEY_KP_Down;
    const was = id === album && gewaehlt.size ? gewaehlt : z ? new Set([z._quelle]) : null;
    if (!m) {
      if (key === Gdk.KEY_Escape) { if (!modus && !gewaehlt.size) return false; setzeModus(album, false); return true; }
      if (key === Gdk.KEY_Delete || key === Gdk.KEY_KP_Delete) { if (was) weglassen(id, was); return !!was; }
      if (key === Gdk.KEY_F2 && was?.size === 1) { const q = [...was][0]; return danach(() => umbenennen(id, q)); }
      if (modus && z && id === album) {
        const l = listen.get(id).zeilen;
        if (auf || abw) { l[l.indexOf(z) + (auf ? -1 : 1)]?.grab_focus(); return true; }
        if ([Gdk.KEY_space, Gdk.KEY_KP_Space, Gdk.KEY_Return, Gdk.KEY_KP_Enter].includes(key)) { umschalten(id, z); return true; }
      }
    }
    if (z && !modus && ((key === Gdk.KEY_Menu && !m) || (key === Gdk.KEY_F10 && m === UM))) return danach(() => { if (z.get_mapped()) menueZeigen(id, z._titel, z, 48, Math.round(z.get_height() / 2)); });
    if (m === STRG && (key === Gdk.KEY_a || key === Gdk.KEY_A)) {
      // Ohne Titel unter dem Zeiger: die eine aufgeklappte Liste.
      const offen = [...listen].filter(([, l]) => l.zeile.expanded);
      const hier = z ? id : listen.get(album)?.zeile.expanded ? album : offen.length === 1 ? offen[0][0] : '';
      const l = listen.get(hier);
      if (!l?.zeilen.length) return false;
      if (hier !== album) modus = false;
      auswahlSetzen(hier, new Set(l.zeilen.map((x) => x._quelle)));
      if (!z) l.zeilen[0].grab_focus();
      return true;
    }
    if (m === STRG && (key === Gdk.KEY_z || key === Gdk.KEY_Z) && schritte.length) { zurueck(); return true; }
    if (m === ALT && (auf || abw) && was) { verschiebe(id, was, auf ? -1 : 1, z?._quelle); return true; }
    return false;
  });
  dlg.add_controller(tasten);

  // Tooltips der Zeilenknöpfe erst im Leerlauf (wie fach.ts: bei 120 Titeln sonst eine spürbare Pause).
  let tipps = [], tippUhr = 0;
  const knopf = (icon: string, etikett: string, klassen: string[]) => {
    const b = Gtk.Button.new_from_icon_name(icon);
    for (const k of klassen) b.add_css_class(k);
    b.valign = Gtk.Align.CENTER;
    b.update_property([Gtk.AccessibleProperty.LABEL], [etikett]);
    tipps.push([b, etikett]);
    return b;
  };

  /** Die Zeile „Titel“ eines Albums mit seinen Titeln. `nummer`: Nummer des ersten Titels auf der SD-Karte, ohne Angabe keine Nummern. */
  const baue = (a: ImportAlbum, o: { offen: boolean; nummer?: number }) => {
    const id = a.id;
    // Zugeklappt sagen die ersten Titel, was darin ist; aufgeklappt stehen sie ja da.
    const erste = a.tracks.slice(0, 3).map((t) => t.title).join(', ') + (a.tracks.length > 3 ? ' …' : '');
    const zeile = new Adw.ExpanderRow({ title: 'Titel', use_markup: false, subtitle: o.offen ? '' : erste, subtitle_lines: 2, expanded: o.offen });
    zeile.add_css_class('titel-kopf');
    const wahlKnopf = new Gtk.ToggleButton({ icon_name: 'selection-mode-symbolic', tooltip_text: 'Titel auswählen', css_classes: ['flat'], valign: Gtk.Align.CENTER, visible: false });
    wahlKnopf.update_property([Gtk.AccessibleProperty.LABEL], ['Titel auswählen']);
    wahlKnopf.connect('toggled', () => { if (wahlKnopf.active !== (modus && album === id)) setzeModus(id, wahlKnopf.active); });
    const alle = new Gtk.Button({ label: 'Alle', css_classes: ['flat'], valign: Gtk.Align.CENTER, visible: false });
    alle.connect('clicked', () => auswahlSetzen(id, new Set(gewaehlt.size < l.zeilen.length ? l.zeilen.map((z) => z._quelle) : [])));
    // Der zuletzt angehängte steht links: „Alle“ kommt und geht, ohne den Knopf daneben zu verschieben.
    zeile.add_suffix(wahlKnopf); zeile.add_suffix(alle);
    const l = { zeile, zeilen: [], lb: null, wahlKnopf, alle };
    listen.set(id, l);
    zeile.connect('notify::expanded', () => { zeile.subtitle = zeile.expanded ? '' : erste; if (!zeile.expanded && album === id) setzeModus(id, false); else zeigeAuswahl(); });
    const n = Math.min(a.tracks.length, HOECHSTENS);
    a.tracks.slice(0, HOECHSTENS).forEach((t, i) => {
      const unter = [o.nummer === undefined ? '' : String(o.nummer + i).padStart(3, '0'), formatDuration(t.info?.durationSec) || '–', t.trimmed ? 'zugeschnitten' : '', isPlayableAsIs(t) ? '' : 'wird MP3', t.titleAuto ? 'automatisch erkannt' : ''];
      const z = new Adw.ActionRow({ title: t.title, subtitle: unter.filter(Boolean).join(' · '), title_lines: 2, use_markup: false, activatable: true });
      z._quelle = t.source; z._album = id; z._titel = t;
      z.add_css_class('titel-zeile');
      // Der Dateiname als Tipp, aber nicht beim Auswählen: da läge er über den Nachbarzeilen.
      z.has_tooltip = true;
      z.connect('query-tooltip', (_z, _x, _y, _t, tip) => { if (modus || gewaehlt.size || von) return false; tip.set_text(t.source.relativePath ?? t.source.name); return true; });
      const sp = hoerKnopf(f, t.source);
      z.add_prefix(sp);
      const doppel = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY });
      doppel.connect('pressed', (g, k) => { if (k === 2 && !modus && !(g.get_current_event_state() & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.SHIFT_MASK)) && !(f.spielerKnopf === sp && f.spieler?.playing)) sp.emit('clicked'); });
      z.add_controller(doppel);
      const zh = knopf('go-up-symbolic', 'Nach oben', ['flat', 'pfeil']);
      const zr = knopf('go-down-symbolic', 'Nach unten', ['flat', 'pfeil']);
      zh.sensitive = i > 0; zr.sensitive = i < n - 1;
      zh.connect('clicked', () => verschiebe(id, gemeint(id, t.source), -1, t.source));
      zr.connect('clicked', () => verschiebe(id, gemeint(id, t.source), 1, t.source));
      const mehr = knopf('view-more-symbolic', 'Mehr', ['flat']);
      mehr.connect('clicked', () => { if (id !== album || !gewaehlt.has(t.source)) auswahlSetzen(id, new Set()); menueZeigen(id, t, mehr); });
      const rechts = new Gtk.GestureClick({ button: Gdk.BUTTON_SECONDARY });
      rechts.connect('pressed', (_g, _n, x, y) => { if (modus) return; if (id !== album || !gewaehlt.has(t.source)) auswahlSetzen(id, new Set([t.source])); z.grab_focus(); menueZeigen(id, t, z, x, y); });
      z.add_controller(rechts);
      if (n > 1) { z.add_suffix(zh); z.add_suffix(zr); }
      z.add_suffix(mehr);
      const ziehen = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE });
      ziehen.connect('prepare', () => Gdk.ContentProvider.new_for_value(`hinzu:${id}:${i}`));
      ziehen.connect('drag-begin', (src) => src.set_icon(new Gtk.WidgetPaintable({ widget: z }), 20, 20));
      z.add_controller(ziehen);
      const ablegen = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
      ablegen.connect('drop', (_d, wert) => { const m = /^hinzu:(.+):(\d+)$/.exec(String(wert)); l.lb.drag_unhighlight_row(); if (!m || modus || m[1] !== id) return false; const q = a.tracks[Number(m[2])]?.source; if (q && q !== t.source) ablegenAuf(id, q, t.source); return true; });
      ablegen.connect('enter', () => { l.lb.drag_highlight_row(z); return Gdk.DragAction.MOVE; });
      ablegen.connect('leave', () => l.lb.drag_unhighlight_row());
      z.add_controller(ablegen);
      z._hoch = zh; z._runter = zr; z._knoepfe = [sp, zh, zr, mehr];
      zeile.add_row(z);
      l.zeilen.push(z);
    });
    if (a.tracks.length > HOECHSTENS) zeile.add_row(new Adw.ActionRow({ title: `… und ${a.tracks.length - HOECHSTENS} weitere`, selectable: false }));
    // Auswählen kann die Liste in der Ausklappzeile selbst: Klick, Strg, Umschalt und Pfeile (Gtk.ListBox, MULTIPLE).
    const lb = (l.lb = l.zeilen[0]?.get_parent());
    if (lb) {
      lb.selection_mode = Gtk.SelectionMode.MULTIPLE;
      lb.activate_on_single_click = false;
      lb.connect('selected-rows-changed', () => {
        if (baut) return;
        if (album !== id) { modus = false; baut = true; for (const [x, y] of listen) if (x !== id) y.lb?.unselect_all(); baut = false; }
        album = id; gewaehlt = new Set(lb.get_selected_rows().map((z) => z._quelle).filter(Boolean)); zeigeAuswahl();
      });
      // Mit Kästchen schaltet jeder Klick auf die Zeile um; mit Umschalt der Bereich wie sonst.
      const kreuz = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY, propagation_phase: Gtk.PropagationPhase.CAPTURE });
      let gedrueckt = null; // schon beim Drücken übernommen: sonst verschluckt die Liste den nächsten Klick
      kreuz.connect('pressed', (g, _n, _x, y) => {
        gedrueckt = modus && album === id && !(g.get_current_event_state() & Gdk.ModifierType.SHIFT_MASK) ? lb.get_row_at_y(Math.round(y)) : null;
        if (gedrueckt?._quelle) g.set_state(Gtk.EventSequenceState.CLAIMED); else gedrueckt = null;
      });
      kreuz.connect('released', () => { const z = gedrueckt; gedrueckt = null; if (z && modus && album === id) umschalten(id, z); });
      lb.add_controller(kreuz);
    }
    return zeile;
  };

  return {
    leiste, baue,
    /** Vor dem Neubau der Ansicht: merken, wo der Zeiger steht. */
    vorher() {
      for (const p of pops) p.popdown();
      const z = zeileMit(dlg.get_root()?.get_focus());
      if (z && !fokusAuf) fokusAuf = { id: z._album, source: z._quelle };
      listen.clear(); tipps = [];
    },
    nachher() {
      const l = listen.get(album);
      if (!l) { album = ''; modus = false; }
      auswahlSetzen(album, new Set((l?.zeilen ?? []).map((z) => z._quelle).filter((q) => gewaehlt.has(q))));
      const z = fokusAuf && zeileVon(fokusAuf.id, fokusAuf.source);
      fokusAuf = null;
      if (!tippUhr) tippUhr = GLib.idle_add(GLib.PRIORITY_LOW, () => {
        for (const [b, t] of tipps.splice(0, 60)) b.tooltip_text = t;
        if (lebt && tipps.length) return true;
        tippUhr = 0; return false;
      });
      return z;
    },
    ende() {
      lebt = false;
      if (tippUhr) GLib.source_remove(tippUhr);
      tippUhr = 0; tipps = []; listen.clear();
      // Erst abhängen, wenn der Dialog weg ist und GTK dem Mauszeiger ein neues Ziel gegeben hat.
      GLib.timeout_add(GLib.PRIORITY_LOW, 1500, () => { for (const p of pops) if (p.get_parent()) p.unparent(); return GLib.SOURCE_REMOVE; });
    },
  };
}
