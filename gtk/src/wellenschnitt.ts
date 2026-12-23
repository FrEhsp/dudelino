// Zuschneiden wie in GarageBand (Frank 14.11.2026, Entwurf A): Wellenbild des Titels, Anfang und Ende direkt an den
// Griffen ziehen, Abspielmarke setzen und dort schneiden, Vergrößern und Verkleinern, Rückgängig.
// Das Wellenbild ist das einzige selbst gezeichnete Teil; alles andere sind Adwaita-Bausteine.
// Regeln (Griffe, Stücke, Einrasten in Pausen, Ansicht) aus features/trim/model.ts wie in TrimEditor.tsx.
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import { addCut, clockTime, commit, gripTime, moveGrip, playableFrom, redo, removeCut, sameEdit, sameGrip, showTime, snapToPause, startHistory, undo, viewAround, wholeView, zoomView, panView, SNAP_PX } from '../../src/features/trim/model';
import { PeakPyramid } from '../../src/features/trim/peaks';
import { findPauses } from '../../src/core/audio/silence';
import { MIN_TRIMMED_SEC } from '../../src/core/audio/mp3trim';
import type { Grip } from '../../src/features/trim/model';

/** Ein Stück aus der Mitte: ein Achtel des Titels, höchstens 20 Sekunden (wie 0.7.4). */
const STUECK_MAX_SEK = 20;
/** „Ab hier abschneiden“: so viel zeigt die Ansicht um das neue Ende, und so weit davor steht die Marke. */
const AB_HIER_SPANNE = 40;
const ENDE_VORHER_SEK = 5;
const HOEHE = 170;
const LINEAL = 20;
const GRIFF_PX = 12;

const zeit = (s: number) => clockTime(s);

/** Die Pegel eines Titels, gesammelt beim Durchlesen (scanMp3 mit onFrame), als Wellenbild-Daten. */
export function wellenDaten(power: Float32Array, frameSec: number) {
  if (!frameSec || !power.length) return null;
  const pyramide = new PeakPyramid(power, frameSec);
  let pausen: number[] = [];
  try { pausen = findPauses(power, frameSec, { minPauseSec: 0.3 }).map((p) => p.cutSec); } catch { /* ohne Einrasten */ }
  return { pyramide, pausen };
}

function farbe(w, name: string, ersatz: string) {
  try { const [ok, c] = w.get_style_context().lookup_color(name); if (ok) return c; } catch { /* älteres GTK */ }
  const c = new Gdk.RGBA(); c.parse(ersatz); return c;
}

/**
 * Die Schnittfläche im Dialog: `g` bekommt Wellenbild, Leiste und die herausgeschnittenen Stücke; `neu` hört jede Änderung.
 * `abHier`: „Ab hier abschneiden“, das Ende steht dort; ein Rückgängig bringt den ganzen Titel zurück.
 * Nichts davon schreibt: erst der Knopf des Dialogs schneidet.
 */
export function schnittFlaeche(fe, o: { seite: any; g: any; d: any; lang: number; start?: any; abHier?: number; welle?: any; pfad: () => string | Promise<string>; neu: (e: any) => void }) {
  const { g, lang } = o;
  const ganz = { startSec: 0, endSec: lang, cuts: [] };
  let hist = startHistory(o.start ?? ganz);
  const abHier = !o.start && o.abHier !== undefined && o.abHier > MIN_TRIMMED_SEC && o.abHier < lang - 0.1;
  if (abHier) hist = commit(hist, { startSec: 0, endSec: o.abHier, cuts: [] });
  let jetzt = hist.edit;
  let ansicht = abHier ? viewAround(o.abHier, Math.min(lang, AB_HIER_SPANNE), lang) : wholeView(lang);
  let kopf = abHier ? Math.max(0, o.abHier - ENDE_VORHER_SEK) : jetzt.startSec;
  let merkUhr = 0;
  const welle = o.welle;

  // ---------- Wellenbild ----------
  const flaeche = new Gtk.DrawingArea({ content_height: HOEHE + LINEAL, hexpand: true, focusable: true, can_focus: true });
  flaeche.update_property([Gtk.AccessibleProperty.LABEL], ['Wellenbild des Titels']);
  const rollen = new Gtk.Scrollbar({ adjustment: new Gtk.Adjustment({ lower: 0, upper: lang, page_size: lang, step_increment: 1, page_increment: 10 }) });
  const karte = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, css_classes: ['card'] });
  const innen = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, margin_top: 8, margin_bottom: 6, margin_start: 10, margin_end: 10 });
  innen.append(flaeche); innen.append(rollen); karte.append(innen);

  const x = (t: number, W: number) => ((t - ansicht.fromSec) / (ansicht.toSec - ansicht.fromSec)) * W;
  const t = (px: number, W: number) => ansicht.fromSec + (px / Math.max(1, W)) * (ansicht.toSec - ansicht.fromSec);
  const drin = (s: number) => s >= jetzt.startSec && s <= jetzt.endSec && !jetzt.cuts.some((c) => s >= c.fromSec && s <= c.toSec);
  let gezogen = null; // { griff, eingerastet }
  const spalten = { hoch: new Float32Array(0), mitte: new Float32Array(0) };

  flaeche.set_draw_func((w, cr, W, H) => {
    const ak = farbe(w, 'accent_bg_color', '#3584e4');
    const fg = w.get_color();
    const oben = LINEAL, h = H - LINEAL, mitte = oben + h / 2;
    // Lineal: Zeiten in runden Abständen, etwa alle 90 Pixel.
    const spanne = ansicht.toSec - ansicht.fromSec;
    const schritte = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
    const schritt = schritte.find((s) => (s / spanne) * W >= 80) ?? 3600;
    const lay = PangoCairo.create_layout(cr);
    const fd = Pango.FontDescription.from_string('Sans 8'); lay.set_font_description(fd);
    cr.setSourceRGBA(fg.red, fg.green, fg.blue, 0.55);
    for (let s = Math.ceil(ansicht.fromSec / schritt) * schritt; s <= ansicht.toSec; s += schritt) {
      const px = x(s, W);
      cr.rectangle(Math.round(px), LINEAL - 5, 1, 4); cr.fill();
      lay.set_text(schritt < 1 ? zeit(s) : clockTime(s, false), -1);
      cr.moveTo(px + 3, 1); PangoCairo.show_layout(cr, lay);
    }
    // Welle als Balken je 3 Pixel; behaltene Teile in der Akzentfarbe, weggeschnittene blass.
    const balken = 3, luecke = 1, n = Math.max(1, Math.floor(W / (balken + luecke)));
    if (welle) {
      if (spalten.hoch.length !== n) { spalten.hoch = new Float32Array(n); spalten.mitte = new Float32Array(n); }
      welle.pyramide.columns(ansicht.fromSec, ansicht.toSec, n, spalten.hoch, spalten.mitte);
    }
    for (let i = 0; i < n; i++) {
      const px = i * (balken + luecke);
      const s = t(px + balken / 2, W);
      const a = welle ? spalten.hoch[i] : 0.04;
      const hb = Math.max(1, a * (h / 2 - 4));
      if (drin(s)) cr.setSourceRGBA(ak.red, ak.green, ak.blue, 1); else cr.setSourceRGBA(fg.red, fg.green, fg.blue, 0.22);
      cr.rectangle(px, mitte - hb, balken, hb * 2); cr.fill();
    }
    // Weggeschnittenes leicht abdunkeln.
    cr.setSourceRGBA(fg.red, fg.green, fg.blue, 0.06);
    const flaecheVon = (a: number, b: number) => { const xa = Math.max(0, x(a, W)), xb = Math.min(W, x(b, W)); if (xb > xa) { cr.rectangle(xa, oben, xb - xa, h); cr.fill(); } };
    flaecheVon(ansicht.fromSec, jetzt.startSec); flaecheVon(jetzt.endSec, ansicht.toSec);
    for (const c of jetzt.cuts) flaecheVon(c.fromSec, c.toSec);
    // Griffe: Strich über die ganze Höhe und ein Griffstück zur behaltenen Seite hin.
    const griff = (s: number, nachRechts: boolean, aktiv: boolean) => {
      const gx = x(s, W); if (gx < -GRIFF_PX || gx > W + GRIFF_PX) return;
      cr.setSourceRGBA(ak.red, ak.green, ak.blue, 1);
      cr.rectangle(gx - (aktiv ? 2.5 : 1.5), oben, aktiv ? 5 : 3, h); cr.fill();
      const bw = 12, bh = 34, r = 4, bx = nachRechts ? gx - 1.5 : gx - bw + 1.5, y0 = mitte - bh / 2;
      cr.newPath();
      cr.arc(bx + r, y0 + r, r, Math.PI, 1.5 * Math.PI); cr.arc(bx + bw - r, y0 + r, r, 1.5 * Math.PI, 0);
      cr.arc(bx + bw - r, y0 + bh - r, r, 0, 0.5 * Math.PI); cr.arc(bx + r, y0 + bh - r, r, 0.5 * Math.PI, Math.PI); cr.closePath(); cr.fill();
      const wf = farbe(w, 'accent_fg_color', '#ffffff');
      cr.setSourceRGBA(wf.red, wf.green, wf.blue, 0.9);
      for (const d of [-5, 0, 5]) { cr.rectangle(bx + bw / 2 - 3, mitte + d - 0.75, 6, 1.5); cr.fill(); }
    };
    const ist = (gr) => !!gezogen && sameGrip(gezogen.griff, gr);
    griff(jetzt.startSec, true, ist({ kind: 'start' })); griff(jetzt.endSec, false, ist({ kind: 'end' }));
    jetzt.cuts.forEach((c, i) => { griff(c.fromSec, false, ist({ kind: 'from', cut: i })); griff(c.toSec, true, ist({ kind: 'to', cut: i })); });
    // Abspielmarke mit Dreieck oben.
    if (kopf >= ansicht.fromSec && kopf <= ansicht.toSec) {
      const kx = x(kopf, W);
      cr.setSourceRGBA(fg.red, fg.green, fg.blue, 0.95);
      cr.rectangle(kx - 1, oben, 2, h); cr.fill();
      cr.moveTo(kx - 6, oben); cr.lineTo(kx + 6, oben); cr.lineTo(kx, oben + 8); cr.closePath(); cr.fill();
    }
    if (flaeche.has_focus && (flaeche.get_root() as Gtk.Window)?.focus_visible) { cr.setSourceRGBA(ak.red, ak.green, ak.blue, 0.5); cr.setLineWidth(2); cr.rectangle(1, oben + 1, W - 2, h - 2); cr.stroke(); }
  });

  // ---------- Leiste ----------
  const leiste = new Gtk.Box({ spacing: 6, margin_top: 10 });
  const spiel = new Gtk.Button({ icon_name: 'media-playback-start-symbolic', css_classes: ['circular', 'suggested-action'], valign: Gtk.Align.CENTER, tooltip_text: 'Abspielen (Leertaste)', width_request: 42, height_request: 42 });
  spiel.update_property([Gtk.AccessibleProperty.LABEL], ['Abspielen']);
  const uhr = new Gtk.Label({ css_classes: ['numeric', 'title-4'], margin_start: 4, margin_end: 4, width_chars: 7, xalign: 0 });
  const anfangHier = new Gtk.Button({ label: 'Anfang hier', tooltip_text: 'Neuer Anfang an der Abspielmarke' });
  const endeHier = new Gtk.Button({ label: 'Ende hier', tooltip_text: 'Neues Ende an der Abspielmarke' });
  const hier = new Gtk.Box({ css_classes: ['linked'], valign: Gtk.Align.CENTER });
  hier.append(anfangHier); hier.append(endeHier);
  const stueckKnopf = new Gtk.Button({ child: new Adw.ButtonContent({ icon_name: 'edit-cut-symbolic', label: 'Stück herausschneiden' }), valign: Gtk.Align.CENTER, tooltip_text: 'Ein Stück an der Abspielmarke herausschneiden' });
  const zurueck = new Gtk.Button({ icon_name: 'edit-undo-symbolic', tooltip_text: 'Rückgängig (Strg+Z)' });
  const vor = new Gtk.Button({ icon_name: 'edit-redo-symbolic', tooltip_text: 'Wiederherstellen (Strg+Umschalt+Z)' });
  zurueck.update_property([Gtk.AccessibleProperty.LABEL], ['Rückgängig']); vor.update_property([Gtk.AccessibleProperty.LABEL], ['Wiederherstellen']);
  const ur = new Gtk.Box({ css_classes: ['linked'], valign: Gtk.Align.CENTER });
  ur.append(zurueck); ur.append(vor);
  const klein = new Gtk.Button({ icon_name: 'zoom-out-symbolic', tooltip_text: 'Verkleinern (Strg+Mausrad)' });
  const gross = new Gtk.Button({ icon_name: 'zoom-in-symbolic', tooltip_text: 'Vergrößern (Strg+Mausrad)' });
  klein.update_property([Gtk.AccessibleProperty.LABEL], ['Verkleinern']); gross.update_property([Gtk.AccessibleProperty.LABEL], ['Vergrößern']);
  const zoom = new Gtk.Box({ css_classes: ['linked'], valign: Gtk.Align.CENTER });
  zoom.append(klein); zoom.append(gross);
  // Schmale Fenster: die Leiste bricht um statt abzuschneiden.
  const links = new Gtk.Box({ spacing: 6 }); links.append(spiel); links.append(uhr);
  const fluss = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, column_spacing: 6, row_spacing: 6, hexpand: true, max_children_per_line: 5, homogeneous: false });
  for (const w of [hier, stueckKnopf]) fluss.append(w);
  const rechts = new Gtk.Box({ spacing: 6, halign: Gtk.Align.END, valign: Gtk.Align.CENTER }); rechts.append(ur); rechts.append(zoom);
  leiste.append(links); leiste.append(fluss); leiste.append(rechts);
  for (let i = 0; i < 2; i++) { const c = fluss.get_child_at_index(i); if (c) c.focusable = false; }
  // Kein Rahmen um Wellenbild und Leiste: beides liegt direkt in der Gruppe.
  const block = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
  block.append(karte); block.append(leiste);
  g.add(block);
  // Die Seite des Dialogs ist sonst auf gut 570 Pixel begrenzt; das Wellenbild darf so breit wie der Dialog werden.
  block.connect('realize', () => { for (let w = block.get_parent(); w; w = w.get_parent()) if (w instanceof Adw.Clamp) { w.maximum_size = 980; w.tightening_threshold = 700; break; } });

  const stueckGruppe = new Adw.PreferencesGroup({ title: 'Herausgeschnitten', visible: false });
  o.seite.add(stueckGruppe);
  let stueckZeilen: any[] = [];

  // ---------- Verlauf ----------
  const knoepfe = () => {
    zurueck.sensitive = hist.past.length > 0 || !sameEdit(hist.edit, jetzt);
    vor.sensitive = hist.future.length > 0 && sameEdit(hist.edit, jetzt);
    const ganzZu = ansicht.toSec - ansicht.fromSec >= lang - 0.01;
    klein.sensitive = !ganzZu; gross.sensitive = ansicht.toSec - ansicht.fromSec > 2.01;
  };
  const merken = () => { if (merkUhr) { GLib.source_remove(merkUhr); merkUhr = 0; } hist = commit(hist, jetzt); knoepfe(); };

  let still = false;
  const ansichtZeigen = () => {
    still = true;
    const a = rollen.adjustment; a.upper = lang; a.page_size = ansicht.toSec - ansicht.fromSec; a.page_increment = a.page_size * 0.9; a.step_increment = a.page_size / 20; a.value = ansicht.fromSec;
    rollen.visible = a.page_size < lang - 0.01;
    still = false;
  };
  rollen.adjustment.connect('value-changed', () => { if (still) return; ansicht = panView(ansicht, rollen.adjustment.value - ansicht.fromSec, lang); flaeche.queue_draw(); });

  function stueckeBauen() {
    for (const z of stueckZeilen) stueckGruppe.remove(z.zeile);
    stueckZeilen = jetzt.cuts.map((_, i) => {
      const zeile = new Adw.ActionRow({ title: `Stück ${i + 1}`, activatable: true });
      const behalten = new Gtk.Button({ label: 'Doch behalten', css_classes: ['flat'], valign: Gtk.Align.CENTER });
      behalten.connect('clicked', () => { merken(); jetzt = removeCut(jetzt, i); merken(); zeige(true); });
      zeile.add_suffix(behalten);
      // Antippen zeigt das Stück im Wellenbild.
      zeile.connect('activated', () => { const c = jetzt.cuts[i]; if (!c) return; kopf = Math.max(jetzt.startSec, c.fromSec - 3); ansicht = showTime(showTime(ansicht, c.toSec, lang), c.fromSec, lang); zeige(false); });
      stueckGruppe.add(zeile);
      return { zeile };
    });
    stueckGruppe.visible = stueckZeilen.length > 0;
  }
  function zeige(neuBauen: boolean) {
    if (neuBauen || stueckZeilen.length !== jetzt.cuts.length) stueckeBauen();
    jetzt.cuts.forEach((c, i) => { const z = stueckZeilen[i]; if (z) z.zeile.subtitle = `${zeit(c.fromSec)} bis ${zeit(c.toSec)}`; });
    uhr.label = zeit(gezogen ? gripTime(jetzt, gezogen.griff) : kopf);
    ansichtZeigen();
    knoepfe();
    flaeche.queue_draw();
    o.neu(jetzt);
  }
  const aendern = (neu, sofortMerken = true) => { if (!neu) return false; if (sofortMerken) merken(); jetzt = neu; if (sofortMerken) merken(); zeige(true); return true; };

  // ---------- Abspielen ----------
  let wache = 0, wacheSpieler = null;
  const wacheWeg = () => { if (wache && wacheSpieler) { try { wacheSpieler.disconnect(wache); } catch { /* schon weg */ } } wache = 0; wacheSpieler = null; };
  const spielt = () => !!fe.spieler && wacheSpieler === fe.spieler && fe.spielerKnopf === spiel;
  const halt = () => { if (spielt()) fe.stoppe?.(); wacheWeg(); spiel.icon_name = 'media-playback-start-symbolic'; };
  const abspielen = async () => {
    if (spielt()) { halt(); return; }
    wacheWeg();
    let pfad;
    try { pfad = await o.pfad(); } catch (e) { fe.meldung(`Anhören geht nicht: ${e?.message ?? e}`, { fehler: true }); return; }
    // Wie danach: am Anfang los, Stücke überspringen, am Ende halten. Ab dem Ende geht es von vorn los.
    let ab = playableFrom(jetzt, kopf);
    if (ab === null) ab = jetzt.startSec;
    kopf = ab;
    if (fe.spielerPfad === pfad) fe.stoppe?.();
    fe.spiele(pfad, spiel, ab);
    const m = fe.spieler;
    if (!m || fe.spielerKnopf !== spiel) return;
    wacheSpieler = m;
    wache = m.connect('notify::timestamp', () => {
      if (fe.spieler !== m) { wacheWeg(); return; }
      const s = m.timestamp / 1e6;
      if (!m.prepared || s < 0.01 && ab > 0.5) return; // vor dem Springen meldet er noch 0
      const weiter = playableFrom(jetzt, s);
      if (weiter === null) { kopf = jetzt.endSec; halt(); zeige(false); return; }
      if (weiter > s + 0.05) { m.seek(Math.round(weiter * 1e6)); kopf = weiter; } else kopf = s;
      ansicht = showTime(ansicht, kopf, lang);
      uhr.label = zeit(kopf); ansichtZeigen(); knoepfe(); flaeche.queue_draw();
    });
  };
  spiel.connect('clicked', () => void abspielen());
  const markeAuf = (s: number) => {
    kopf = Math.max(0, Math.min(lang, s));
    const lief = spielt();
    if (lief) { halt(); void abspielen(); }
    zeige(false);
  };

  // ---------- Ziehen, Klicken, Rollen ----------
  const griffBei = (px: number, W: number) => {
    const alle: Grip[] = [{ kind: 'start' }, { kind: 'end' }, ...jetzt.cuts.flatMap((_, i) => [{ kind: 'from' as const, cut: i }, { kind: 'to' as const, cut: i }])];
    let best = null, d = GRIFF_PX;
    for (const gr of alle) { const e = Math.abs(x(gripTime(jetzt, gr), W) - px); if (e <= d) { d = e; best = gr; } }
    return best;
  };
  const ziehen = new Gtk.GestureDrag();
  let ab = null;
  ziehen.connect('drag-begin', (_g, px, py) => {
    flaeche.grab_focus();
    const W = flaeche.get_width();
    const gr = py >= LINEAL - 4 ? griffBei(px, W) : null;
    ab = { px, von: ansicht.fromSec, griff: gr, bewegt: false };
    if (gr) { merken(); gezogen = { griff: gr }; flaeche.queue_draw(); }
  });
  ziehen.connect('drag-update', (_g, dx) => {
    if (!ab) return;
    const W = flaeche.get_width();
    if (Math.abs(dx) > 3) ab.bewegt = true;
    if (ab.griff) {
      const will = t(ab.px + dx, W);
      const toleranz = (SNAP_PX / Math.max(1, W)) * (ansicht.toSec - ansicht.fromSec);
      const sn = welle ? snapToPause(will, welle.pausen, toleranz) : { sec: will };
      jetzt = moveGrip(jetzt, ab.griff, sn.sec, lang);
      zeige(false);
    } else if (ab.bewegt) {
      // Leere Fläche ziehen: die Ansicht verschieben (nur, wenn vergrößert).
      ansicht = panView({ fromSec: ab.von, toSec: ab.von + (ansicht.toSec - ansicht.fromSec) }, -(dx / Math.max(1, W)) * (ansicht.toSec - ansicht.fromSec), lang);
      ansichtZeigen(); flaeche.queue_draw();
    }
  });
  ziehen.connect('drag-end', () => {
    if (!ab) return;
    const W = flaeche.get_width();
    if (ab.griff) { gezogen = null; merken(); zeige(false); }
    else if (!ab.bewegt) markeAuf(t(ab.px, W));
    ab = null;
  });
  flaeche.add_controller(ziehen);
  const zeiger = new Gtk.EventControllerMotion();
  let mausX = -1;
  zeiger.connect('motion', (_c, px, py) => { mausX = px; flaeche.set_cursor_from_name(py >= LINEAL - 4 && griffBei(px, flaeche.get_width()) ? 'col-resize' : 'default'); });
  zeiger.connect('leave', () => { mausX = -1; });
  flaeche.add_controller(zeiger);
  const zoomUm = (faktor: number, um?: number) => {
    const mitte = um ?? (kopf >= ansicht.fromSec && kopf <= ansicht.toSec ? kopf : (ansicht.fromSec + ansicht.toSec) / 2);
    ansicht = zoomView(ansicht, faktor, mitte, lang); zeige(false);
  };
  const rad = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.BOTH_AXES });
  rad.connect('scroll', (c, dx, dy) => {
    const strg = (c.get_current_event_state() & Gdk.ModifierType.CONTROL_MASK) !== 0;
    const W = flaeche.get_width();
    if (strg) { zoomUm(dy > 0 ? 1.25 : 0.8, mausX >= 0 ? t(mausX, W) : undefined); return true; }
    const d = (dx || dy) * 0.08 * (ansicht.toSec - ansicht.fromSec);
    if (ansicht.toSec - ansicht.fromSec >= lang - 0.01) return false; // ganz zu sehen: die Seite rollt weiter
    ansicht = panView(ansicht, d, lang); ansichtZeigen(); flaeche.queue_draw();
    return true;
  });
  flaeche.add_controller(rad);
  // Zwei Finger auf dem Touchpad oder Bildschirm: vergrößern.
  const kneifen = new Gtk.GestureZoom();
  let kneifAnsicht = null;
  kneifen.connect('begin', () => { kneifAnsicht = ansicht; });
  kneifen.connect('scale-changed', (_g, s) => { if (!kneifAnsicht || !(s > 0)) return; const m = (kneifAnsicht.fromSec + kneifAnsicht.toSec) / 2; ansicht = zoomView(kneifAnsicht, 1 / s, m, lang); zeige(false); });
  flaeche.add_controller(kneifen);
  const fokus = new Gtk.EventControllerFocus();
  fokus.connect('enter', () => flaeche.queue_draw()); fokus.connect('leave', () => flaeche.queue_draw());
  flaeche.add_controller(fokus);

  // ---------- Knöpfe ----------
  anfangHier.connect('clicked', () => aendern(moveGrip(jetzt, { kind: 'start' }, kopf, lang)));
  endeHier.connect('clicked', () => aendern(moveGrip(jetzt, { kind: 'end' }, kopf, lang)));
  stueckKnopf.connect('clicked', () => {
    // An der Abspielmarke; steht sie nicht im Behaltenen, mitten in die größte freie Lücke (Audit 0.4.9, N5).
    let mitte = kopf;
    if (!(kopf > jetzt.startSec && kopf < jetzt.endSec)) {
      let breit = -1, links = jetzt.startSec;
      for (const c of [...jetzt.cuts, { fromSec: jetzt.endSec, toSec: jetzt.endSec }]) { if (c.fromSec - links > breit) { breit = c.fromSec - links; mitte = (links + c.fromSec) / 2; } links = Math.max(links, c.toSec); }
    }
    const n = addCut(jetzt, mitte, Math.min(STUECK_MAX_SEK, Math.max(1, lang * 0.12)));
    if (n) { const c = n.cuts.find((x) => mitte >= x.fromSec && mitte <= x.toSec); if (c) { ansicht = showTime(showTime(ansicht, c.toSec, lang), c.fromSec, lang); kopf = Math.max(jetzt.startSec, c.fromSec - 3); } }
    if (!aendern(n)) fe.meldung('Hier geht kein Stück mehr heraus.');
  });
  klein.connect('clicked', () => zoomUm(2));
  gross.connect('clicked', () => zoomUm(0.5));
  const rueck = () => { if (merkUhr || !sameEdit(hist.edit, jetzt)) merken(); hist = undo(hist); jetzt = hist.edit; zeige(true); };
  const wieder = () => { if (merkUhr) merken(); hist = redo(hist); jetzt = hist.edit; zeige(true); };
  zurueck.connect('clicked', rueck);
  vor.connect('clicked', wieder);

  // Tasten am Fenster: Strg+Z, Strg+Umschalt+Z, Strg+Y; Leertaste spielt; im Wellenbild Pfeile bewegen die Marke.
  const tasten = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  tasten.connect('key-pressed', (_c, taste, _code, mod) => {
    const k = Gdk.keyval_to_lower(taste);
    if (mod & Gdk.ModifierType.CONTROL_MASK) {
      if (k === Gdk.KEY_z) { if (mod & Gdk.ModifierType.SHIFT_MASK) wieder(); else rueck(); return true; }
      if (k === Gdk.KEY_y) { wieder(); return true; }
      if (k === Gdk.KEY_plus || k === Gdk.KEY_KP_Add) { zoomUm(0.5); return true; }
      if (k === Gdk.KEY_minus || k === Gdk.KEY_KP_Subtract) { zoomUm(2); return true; }
      return false;
    }
    const f = fe.win.get_focus?.();
    const tippt = f && (f instanceof Gtk.Text || f instanceof (Gtk.Editable as any));
    if (k === Gdk.KEY_space && !tippt && (f === flaeche || !(f instanceof Gtk.Button || f instanceof Gtk.Switch || f instanceof Gtk.ListBoxRow))) { void abspielen(); return true; }
    if (f === flaeche && (k === Gdk.KEY_Left || k === Gdk.KEY_Right)) { const sch = (mod & Gdk.ModifierType.SHIFT_MASK) ? 0.1 : 1; markeAuf(kopf + (k === Gdk.KEY_Left ? -sch : sch)); ansicht = showTime(ansicht, kopf, lang); zeige(false); return true; }
    return false;
  });
  fe.win.add_controller(tasten);
  o.d.connect('closed', () => { fe.win.remove_controller(tasten); halt(); if (merkUhr) GLib.source_remove(merkUhr); merkUhr = 0; });
  zeige(true);
  if (GLib.getenv('TONUINO_SCHNITT_TEST')) {
    // Für Bildschirmfotos und Klicktests: ein Beispiel-Schnitt wie im Entwurf.
    fe._schnittTest = { flaeche, spiel, anfangHier, endeHier, stueckKnopf, zurueck, vor, klein, gross, setze(k: number) { kopf = k; zeige(false); }, ansicht(a, b) { ansicht = { fromSec: a, toSec: b }; zeige(false); }, jetzt: () => jetzt };
  }
  return {
    edit: () => { if (merkUhr) merken(); return jetzt; },
    sensitiv(an: boolean) { g.sensitive = an; stueckGruppe.sensitive = an; if (!an) halt(); },
  };
}
