// „Sticker anpassen“ (wie StickerEditDialog.tsx in 0.7.4): große Vorschau, in der man das Bild zieht und
// vergrößert, darunter die Regler für den Bildausschnitt; Text, Farbe, anderes Bild; jede Option der Sticker-Seite auch nur für diesen Sticker; vom Blatt nehmen.
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';
import Gsk from 'gi://Gsk';
import { effect } from '@preact/signals';
import { fromHex, panelColor, rgbToOklab, toHex } from '../../src/core/stickers/color';
import { DEFAULT_FOCUS_Y, LOW_PRINT_DPI, MAX_PICTURE_EDGE, placePicture } from '../../src/core/stickers/image';
import { compactLogoFits, isCompact, orientGeometry, pictureFrame, placementBox, stickerOrientation } from '../../src/core/stickers/layout';
import { motifFrame } from '../../src/core/stickers/margin';
import { cardCatalog, catalog, shownMemory, updateCatalog } from '../../src/app/state';
import { emptyEntry } from '../../src/core/tonuino/catalog';
import { zurKarte } from './kartenwechsel';
import { changeLookWithoutCard } from '../../src/app/waiting';
import { extras, updateExtraSticker } from '../../src/features/cards/items';
import { copiesOf, MAX_COPIES, setCopies } from '../../src/features/stickers/placement';
import { looseIdOf, measurePictures, pictureSizeOf, picturePalette, replaceLoosePicture, stickerItems, updateLooseSticker } from '../../src/features/stickers/content';
import { FONT_CHOICES, STICKER_FONTS } from '../../src/features/stickers/fonts';
import { labelGeometry, logoTakesColour, pictogramInstead, renderPreview, setupFor, stickerDpi, stickerPlacement } from '../../src/features/stickers/pipeline';
import { designZoom, layoutFor, stickerZoom, tapeText } from '../../src/features/stickers/render';
import { Leinwand, alsVorschau, textur, texturAusQuelle } from './leinwand';
import { beimWeg, enterDrueckt } from './weg';
import { coverDialog } from './fachdialoge';

const pad2 = (n: number) => String(n).padStart(2, '0');
const klemmen = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Größe des Bildausschnitts: 0 ganzes Bild … 3 stark vergrößert (wie früher der Regler). */
const ZOOM_MAX = 3;
/** Vorschau in Pixeln je mm: scharf genug für die große Vorschau. */
const VORSCHAU_K = 10;

function einmal(list: string[]): string[] {
  const out: string[] = [];
  for (const hex of list.map((s) => s.toLowerCase())) {
    const a = rgbToOklab(fromHex(hex));
    if (!out.some((o) => { const b = rgbToOklab(fromHex(o)); return Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b) < 0.06; })) out.push(hex);
  }
  return out;
}

let farbNr = 0;

/** Hinweis für ein Bild, das zu klein für den Sticker ist (Werte wie blurry.ts in 0.7.4, ohne Anrede). */
function unscharfHinweis(size: { width: number; height: number }, dpi: number, wechseln: boolean, vergroessert: boolean): string {
  const lang = Math.max(size.width, size.height);
  const groesser = lang < MAX_PICTURE_EDGE;
  const ab = Math.min(Math.ceil((size.width * 300) / dpi / 50) * 50, Math.floor((size.width * MAX_PICTURE_EDGE) / lang));
  const anders = !groesser ? '' : wechseln ? ' oder „Anderes Bild …“' : '';
  if (vergroessert) return `Für diesen Ausschnitt ist das Bild zu klein, der Druck wird unscharf. Abhilfe: kleiner machen${anders}.`;
  if (!groesser) return 'Das Bild ist zu klein für diesen Sticker, der Druck wird unscharf. Abhilfe: kleiner machen.';
  if (ab <= size.width) return `Das Bild ist zu klein für diesen Sticker, der Druck wird unscharf. Besser: ein größeres Bild.`;
  return `Das Bild ist zu klein für diesen Sticker, der Druck wird unscharf. Besser: ein Bild ab ${ab} Pixel Breite.`;
}

/**
 * Die Vorschau: der zuletzt gezeichnete Sticker, beim Ziehen darüber das Bild als Ebene an seinem neuen Platz
 * (Gtk.Snapshot, ohne den Sticker neu zu zeichnen). Feste natürliche Breite (width_request), damit die
 * Spalte nicht mit der Pixelgröße der Vorschau springt.
 */
const Vorschau = GObject.registerClass(class TsStickerVorschau extends Gtk.Widget {
  declare basis: Gdk.Texture; declare mm: { w: number; h: number }; declare formMm: number; declare ebene: any; declare gemalt: () => void;
  _init(params) {
    super._init(params);
    this.basis = null; this.mm = null; this.formMm = 0; this.ebene = null; this.gemalt = null;
  }
  /** Neuer Sticker: Textur und seine Größe in mm (mit Beschnitt). */
  zeige(tex, mm, formMm) {
    const anders = !this.mm || Math.abs(this.mm.w / this.mm.h - mm.w / mm.h) > 1e-3;
    this.basis = tex; this.mm = mm; this.formMm = formMm;
    if (anders) this.queue_resize(); else this.queue_draw();
  }
  setzeEbene(e) { this.ebene = e; this.queue_draw(); }
  /** Pixel der Vorschau je mm des Stickers. */
  pxJeMm() { return this.mm ? Math.min(this.get_width() / this.mm.w, this.get_height() / this.mm.h) : 0; }
  vfunc_get_request_mode() { return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH; }
  vfunc_measure(o, fuer): [number, number, number, number] {
    const breite = Math.max(1, this.width_request);
    if (o === Gtk.Orientation.HORIZONTAL) return [0, breite, -1, -1];
    const a = this.mm ? this.mm.h / this.mm.w : 0.62;
    // Mittig (schmal) ist sie nur so breit wie verlangt, also auch nur so hoch.
    const w = fuer > 0 ? (this.halign === Gtk.Align.CENTER ? Math.min(fuer, breite) : fuer) : breite;
    return [0, Math.round(w * a), -1, -1];
  }
  vfunc_snapshot(s) {
    if (!this.basis || !this.mm) return;
    const { w, h } = this.mm;
    const k = this.pxJeMm();
    const ox = (this.get_width() - w * k) / 2, oy = (this.get_height() - h * k) / 2;
    const R = (x, y, bw, bh) => new Graphene.Rect().init(x, y, bw, bh);
    const rund = (r, radius) => new Gsk.RoundedRect().init_from_rect(r, Math.max(0, radius));
    s.append_texture(this.basis, R(ox, oy, w * k, h * k));
    const e = this.ebene;
    if (!e) return;
    // In der Form des Stickers und im Feld des Bildes; das Bild so groß, dass sein Ausschnitt (src) genau auf dest liegt.
    const mo = e.motiv;
    s.push_rounded_clip(mo ? rund(R(ox + mo.x * k, oy + mo.y * k, mo.width * k, mo.height * k), mo.r * k) : rund(R(ox, oy, w * k, h * k), this.formMm * k));
    s.push_rounded_clip(rund(R(ox + e.clip.x * k, oy + e.clip.y * k, e.clip.width * k, e.clip.height * k), e.r * k));
    const sx = e.dest.width / e.src.width, sy = e.dest.height / e.src.height;
    s.append_texture(e.tex, R(ox + (e.dest.x - e.src.x * sx) * k, oy + (e.dest.y - e.src.y * sy) * k, e.size.width * sx * k, e.size.height * sy * k));
    s.pop(); s.pop();
    this.gemalt?.();
  }
});

/**
 * Wo das Bild eines Stickers liegt, wie renderItem/renderSticker es legt (Feld, Ausschnitt), in mm auf der
 * Vorschau (mit Beschnitt). null, wo eine Ebene nicht passt: Bildkarte zeichnet selbst, und ein Bild, das
 * sein Feld nicht füllt (kleiner als gefüllt), ließe Reste des alten stehen; dort wird neu gezeichnet.
 */
function bildLage(e, setup0, size) {
  const setup = setupFor(e, setup0);
  const d = setup.design;
  const label = labelGeometry(setup.template, setup.bleedMm);
  if (d.style === 'bild' && !isCompact(label)) return null;
  const lg = orientGeometry(label, stickerOrientation(e.orientation, d.orientation, size.width / size.height));
  let g = lg, ox = lg.bleedMm, oy = lg.bleedMm, motiv = null;
  if (setup.marginMm) {
    // Mit weißem Rand liegt das Motiv kleiner und mit eigenen Ecken darin (pipeline.ts inMargin).
    const f = motifFrame(lg, setup.template.label.cornerRadiusMm, setup.marginMm);
    g = f.geometry; ox = lg.bleedMm + f.box.x + g.bleedMm; oy = lg.bleedMm + f.box.y + g.bleedMm;
    motiv = { x: lg.bleedMm + f.box.x, y: lg.bleedMm + f.box.y, width: f.box.width, height: f.box.height, r: f.radius };
  }
  const logo = d.logo === 'text' ? !!d.logoText.trim() : d.logo === 'tonuino' || (d.logo === 'image' && !!setup.logo);
  const zoom = stickerZoom(e, d);
  const l = layoutFor(e, d, g, logo, size.width / size.height);
  const hinten = l.background === 'picture';
  const frame = hinten ? placementBox(l, g, zoom) : { ...l.picture, ...pictureFrame(l.picture, g, zoom) };
  const place = placePicture(size.width, size.height, frame.width, frame.height, { focusX: e.focusX, focusY: e.focusY, zoom });
  if (!(place.src.width > 0) || place.dest.width < frame.width - 0.05 || place.dest.height < frame.height - 0.05) return null;
  const mm = (b) => ({ x: b.x + ox, y: b.y + oy, width: b.width, height: b.height });
  const dest = { x: frame.x + place.dest.x, y: frame.y + place.dest.y, width: place.dest.width, height: place.dest.height };
  return { motiv, clip: mm(hinten ? l.picture : dest), r: hinten ? 0 : l.picture.radius ?? 0, dest: mm(dest), src: place.src, size };
}

export function stickerAnpassen(fe, offen, setup) {
  const jetzt = () => stickerItems.value.find((x) => x.key === offen.key) ?? offen;
  const item = jetzt();
  const nr = item.folder;
  const ordnerEintrag = nr !== undefined ? catalog.value?.folders[pad2(nr)] : undefined;
  // Ein Ordner, den die Liste noch nicht kennt, bekommt beim Übernehmen einen Eintrag; vorher war alles gesperrt
  // („Spezialkarten behalten Text und Farbe.“, Klicktest 17.11.), gerade solche Ordner brauchen Titel und Bild.
  const neuerEintrag = item.key === `f${nr}` && !ordnerEintrag && !!cardCatalog.value;
  const ordner = item.key === `f${nr}` ? (ordnerEintrag ?? (neuerEintrag ? { ...emptyEntry(nr), title: item.title || emptyEntry(nr).title } : undefined)) : undefined;
  const extra = nr !== undefined && item.key.startsWith('x:') ? extras.value.find((x) => `x:${x.id}` === item.key) : undefined;
  // Spezialkarten (Schlummerkarte, Stopptanz …): Text und Farbe bleiben, das Aussehen ist wählbar.
  const spezial = nr === undefined && item.key.startsWith('x:') ? extras.value.find((x) => `x:${x.id}` === item.key) : undefined;
  const looseId = looseIdOf(item);
  const aenderbar = !!ordner || !!extra || !!looseId;
  const bildWechsel = (nr !== undefined && (!!ordner || (!!extra && !!ordnerEintrag))) || !!looseId;
  const label = setup.template.label;
  const klein = isCompact({ widthMm: label.widthMm, heightMm: label.heightMm, bleedMm: 0, safeMm: 0, shape: label.shape });

  const logoPasst = !klein || compactLogoFits(label);

  // Jede Option der Sticker-Seite auch nur für diesen Sticker (Frank 14.11.: „Es wär schön, wenn sich alle
  // Optionen auch einzeln ändern lassen pro Karte. Man will ja vielleicht bei einer nicht die Dauer.“).
  // Text an der Seite (Stil Kassette): ohne eigenen steht dort Reihe oder Interpret (render.ts tapeText).
  const seiteAuto = tapeText({ ...item, spine: undefined }).spine ?? '';
  const w = { title: item.title, spine: item.spine ?? seiteAuto, color: item.color, zoom: 0, orientation: item.orientation, look: { ...item.design }, fx: item.focusX ?? 0.5, fy: item.focusY ?? DEFAULT_FOCUS_Y };
  const eigeneSeite = () => { const t = w.spine.trim(); return t && t !== seiteAuto ? t : undefined; };
  const eigenesDesign = () => (Object.keys(w.look).length ? { ...w.look } : undefined);
  const designJetzt = () => setupFor({ design: w.look }, setup).design;
  // „Anderes Bild …“ gilt erst mit „Übernehmen“, bis dahin nur in der Vorschau (Audit R2, Sticker 12).
  let neuesBild: Blob | null = null, bildNr = 0, neuPikto = false;
  const bildJetzt = () => (neuesBild ? { picture: { kind: 'blob', id: `${looseId}~wahl${bildNr}`, blob: neuesBild }, pictogramCover: neuPikto || undefined } : {});
  const entwurfRoh = () => ({ ...jetzt(), ...bildJetzt(), title: w.title.trim() || item.title, spine: eigeneSeite(), color: w.color, orientation: w.orientation, design: eigenesDesign(), focusX: w.fx, focusY: w.fy });
  // Die Größe ohne eigene Wahl folgt dem Aussehen des Stickers (Vollbild füllt, sonst je nach „Bild“).
  const zoom0 = () => designZoom(designJetzt());
  w.zoom = item.zoom ?? zoom0();
  const eigenerZoom = () => (Math.abs(w.zoom - zoom0()) > 1e-6 ? w.zoom : undefined);
  const entwurf = () => ({ ...entwurfRoh(), zoom: eigenerZoom() });

  // Die Vorschau steht fest oben/links und rollt nie mit; nur die Einstellungen rollen (Frank 14.11.: „ich seh gar
  // nicht, was ich verschieb“: auf seinem Bildschirm war die Vorschau aus dem Rollbereich gerollt).
  const d = new Adw.Dialog({ title: 'Sticker anpassen', content_width: 940, content_height: 760, width_request: 360, height_request: 320 });
  const key = looseId ? undefined : zurKarte(fe, d);
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const haupt = new Gtk.Box({ spacing: 0 });
  // hexpand aus: sonst erbt die Spalte das Ausdehnen der Regler und nimmt den Einstellungen die Breite.
  const links = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, valign: Gtk.Align.START, hexpand: false, margin_start: 24, margin_end: 12, margin_top: 12, margin_bottom: 12 });
  const bild = new Vorschau({ width_request: 500, height_request: 240 });
  links.append(bild);
  // Die Spalte rollt nur ganz niedrig (800x600) und nur, wenn sie nicht passt (Hinweis „Bild zu klein“): sonst machte GTK sie
  // so breit, dass der Hinweis in eine Zeile passt, und schob Regler und Einstellungen aus dem Dialog (Audit 0.5.5, S7).
  const linksRollen = new Gtk.ScrolledWindow({ child: links, hscrollbar_policy: Gtk.PolicyType.NEVER, vscrollbar_policy: Gtk.PolicyType.NEVER, propagate_natural_width: true, propagate_natural_height: true });
  haupt.append(linksRollen);

  // Bildausschnitt: in der Vorschau ziehen, Strg+Mausrad, zwei Finger, und die drei Regler darunter; alle zeigen
  // denselben Stand (Frank 14.11.: „Wo sind die Balken hin zum Verschieben?“).
  const ziehbar = () => { const e = entwurf(); return !!e.picture && !pictogramInstead(e, setup) && !!pictureSizeOf(e); };
  // Kleiner als die Fläche geht in jedem Stil; bei Vollbild füllt dann die Farbe des Stickers den Rand (Frank 18.11.2026:
  // „rein und rauszoomen ist schon ok … und drum herum kann man die Farbe anpassen“).
  const zoomMin = () => 0;
  /** Wie weit der Mittelpunkt des Ausschnitts darf, damit er im Bild bleibt (je Achse [von, bis]). */
  function grenzen() {
    const e = entwurf();
    const size = e.picture && !pictogramInstead(e, setup) ? pictureSizeOf(e) : undefined;
    if (!size) return null;
    const { src, dest } = stickerPlacement(e, setup, size);
    if (!(src.width > 0) || !(dest.width > 0)) return null;
    const rx = src.width / 2 / size.width, ry = src.height / 2 / size.height;
    return { size, src, dest, gx: [Math.min(rx, 0.5), Math.max(1 - rx, 0.5)], gy: [Math.min(ry, 0.5), Math.max(1 - ry, 0.5)] };
  }
  /** Kein Spielraum in dieser Richtung: der Grund steht an der grauen Zeile. */
  const passtGenau = (z, frei: boolean) => { z.r.sensitive = frei; z.r.subtitle = frei ? '' : 'Passt genau'; };
  let regler = () => undefined;
  const skalen = [];
  if (item.picture || bildWechsel) {
    const ausschnitt = new Adw.PreferencesGroup({ title: 'Bildausschnitt', margin_top: 6 });
    const knoepfe = new Gtk.Box({ spacing: 0, valign: Gtk.Align.CENTER });
    const ganz = new Gtk.Button({ label: 'Ganzes Bild', css_classes: ['flat'] });
    ganz.connect('clicked', () => { w.zoom = 0; neu(); });
    const zurueck = new Gtk.Button({ label: 'Zurücksetzen', css_classes: ['flat'] });
    zurueck.connect('clicked', () => { w.zoom = zoom0(); w.fx = 0.5; w.fy = DEFAULT_FOCUS_Y; neu(); });
    knoepfe.append(ganz); knoepfe.append(zurueck);
    ausschnitt.set_header_suffix(knoepfe);
    let stellen = false;
    const zeile = (title, setze) => {
      const adj = new Gtk.Adjustment({ lower: 0, upper: 1, step_increment: 0.01, page_increment: 0.1 });
      const s = new Gtk.Scale({ adjustment: adj, draw_value: false, hexpand: true, valign: Gtk.Align.CENTER, width_request: 180 });
      s.update_property([Gtk.AccessibleProperty.LABEL], [title]);
      skalen.push(s);
      s.connect('value-changed', () => { if (!stellen) { messSchritt(); setze(s.get_value()); } });
      const r = new Adw.ActionRow({ title, activatable_widget: s });
      r.add_suffix(s);
      ausschnitt.add(r);
      return { r, adj };
    };
    const groesse = zeile('Größe', (v) => { w.zoom = v; neu(true); });
    const waag = zeile('Waagerecht', (v) => { w.fx = v; neu(true); });
    const senk = zeile('Senkrecht', (v) => { w.fy = v; neu(true); });
    links.append(ausschnitt);
    // Regler auf den Stand bringen; dabei Größe und Verschiebung an die Grenzen klemmen (Vollbild, anderes Format).
    regler = () => {
      const an = ziehbar();
      ausschnitt.visible = !!entwurf().picture && !pictogramInstead(entwurf(), setup);
      if (!an) { for (const z of [groesse, waag, senk]) z.r.sensitive = false; return; }
      stellen = true;
      try {
        const lo = zoomMin();
        if (w.zoom < lo) w.zoom = lo;
        ganz.visible = lo === 0;
        groesse.r.sensitive = true;
        groesse.adj.configure(w.zoom, lo, ZOOM_MAX, 0.01, 0.1, 0);
        const g = grenzen();
        for (const [z, k, gr] of [[waag, 'fx', g?.gx], [senk, 'fy', g?.gy]] as [typeof waag, 'fx' | 'fy', number[]][]) {
          const frei = !!gr && gr[1] - gr[0] > 1e-3;
          if (gr) w[k] = klemmen(w[k], gr[0], gr[1]);
          passtGenau(z, frei);
          if (frei) z.adj.configure(w[k], gr[0], gr[1], 0.005, 0.05, 0);
          else z.adj.configure(0.5, 0, 1, 0.005, 0.05, 0);
        }
      } finally { stellen = false; }
    };
  }
  function zoomen(um: number) {
    w.zoom = klemmen(Math.round((w.zoom + um) * 100) / 100, zoomMin(), ZOOM_MAX);
    neu(true);
  }
  const pxJeMm = () => bild.pxJeMm();
  const ziehen = new Gtk.GestureDrag();
  let start = null;
  // Messen (ANPASSEN_MESSEN=1): Schritte (Ziehen, Regler), Renders, gezeigte Bilder und ihre Dauer.
  const messen = !!GLib.getenv('ANPASSEN_MESSEN');
  let m = null, messRuhe = 0;
  const messSchritt = () => {
    if (!messen) return;
    const t = GLib.get_monotonic_time();
    m ??= { t0: t, schritte: 0, renders: 0, bilder: 0, ms: 0, max: 0, letzt: t, hms: 0 };
    m.schritte++; m.letzt = t;
    // Ohne Ende-Ereignis (Regler): 400 ms nach dem letzten Schritt auswerten.
    if (messRuhe) GLib.source_remove(messRuhe);
    messRuhe = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => { messRuhe = 0; messEnde(); return false; });
  };
  // bilder: neue Bilder in der Vorschau, gerendert oder als verschobene Ebene gemalt.
  const messRender = (t0, gezeigtJa) => { if (!messen || !m) return; const d = (GLib.get_monotonic_time() - t0) / 1000; m.renders++; if (gezeigtJa) m.bilder++; m.ms += d; m.max = Math.max(m.max, d); };
  const messEnde = () => {
    if (!messen || !m) return;
    const x = m; m = null;
    const s = Math.max(0.001, (x.letzt - x.t0) / 1e6);
    printerr(`MESSUNG schritte=${x.schritte} dauer=${s.toFixed(2)}s schritt-ms=${(x.hms / x.schritte).toFixed(2)} renders=${x.renders} renders/s=${(x.renders / s).toFixed(1)} bilder/s=${(x.bilder / s).toFixed(1)} render-ms=${(x.ms / Math.max(1, x.renders)).toFixed(1)} max-ms=${x.max.toFixed(1)}`);
  };
  const messHandler = (t0) => { if (messen && m) m.hms += (GLib.get_monotonic_time() - t0) / 1000; };
  ziehen.connect('drag-begin', () => {
    start = null;
    if (!ziehbar()) return;
    const g = grenzen();
    const k = pxJeMm();
    if (!g || !(k > 0)) return;
    // Bildpixel je Pixel der Vorschau; der Mittelpunkt des Ausschnitts darf nur so weit, dass er im Bild bleibt.
    const bildJePx = g.src.width / g.dest.width / k;
    start = { fx: klemmen(w.fx, g.gx[0], g.gx[1]), fy: klemmen(w.fy, g.gy[0], g.gy[1]), bildJePx, size: g.size, gx: g.gx, gy: g.gy };
    bild.set_cursor_from_name('grabbing');
  });
  ziehen.connect('drag-update', (_g, dx, dy) => {
    if (!start) return;
    const t0 = GLib.get_monotonic_time();
    messSchritt();
    // Das Bild geht mit der Maus: der Ausschnitt wandert in die Gegenrichtung.
    w.fx = klemmen(start.fx - (dx * start.bildJePx) / start.size.width, start.gx[0], start.gx[1]);
    w.fy = klemmen(start.fy - (dy * start.bildJePx) / start.size.height, start.gy[0], start.gy[1]);
    neu(true);
    messHandler(t0);
  });
  ziehen.connect('drag-end', () => { start = null; zeiger(); scharf(); });
  bild.add_controller(ziehen);
  const rad = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL });
  rad.connect('scroll', (c, _dx, dy) => {
    // Wie im Rest der App: Mausrad allein rollt, mit Strg ändert es die Größe.
    if (!(c.get_current_event_state() & Gdk.ModifierType.CONTROL_MASK) || !ziehbar()) return false;
    zoomen(dy < 0 ? 0.1 : -0.1);
    return true;
  });
  bild.add_controller(rad);
  const finger = new Gtk.GestureZoom();
  let vorher = 0;
  finger.connect('begin', () => (vorher = w.zoom));
  finger.connect('scale-changed', (_g, f) => { if (!ziehbar()) return; w.zoom = klemmen(vorher + Math.log2(f), zoomMin(), ZOOM_MAX); neu(true); });
  finger.connect('end', () => scharf());
  bild.add_controller(finger);
  const zeiger = () => bild.set_cursor_from_name(ziehbar() ? 'grab' : null);

  if (bildWechsel) {
    const anders = new Gtk.Button({ label: item.picture ? 'Anderes Bild …' : 'Cover suchen …', halign: Gtk.Align.CENTER });
    anders.connect('clicked', async () => {
      if (looseId) {
        // Dieselbe Suche wie für ein Fach: CD-Cover, Piktogramm oder Datei (Frank 15.11.: „Wie kann ich aus dem Menü heraus
        // ein neues Piktogramm oder Album suchen“). Gilt erst mit „Übernehmen“.
        coverDialog(fe, 0, w.title.trim() || item.title, (b) => {
          neuesBild = new Blob([b.data as BlobPart], { type: b.mimeType }); bildNr++; neuPikto = b.source === 'ARASAAC';
          w.color = undefined; w.zoom = zoom0(); w.fx = 0.5; w.fy = DEFAULT_FOCUS_Y; w.orientation = undefined;
          formatNeu?.(); markieren?.(); neu();
          void measurePictures([entwurf()]).then(() => { zeiger(); neu(); }, () => undefined);
        });
      } else coverDialog(fe, nr, [ordner?.title ?? ordnerEintrag?.title, ordner?.artist ?? ordnerEintrag?.artist].filter(Boolean).join(' '));
    });
    links.append(anders);
    if (extra) links.append(new Gtk.Label({ label: `Das Bild gehört zu Ordner ${pad2(extra.folder)} und gilt für alle seine Karten.`, wrap: true, max_width_chars: 36, justify: Gtk.Justification.CENTER, css_classes: ['dim-label', 'caption'] }));
  }
  // „Bild zu klein“ (wie StickerEditDialog.tsx und blurry.ts in 0.7.4): folgt dem Ausschnitt.
  const unscharf = new Gtk.Box({ spacing: 8, visible: false, halign: Gtk.Align.CENTER, css_classes: ['warning'] });
  unscharf.append(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', valign: Gtk.Align.START }));
  const unscharfText = new Gtk.Label({ wrap: true, xalign: 0, max_width_chars: 40 });
  unscharf.append(unscharfText);
  links.append(unscharf);

  const seite = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, hexpand: true, margin_start: 12, margin_end: 24, margin_top: 12, margin_bottom: 18 });
  const rollen = new Gtk.ScrolledWindow({ child: seite, hscrollbar_policy: Gtk.PolicyType.NEVER, hexpand: true, vexpand: true });
  haupt.append(rollen);
  tv.set_content(haupt);
  // Schmal (Handy): Vorschau oben fest, Einstellungen darunter rollen. In px, nicht sp: mit großer Schrift
  // (Textskalierung) schaltete 620sp schon den breiten Dialog auf schmal.
  const schmal = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 640px') });
  schmal.add_setter(haupt, 'orientation', Gtk.Orientation.VERTICAL);
  schmal.add_setter(links, 'halign', Gtk.Align.FILL);
  schmal.add_setter(links, 'margin-start', 12);
  schmal.add_setter(links, 'margin-end', 12);
  schmal.add_setter(links, 'margin-top', 6);
  schmal.add_setter(links, 'margin-bottom', 6);
  schmal.add_setter(links, 'spacing', 6);
  schmal.add_setter(bild, 'width-request', 300);
  schmal.add_setter(bild, 'height-request', 200);
  // Mittig in ihrer Breite (300): über die ganze Breite gezogen wurde sie so hoch, dass für die Einstellungen kaum Platz blieb.
  schmal.add_setter(bild, 'halign', Gtk.Align.CENTER);
  schmal.add_setter(seite, 'margin-start', 12);
  schmal.add_setter(seite, 'margin-end', 12);
  d.add_breakpoint(schmal);
  // Niedrig (1366x768 und kleiner): die Vorschau kleiner, damit sie mit den Reglern darunter ganz zu sehen ist.
  // Nur breit: Es gilt immer der letzte passende Breakpoint, und schmal und hoch (620x800) gewann sonst dieser über
  // „schmal“; dann blieb es nebeneinander und rechts war abgeschnitten (Audit 0.5.5 R7).
  const niedrig = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-height: 740px and min-width: 641px') });
  niedrig.add_setter(bild, 'height-request', 180);
  niedrig.add_setter(bild, 'width-request', 380);
  d.add_breakpoint(niedrig);
  // Sehr niedrig (800x600): Vorschau noch kleiner und schmalere Ränder, damit Regler und „Übernehmen“ ganz zu sehen sind
  // und rechts nichts abgeschnitten wird (Audit 0.5.4, S5).
  const ganzNiedrig = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-height: 600px and min-width: 641px') });
  ganzNiedrig.add_setter(bild, 'height-request', 130);
  ganzNiedrig.add_setter(bild, 'width-request', 220);
  ganzNiedrig.add_setter(links, 'spacing', 6);
  ganzNiedrig.add_setter(links, 'margin-start', 12);
  ganzNiedrig.add_setter(links, 'margin-top', 6);
  ganzNiedrig.add_setter(links, 'margin-bottom', 6);
  ganzNiedrig.add_setter(seite, 'margin-end', 12);
  ganzNiedrig.add_setter(seite, 'margin-top', 6);
  for (const s of skalen) ganzNiedrig.add_setter(s, 'width-request', 120);
  ganzNiedrig.add_setter(linksRollen, 'vscrollbar-policy', Gtk.PolicyType.AUTOMATIC);
  d.add_breakpoint(ganzNiedrig);

  // „Anzahl“: derselbe Sticker mehrmals, bis zum ganzen Blatt (Frank 22.12.2026); nur, wenn er auf dem Blatt ist.
  let anzahl = null;
  if ((aenderbar || spezial) && stickerItems.value.some((x) => x.key === offen.key)) {
    anzahl = new Adw.SpinRow({ title: 'Anzahl', adjustment: new Gtk.Adjustment({ lower: 1, upper: MAX_COPIES, step_increment: 1, page_increment: 10, value: copiesOf(offen.key) }) });
    enterDrueckt(anzahl, () => ok);
    const g = new Adw.PreferencesGroup();
    g.add(anzahl);
    seite.append(g);
  }
  let ok = null;
  let markieren = null, formatNeu = null, seitenText = null;
  if (aenderbar) {
    const g = new Adw.PreferencesGroup();
    const text = new Adw.EntryRow({ title: 'Text auf dem Sticker', text: w.title });
    text.connect('changed', () => { w.title = text.text; neu(); });
    enterDrueckt(text, () => ok);
    g.add(text);
    // Frank 15.11.: „Wie kann ich hier das seitliche Feld beschriften“.
    seitenText = new Adw.EntryRow({ title: 'Text an der Seite', text: w.spine });
    seitenText.connect('changed', () => { w.spine = seitenText.text; neu(); });
    enterDrueckt(seitenText, () => ok);
    g.add(seitenText);
    seite.append(g);

    // Farbe: Automatisch, die Farben aus dem Bild, eine eigene.
    const fg = new Adw.PreferencesGroup({ title: 'Farbe' });
    const reihe = new Gtk.Box({ spacing: 6, margin_top: 4 });
    fg.add(reihe);
    const css = new Gtk.CssProvider();
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    d.connect('closed', () => Gtk.StyleContext.remove_provider_for_display(Gdk.Display.get_default(), css));
    const knoepfe = [];
    markieren = () => { for (const k of knoepfe) k.b.active = k.wert === w.color; };
    const knopf = (wert, b) => { b.connect('toggled', () => { if (b.active && w.color !== wert) { w.color = wert; markieren(); neu(); } else if (!b.active && w.color === wert) b.active = true; }); knoepfe.push({ wert, b }); reihe.append(b); };
    const auto = new Gtk.ToggleButton({ label: 'Automatisch', css_classes: ['flat'], valign: Gtk.Align.CENTER });
    auto.connect('toggled', () => { if (auto.active && w.color !== undefined) { w.color = undefined; markieren(); neu(); } else if (!auto.active && w.color === undefined) auto.active = true; });
    knoepfe.push({ wert: undefined, b: auto });
    reihe.append(auto);
    const eigen = new Gtk.ColorDialogButton({ dialog: new Gtk.ColorDialog({ with_alpha: false, title: 'Eigene Farbe' }), tooltip_text: 'Eigene Farbe', valign: Gtk.Align.CENTER });
    eigen.connect('notify::rgba', () => { const c = eigen.rgba; const hex = toHex({ r: Math.round(c.red * 255), g: Math.round(c.green * 255), b: Math.round(c.blue * 255) }); if (hex !== w.color && eigenAn) { w.color = hex; markieren(); neu(); } });
    let eigenAn = false, bandFarbe = '', werkName = '';
    const farben = (liste) => {
      let regeln = '';
      for (const hex of liste) {
        const cls = `stfarbe${++farbNr}`;
        regeln += `.${cls} { background: ${hex}; min-width: 28px; min-height: 28px; padding: 0; border-radius: 999px; } .${cls}:checked { box-shadow: 0 0 0 3px @accent_color; }\n`;
        knopf(hex, new Gtk.ToggleButton({ css_classes: [cls], tooltip_text: hex === bandFarbe ? `Farbe von „${werkName}“` : 'Farbe aus dem Bild', valign: Gtk.Align.CENTER }));
      }
      css.load_from_string(regeln);
      reihe.append(eigen);
      const r = new Gdk.RGBA(); if (r.parse(w.color ?? liste[0] ?? '#9c5d98')) eigen.rgba = r;
      eigenAn = true;
      markieren();
    };
    picturePalette(item).then((p) => {
      const work = item.work;
      // Die erkannte Reihe steht am Farbpunkt, nicht unter „Farbe“ (Audit R1, Layout 14).
      if (work?.band) { bandFarbe = work.band.toLowerCase(); werkName = work.name; }
      farben(einmal([...(work?.band ? [work.band] : []), toHex(panelColor(p)), toHex(p.vibrant), toHex(p.dominant), toHex(p.muted), toHex(p.dark), toHex(p.light)]).slice(0, 5));
    }, () => farben([]));
    seite.append(fg);
  }

  // „Aussehen“ und „Was steht drauf?“ wie auf der Sticker-Seite, je Zeile „Wie die anderen“ oder eine eigene Wahl.
  const zeilen = [];
  if (seitenText) zeilen.push({ auffrischen: (e) => (seitenText.visible = !klein && e.style === 'tape' && e.showSpine !== false) });
  const auffrischen = () => {
    const e = designJetzt();
    for (const z of zeilen) z.auffrischen?.(e);
  };
  /** Eine Zeile für eine Option dieses Stickers; `wo` sagt, wann sie zu sehen ist. */
  function eigeneWahl(gruppe, title, key, liste, wo = null) {
    const werte = [undefined, ...liste.map((o) => o.value)];
    const r = new Adw.ComboRow({ title, model: Gtk.StringList.new(['Wie die anderen', ...liste.map((o) => o.label)]), selected: Math.max(0, werte.indexOf(w.look[key])) });
    r.connect('notify::selected', () => {
      const v = werte[r.selected];
      if (v === w.look[key]) return;
      // Ohne eigene Größe folgt der Ausschnitt dem neuen Aussehen.
      const eigen = eigenerZoom() !== undefined;
      if (v === undefined) delete w.look[key]; else w.look[key] = v;
      if (!eigen) w.zoom = zoom0();
      auffrischen();
      zeiger();
      neu();
    });
    r.auffrischen = wo ? (e) => wo(r, e) : null;
    zeilen.push(r);
    gruppe.add(r);
    return r;
  }
  const anAus = [{ value: true, label: 'An' }, { value: false, label: 'Aus' }];
  const aussehen = new Adw.PreferencesGroup({ title: 'Aussehen' });
  if (!klein) eigeneWahl(aussehen, 'Stil', 'style', [{ value: 'tape', label: 'Kassette' }, { value: 'blur', label: 'Klassisch' }, { value: 'bild', label: 'Bildkarte' }, { value: 'full', label: 'Vollbild' }]);
  eigeneWahl(aussehen, 'Schrift', 'font', STICKER_FONTS.filter((f) => FONT_CHOICES.includes(f) || f.id === w.look.font).map((f) => ({ value: f.id, label: f.name })));
  if (!klein && !spezial && aenderbar) {
    // Format gab es je Sticker schon: es bleibt, wo es war (orientation), damit alte Werte gelten.
    const werte = [undefined, 'landscape', 'portrait'];
    const format = new Adw.ComboRow({ title: 'Format', model: Gtk.StringList.new(['Wie die anderen', 'Quer', 'Hochkant']), selected: Math.max(0, werte.indexOf(w.orientation)) });
    format.connect('notify::selected', () => { if (w.orientation !== werte[format.selected]) { w.orientation = werte[format.selected]; neu(); } });
    formatNeu = () => { format.selected = Math.max(0, werte.indexOf(w.orientation)); };
    aussehen.add(format);
  }
  // Klassisch: Unschärfe und Helligkeit feinjustieren; Bildkarte: Weiß oder Coverfarbe (Frank 01.12.2026).
  if (!klein) {
    eigeneWahl(aussehen, 'Unschärfe', 'blurAmount', [{ value: 0.2, label: 'Wenig' }, { value: 0.5, label: 'Mittel' }, { value: 0.85, label: 'Stark' }], (r, e) => (r.visible = e.style === 'blur'));
    eigeneWahl(aussehen, 'Helligkeit', 'blurLight', [{ value: 0.2, label: 'Dunkler' }, { value: 0.5, label: 'Normal' }, { value: 0.8, label: 'Heller' }], (r, e) => (r.visible = e.style === 'blur'));
    eigeneWahl(aussehen, 'Hintergrund', 'cardGround', [{ value: 'paper', label: 'Weiß' }, { value: 'cover', label: 'Coverfarbe' }], (r, e) => (r.visible = e.style === 'bild' && !!item.picture));
  }
  if (item.picture || bildWechsel) eigeneWahl(aussehen, 'Bild', 'wholePicture', [{ value: false, label: 'Zugeschnitten' }, { value: true, label: 'Ganz gezeigt' }], (r, e) => (r.visible = klein || (e.style !== 'full' && e.style !== 'bild')));
  seite.append(aussehen);

  const drauf = new Adw.PreferencesGroup({ title: 'Was steht drauf?' });
  if (!klein) eigeneWahl(drauf, 'Titel', 'showTitle', anAus);
  if (item.number) eigeneWahl(drauf, 'Nummer', 'showNumber', anAus);
  // Runde und sehr kleine Sticker zeigen keine Dauer; sie steht unter dem Titel, ohne Titel wirkt die Wahl nicht.
  if (!klein && item.length) eigeneWahl(drauf, 'Dauer', 'showLength', anAus, (r, e) => (r.sensitive = e.showTitle));
  if (!klein) eigeneWahl(drauf, 'Seitenstreifen', 'showSpine', anAus, (r, e) => (r.visible = e.style === 'tape'));
  if (logoPasst) eigeneWahl(drauf, 'Logo', 'logo', [{ value: 'none', label: 'Ohne' }, { value: 'tonuino', label: 'TonUINO' }, { value: 'text', label: 'Schriftzug' }, ...(setup.logo ? [{ value: 'image', label: 'Eigenes Bild' }] : [])]);
  let logoFaerbbar = false;
  if (logoPasst && setup.logo) void logoTakesColour(setup.logo).then((ja) => { logoFaerbbar = ja; auffrischen(); }, () => undefined);
  if (logoPasst && setup.logo) eigeneWahl(drauf, 'Logo einfärben', 'logoTint', anAus, (r, e) => (r.visible = e.logo === 'image' && logoFaerbbar));
  // Rund und ohne Nummer (Spezialkarten) bleibt nichts zu wählen: dann auch keine Überschrift.
  if (!klein || item.number || logoPasst) seite.append(drauf);
  auffrischen();
  if (!aenderbar && !spezial) {
    for (const g of [aussehen, drauf]) g.sensitive = false;
    seite.prepend(new Adw.PreferencesGroup({ description: 'Spezialkarten behalten Text und Farbe.' }));
  } else if (spezial) seite.prepend(new Adw.PreferencesGroup({ description: 'Spezialkarten behalten Text und Farbe.' }));

  // Unten: vom Bogen nehmen links, Abbrechen und Übernehmen rechts.
  const fuss = new Gtk.Box({ spacing: 8, margin_start: 18, margin_end: 18, margin_top: 8, margin_bottom: 14 });
  // Eigene Bilder ganz löschen (Frank 13.11.: „das X zum Löschen ist weg“); Ordner-Sticker nur vom Bogen nehmen.
  const nehmen = looseId
    ? new Gtk.Button({ label: 'Löschen', css_classes: ['destructive-action'] })
    : new Gtk.Button({ label: 'Vom Blatt nehmen', css_classes: ['flat'] });
  nehmen.connect('clicked', () => { d.close(); fe.sticker.vomBlatt(offen, true); });
  fuss.append(nehmen);
  fuss.append(new Gtk.Box({ hexpand: true }));
  if (aenderbar || spezial) {
    const ab = new Gtk.Button({ label: 'Abbrechen' });
    ab.connect('clicked', () => d.close());
    ok = new Gtk.Button({ label: 'Übernehmen', css_classes: ['suggested-action'] });
    ok.connect('clicked', async () => {
      ok.sensitive = false;
      try { await speichern(); if (anzahl) { anzahl.update(); fe.sticker.mitSchritt(() => setCopies(offen.key, Math.round(anzahl.value)), offen.key); } d.close(); }
      catch (e) { fe.meldung(`Speichern hat nicht geklappt: ${e?.message ?? e}`, { fehler: true }); ok.sensitive = true; }
    });
    fuss.append(ab); fuss.append(ok);
    // Schmal ist kein Platz für drei Knöpfe; Schließen steht oben.
    schmal.add_setter(ab, 'visible', false);
  } else {
    const zu = new Gtk.Button({ label: 'Schließen', css_classes: ['suggested-action'] });
    zu.connect('clicked', () => d.close());
    fuss.append(zu);
  }
  tv.add_bottom_bar(fuss);

  const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  async function speichern() {
    const t = w.title.trim(), spine = eigeneSeite(), zoom = eigenerZoom(), { fx, fy, color, orientation } = w, design = eigenesDesign();
    if (spezial) {
      const own = Object.fromEntries(Object.entries({ ...spezial.sticker, design }).filter(([, v]) => v !== undefined));
      await updateExtraSticker(spezial.id, Object.keys(own).length ? own : undefined, spezial.color, key);
      return;
    }
    if (looseId && neuesBild) replaceLoosePicture(looseId, neuesBild, neuPikto);
    if (looseId) updateLooseSticker(looseId, { title: t || item.title, spine, color, focusX: fx, focusY: fy, zoom, orientation, design });
    else if (extra) {
      const base = ordnerEintrag?.sticker;
      const tw = {
        title: t && t !== extra.label ? t : undefined,
        spine: spine !== (ordnerEintrag?.sticker?.spine) ? spine : undefined,
        focusX: fx !== (base?.focusX ?? 0.5) ? fx : undefined,
        focusY: fy !== (base?.focusY ?? DEFAULT_FOCUS_Y) ? fy : undefined,
        zoom: zoom !== base?.zoom ? zoom : undefined,
        orientation: orientation !== base?.orientation ? orientation : undefined,
        design: !gleich(design, base?.design) ? design : undefined,
        pictogram: extra.sticker?.pictogram,
      };
      await updateExtraSticker(extra.id, Object.values(tw).some((v) => v !== undefined) ? tw : undefined, color !== ordnerEintrag?.color ? color : undefined, key);
    } else if (ordner && !cardCatalog.value && shownMemory.value) {
      const tw = { ...ordner.sticker, title: t && t !== ordner.title ? t : undefined, spine, focusX: fx !== 0.5 ? fx : undefined, focusY: fy !== DEFAULT_FOCUS_Y ? fy : undefined, zoom, orientation, design };
      const own = Object.fromEntries(Object.entries(tw).filter(([, v]) => v !== undefined));
      await changeLookWithoutCard({ folder: nr }, { sticker: Object.keys(own).length ? own : undefined, color });
    } else if (ordner) {
      await updateCatalog((c) => {
        const f = c.folders[pad2(nr)] ?? (neuerEintrag ? (c.folders[pad2(nr)] = { ...ordner, updatedAt: Date.now() }) : undefined);
        if (!f) return;
        const tw = { title: t && t !== f.title ? t : undefined, spine, focusX: fx !== 0.5 ? fx : undefined, focusY: fy !== DEFAULT_FOCUS_Y ? fy : undefined, zoom, orientation, design, recipe: f.sticker?.recipe, pictogram: f.sticker?.pictogram };
        f.sticker = Object.values(tw).some((v) => v !== undefined) ? tw : undefined;
        f.color = color;
        f.updatedAt = Date.now();
      }, { touchFolders: neuerEintrag ? [nr] : [], key });
    }
  }

  // Die Vorschau in der Form des Stickers (runde Ecken, Kreis): dunkel stand sonst ein weißes Rechteck dahinter (Audit R1/R3, Layout 7).
  function inForm(c) {
    const w = c.width, h = c.height;
    const lw = new Leinwand(w, h);
    try {
      const x = lw.getContext('2d');
      x.beginPath();
      if (label.shape === 'round') x.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, Math.PI * 2);
      else x.roundRect(0, 0, w, h, ((label.cornerRadiusMm ?? 0) * Math.min(w, h)) / Math.max(1, Math.min(label.widthMm, label.heightMm)));
      x.clip();
      x.drawImage(c, 0, 0, w, h);
      return textur(lw);
    } finally { lw.freigeben(); }
  }
  // Vorschau (Frank 14.11.: „Das Verschieben per Maus ist noch rucklig“). Vorher bündelte jeder Mausschritt das
  // Neuzeichnen um 30 ms neu: beim Ziehen kam es kaum je dran (2 Bilder/s). Jetzt zeichnet Ziehen, Regler und Rad
  // nicht den Sticker neu: das Bild liegt als Ebene über dem zuletzt gezeichneten Sticker und wird nur verschoben
  // und skaliert (bildLage). Scharf neu gezeichnet wird nach dem Loslassen bzw. 150 ms Ruhe; nie zwei zugleich,
  // wartend nur die neueste Anforderung, ein Ergebnis älter als das gezeigte fällt weg. Wo keine Ebene passt
  // (Bildkarte, Bild kleiner als sein Feld), zeichnet es so oft neu, wie es nachkommt.
  let quelle = null;
  /** Das Bild des Entwurfs als Textur für die Ebene; einmal je Bild geladen. */
  function quelleLaden() {
    const p = entwurf().picture;
    const id = p ? (p.kind === 'blob' ? p.id : p.url) : null;
    if (!id || quelle?.id === id) return;
    quelle = { id, tex: null };
    const q = quelle;
    texturAusQuelle(p.kind === 'blob' ? p.blob : p.url, 1600).then((tex) => { q.tex = tex; }, (e) => printerr('anpassen: Ebene ' + e));
  }
  function ebene() {
    const e = entwurf();
    const id = e.picture ? (e.picture.kind === 'blob' ? e.picture.id : e.picture.url) : null;
    if (!quelle?.tex || quelle.id !== id || pictogramInstead(e, setup)) return null;
    const size = pictureSizeOf(e);
    const lage = size ? bildLage(e, setup, size) : null;
    return lage ? { ...lage, tex: quelle.tex } : null;
  }
  bild.gemalt = () => { if (messen && m) m.bilder++; };
  let wartet = 0, ruhe = 0, stand = 0, gezeigtNr = 0, naechste = null, gemeldet = false, laeuft = false, weg = false;
  function neu(schnell = false) {
    regler();
    quelleLaden();
    if (schnell) {
      const e = ebene();
      if (e) bild.setzeEbene(e); else anfordern();
      if (ruhe) GLib.source_remove(ruhe);
      ruhe = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => { ruhe = 0; anfordern(); return false; });
      return;
    }
    if (wartet) GLib.source_remove(wartet);
    wartet = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, () => { wartet = 0; anfordern(); return false; });
  }
  /** Nach dem Loslassen gleich scharf, ohne die Ruhe abzuwarten. */
  function scharf() {
    if (!ruhe) return;
    GLib.source_remove(ruhe); ruhe = 0;
    anfordern();
  }
  function anfordern() {
    naechste = ++stand;
    if (!laeuft) void zeichnen();
  }
  // Ecken der Vorschau in mm (wie inForm).
  const formMm = (wmm, hmm) => (label.shape === 'round' ? Math.min(wmm, hmm) / 2 : ((label.cornerRadiusMm ?? 0) * Math.min(wmm, hmm)) / Math.max(1, Math.min(label.widthMm, label.heightMm)));
  async function zeichnen() {
    laeuft = true;
    try {
      while (naechste && !weg) {
        const nr = naechste;
        naechste = null;
        const t0 = GLib.get_monotonic_time();
        try {
          const e = entwurf();
          const c = await alsVorschau(() => renderPreview(e, setup, VORSCHAU_K));
          const neuer = nr > gezeigtNr && !weg;
          messRender(t0, neuer);
          if (!neuer) continue;
          gezeigtNr = nr;
          const wmm = c.width / VORSCHAU_K, hmm = c.height / VORSCHAU_K;
          bild.zeige(inForm(c), { w: wmm, h: hmm }, formMm(wmm, hmm));
          // Der Sticker ist auf dem neuesten Stand: die Ebene darüber ist nicht mehr nötig.
          if (nr === stand) bild.setzeEbene(null);
          const size = e.picture && !pictogramInstead(e, setup) ? pictureSizeOf(e) : undefined;
          const dpi = size ? stickerDpi(e, setup, size) : undefined;
          unscharf.visible = dpi !== undefined && dpi < LOW_PRINT_DPI;
          if (unscharf.visible) unscharfText.label = unscharfHinweis(size, dpi, bildWechsel, (e.zoom ?? zoom0()) > 1);
        } catch (e) {
          printerr('anpassen: ' + e);
          // Einmal je Dialog sagen, statt still ein leeres Feld zu zeigen.
          if (!gemeldet) { gemeldet = true; fe.meldung(`Die Vorschau ließ sich nicht zeichnen: ${e?.message ?? e}`, { fehler: true }); }
        }
      }
    } finally { laeuft = false; }
  }
  // Neues Cover im Coverdialog: die Vorschau folgt.
  const aus = effect(() => { void stickerItems.value; neu(); });
  void measurePictures([item]).then(() => { zeiger(); neu(); }, () => undefined);
  beimWeg(d, () => {
    aus(); weg = true; naechste = null;
    for (const q of [wartet, ruhe, messRuhe]) if (q) GLib.source_remove(q);
    wartet = ruhe = messRuhe = 0;
  });
  d.set_child(tv);
  d.present(fe.win);
  return d;
}
