// „Sticker drucken“ mit GTK: links die Fragen (welche, wie, welches Papier), rechts der Bogen.
// Gezeichnet wird mit der Sticker-Logik von 0.7.4 (features/stickers), auf der Leinwand (leinwand.ts).
// @ts-nocheck
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import GObject from 'gi://GObject';
import Gdk from 'gi://Gdk?version=4.0';
import { batch, effect } from '@preact/signals';
import { canvasesLost } from '../../src/ui/repaint';
import GdkPixbuf from 'gi://GdkPixbuf';
import { catalog, plat, selection, coverUrlFor } from '../../src/app/state';
import { cardItems, extraSelection, isSelected, selectAll, setSelected } from '../../src/features/cards/items';
import { IMAGE_EXTENSIONS, addLooseStickers, looseIdOf, removeFromSheet, imageBlobOf, isWordSticker, looseStickers, measurePictures, pictureSizes, removeLooseSticker, setLooseSelected, stickerFromCard, stickerItems } from '../../src/features/stickers/content';
import { coverlessOnCard } from '../../src/features/stickers/coverless';
import { calibration, changedDesign, design, designFor, loadLogoImage, logoImage, ownTemplate, printOptions, printSetup, setLogoImage, setMargin, template, updateDesign, updatePrint, usedSlots } from '../../src/features/stickers/design';
import { backMode } from '../../src/features/stickers/backside';
import { settings } from '../../src/app/state';
import { compactLogoFits, isCompact } from '../../src/core/stickers/layout';
import { sniffImageType } from '../../src/core/stickers/image';
import { marginChoices } from '../../src/core/stickers/margin';
import { druckerEinrichten } from './ausrichten';
import { printerLine } from '../../src/features/stickers/PrinterSetupDialog';
import { stickerAnpassen } from './stickeranpassen';
import { eigeneGroesseDialog } from './eigenegroesse';
import { wortkarteDialog } from './wortkarte';
import { restoreLooseStickers } from '../../src/features/stickers/looseStore';
import { findPaperByCode } from '../../src/core/stickers/packcodes';
import { getTemplate } from '../../src/core/stickers/templates';
import { FONT_CHOICES, loadAllTitleFaces } from '../../src/features/stickers/fonts';
import { buildPdf, buildPhotoSheets, buildZip, finishedPreview, printsBlurry, renderKey, renderPreview } from '../../src/features/stickers/pipeline';
import { placeSticker, placement, printPins, resetPlacement, stickerPins } from '../../src/features/stickers/placement';
import { blockedSlots, movedOf, pinsOf, stepSpot } from '../../src/core/stickers/placement';
import { fitKey } from '../../src/core/stickers/fitcheck';
import { activePrinter } from '../../src/features/stickers/printers';
import { loadPrinted, markPrinted, neverPrinted, printedRecord } from '../../src/features/stickers/printedStore';
import { chosenLine, firstField, withFirstField, paperName, sheetLine } from '../../src/features/stickers/summary';
import { BUILTIN_TEMPLATES } from '../../src/core/stickers/templates';
import { slotRects, slotsPerSheet } from '../../src/core/stickers/slots';
import { Leinwand, alsVorschau, fuerDruck, textur, texturAusPixbuf } from './leinwand';
import { druckDialog, druckerVorladen } from './druck';
import { spezialkarteDialog } from './spezialkarten';
import { alleCoverDialog, coverDialog } from './fachdialoge';
import { startkarte } from './startkarte';
import { SAMPLE, cardSample } from '../../src/features/stickers/StickerPage';

const LOOKS = [
  { id: 'tape', name: 'Kassette' },
  { id: 'blur', name: 'Klassisch' },
  { id: 'bild', name: 'Bildkarte' },
  { id: 'full', name: 'Vollbild' },
];
/**
 * Vorschau in fester Höhe: ein hochkant stehender Sticker wird schmaler statt die Reihe höher zu machen
 * (Frank 01.12.2026: „Das mit dem Hochkant macht doch auch alles kaputt hier am Design“).
 */
async function gleichHoch(f: (k: number) => Promise<any>) {
  const c = await alsVorschau(() => f(6));
  return c.height > c.width ? alsVorschau(() => f((6 * c.width) / c.height)) : c;
}
/** Ein Regler 0..1 für Klassisch, die Mitte wie gemacht; beim Ziehen erst nach einer kurzen Pause neu zeichnen. */
function regler(title: string, key: 'blurAmount' | 'blurLight') {
  const r = new Adw.ActionRow({ title });
  const s = new Gtk.Scale({ orientation: Gtk.Orientation.HORIZONTAL, hexpand: false, width_request: 220, valign: Gtk.Align.CENTER, draw_value: false, adjustment: new Gtk.Adjustment({ lower: 0, upper: 1, step_increment: 0.05, page_increment: 0.1, value: design.value[key] ?? 0.5 }) });
  s.add_mark(0.5, Gtk.PositionType.BOTTOM, null);
  s.update_property([Gtk.AccessibleProperty.LABEL], [title]);
  let warte = 0;
  s.connect('value-changed', () => {
    if (warte) GLib.source_remove(warte);
    warte = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 160, () => {
      warte = 0;
      const v = Math.round(s.get_value() * 100) / 100;
      if (v !== (design.value[key] ?? 0.5)) updateDesign({ [key]: v === 0.5 ? undefined : v });
      return GLib.SOURCE_REMOVE;
    });
  });
  r.add_suffix(s);
  r.auffrischen = () => { const v = design.value[key] ?? 0.5; if (!warte && Math.abs(s.get_value() - v) > 0.001) s.set_value(v); };
  return r;
}
/** Eine Auswahlzeile, die mit dem Zustand mitgeht: r.auffrischen() setzt sie auf den Wert. */
function wahl(title: string, liste: { value: any; label: string }[], get: () => any, set: (v: any) => void) {
  const r = new Adw.ComboRow({ title, model: Gtk.StringList.new(liste.map((o) => o.label)) });
  r.auffrischen = () => { const i = liste.findIndex((o) => o.value === get()); if (i >= 0 && r.selected !== i) r.selected = i; };
  r.auffrischen();
  r.connect('notify::selected', () => { const v = liste[r.selected]?.value; if (v !== undefined && v !== get()) set(v); });
  return r;
}
function schalter(title: string, get: () => boolean, set: (v: boolean) => void, subtitle?: string) {
  const r = new Adw.SwitchRow({ title, subtitle: subtitle ?? '', active: get() });
  r.auffrischen = () => { if (r.active !== get()) r.active = get(); };
  r.connect('notify::active', () => { if (r.active !== get()) set(r.active); });
  return r;
}
const kompakt = (t) => isCompact({ widthMm: t.label.widthMm, heightMm: t.label.heightMm, bleedMm: 0, safeMm: 0, shape: t.label.shape });
const nr2 = (n: number) => String(n).padStart(2, '0');
const fehlerText = (e: any) => (e?.message ?? String(e));

/** Was ein Sticker ohne Cover zeigt, je Stil (Audit 0.5.4, S4); bei gemischten Stilen nur das Gemeinsame. */
const OHNE_COVER = { tape: 'Ohne Cover: Titel groß statt Bild.', blur: 'Ohne Cover: Farbfläche mit Nummer und Titel.', full: 'Ohne Cover: Farbfläche mit Nummer und Titel.', bild: 'Ohne Cover: Farbfläche mit Symbol und Titel.' };
function ohneCoverText(stile: string[]): string {
  const texte = new Set((stile.length ? stile : [design.value.style]).map((st) => OHNE_COVER[st] ?? 'Ohne Cover: Farbfläche statt Bild.'));
  return texte.size === 1 ? [...texte][0] : 'Ohne Cover: Farbfläche statt Bild.';
}

function fileBase(name: string | undefined, t): string {
  const box = (name ?? 'TonUINO').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  return `Sticker ${box} (${t.name.replace(/\s*\(.*\)$/, '').replace(/[\\/:*?"<>|]+/g, ' ')})`;
}

// „Sitzt es?“ nur beim ersten Druck je Drucker und Papier (wie FitCheckDialog.tsx in 0.7.4, gleicher Speicher).
const SITZT_KEY = 'tonuino-studio:sitzt-es';
function gefragt(): Set<string> {
  try { const r = JSON.parse(localStorage.getItem(SITZT_KEY) ?? '[]'); return new Set(Array.isArray(r) ? r.filter((x) => typeof x === 'string') : []); }
  catch { return new Set(); }
}
function merkeGefragt(drucker: string, papier: string) {
  const g = gefragt(); g.add(fitKey(drucker, papier));
  try { localStorage.setItem(SITZT_KEY, JSON.stringify([...g])); } catch { /* nächstes Mal wieder */ }
}

// Pfeiltasten auf dem Bogen (wie sheetMove.ts in 0.7.4).
const SCHRITTE = { Left: 'left', Right: 'right', Up: 'up', Down: 'down', KP_Left: 'left', KP_Right: 'right', KP_Up: 'up', KP_Down: 'down', Page_Up: 'prevSheet', Page_Down: 'nextSheet' };

let bogenCss = null;
function bogenStil() {
  if (bogenCss) return;
  bogenCss = new Gtk.CssProvider();
  bogenCss.load_from_string('.fokus-feld { border: 2px solid @accent_color; border-radius: 6px; } .fokus-feld.gehalten { border-width: 4px; background-color: alpha(@accent_bg_color, 0.12); }');
  Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), bogenCss, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
}

/** Ein Bild klein gelesen (Kantenlänge px), als Textur; null, wenn es sich nicht lesen lässt. */
function kleinesBild(bytes: Uint8Array, px: number) {
  const l = new GdkPixbuf.PixbufLoader();
  l.connect('size-prepared', (_l, w, h) => { const k = px / Math.max(w, h); if (k < 1) l.set_size(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); });
  l.write_bytes(new GLib.Bytes(bytes));
  l.close();
  const pb = l.get_pixbuf();
  return pb ? texturAusPixbuf(pb) : null;
}


/**
 * Felder als abgezogen markieren (oder wieder frei), ohne dass die Sticker nachrutschen (Frank 14.11.: „Alle bleiben,
 * nur einer weicht“): jeder bleibt auf seinem Feld, nur ein Sticker auf einem jetzt abgezogenen Feld geht aufs nächste freie.
 */
function abgezogenSetzen(neu: number[]) {
  const t = template.value, n = slotsPerSheet(t);
  const items = stickerItems.value, jetzt = placement.value.spots;
  if (!n || !items.length || t.output === 'images' || jetzt.length < items.length) { usedSlots.value = neu; return; }
  const gesperrt = blockedSlots(n, neu);
  const zu = (sp) => sp.sheet === 0 && gesperrt.has(sp.slot);
  const belegt = new Set(jetzt.filter((sp) => !zu(sp)).map((sp) => sp.sheet * n + sp.slot));
  const spots = jetzt.map((sp) => {
    if (!zu(sp)) return sp;
    let i = 0;
    while (belegt.has(i) || (i < n && gesperrt.has(i))) i++;
    belegt.add(i);
    return { sheet: Math.floor(i / n), slot: i % n };
  });
  const keys = items.map((x) => x.key);
  batch(() => { usedSlots.value = neu; stickerPins.value = movedOf(pinsOf(keys, spots), n, neu); });
}

export class StickerSeite {
  f: any;
  split: Adw.NavigationSplitView;
  blatt = 0;
  laeuft = false;
  zeichnung = 0;
  vorgewaehlt = new Set<string>();
  aufgeklapptFuer = '';
  /** Der Bogen ist noch nicht gezeichnet, weil die Seite nicht zu sehen war (Audit 0.4.5, T8). */
  bogenFehlt = true;
  bogenSchluessel = '';
  /** Kleine Cover der Auswahlliste, nach Bild-Adresse. */
  kleineCover = new Map<string, any>();

  constructor(f) {
    this.f = f;
    this.split = new Adw.NavigationSplitView({ min_sidebar_width: 340, max_sidebar_width: 420, sidebar_width_fraction: 0.32 });
    this.split.set_sidebar(new Adw.NavigationPage({ child: this.fragen(), title: 'Sticker drucken' }));
    this.split.set_content(new Adw.NavigationPage({ child: this.bogenSeite(), title: 'Blatt' }));
    void loadLogoImage(); void loadAllTitleFaces(); void loadPrinted(); void restoreLooseStickers();
    // Mehrere Änderungen auf einmal: ein Durchgang im Leerlauf.
    const spaeter = (name: string, fn: () => void) => {
      if (this[name]) return;
      this[name] = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { this[name] = 0; fn(); return GLib.SOURCE_REMOVE; });
    };
    effect(() => {
      // Alles, was den Bogen ändert.
      stickerItems.value; design.value; template.value; usedSlots.value; placement.value; logoImage.value; printOptions.value;
      spaeter('_bogenWarten', () => { void this.auffrischen(); void this.stilVorschau(); void measurePictures(stickerItems.peek()).catch(() => undefined); });
    });
    effect(() => {
      design.value; template.value; printOptions.value; printSetup.value; settings.value; logoImage.value; calibration.value;
      spaeter('_optionenWarten', () => this.optionen());
    });
    effect(() => {
      // Auch die Auswahl selbst: „Alle“ und „Keine“ ändern die Häkchen sofort (Audit 0.4.5, A4).
      cardItems.value; looseStickers.value; printedRecord.value; selection.value; extraSelection.value;
      // „Bild zu klein“ hängt an Bildgröße, Stil, Papier und Rand.
      pictureSizes.value; design.value; template.value; printOptions.value; logoImage.value;
      spaeter('_listeWarten', () => { this.vorwaehlen(); this.liste(); });
    });
    // Gezeichnet wird erst, wenn die Seite zu sehen ist.
    f.stack?.connect('notify::visible-child-name', () => {
      if (this.sichtbar()) { if (this._freigeben) GLib.source_remove(this._freigeben); this._freigeben = 0; if (this.bogenFehlt) void this.auffrischen(); return; }
      // Seite verlassen: nach einer Weile Bogen und gezeichnete Sticker freigeben (Audit R2, Sticker 5).
      if (!this._freigeben) this._freigeben = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT_IDLE, 20, () => { this._freigeben = 0; this.freigeben(); return GLib.SOURCE_REMOVE; });
    });
  }

  sichtbar() { return !this.f.stack || this.f.stack.visible_child_name === 'sticker'; }

  /** Bogen und gezeichnete Sticker loslassen; beim nächsten Besuch wird neu gezeichnet. */
  freigeben() {
    if (this.sichtbar() || this.laeuft) return;
    this.zeichnung++;
    this.bild.set_paintable(null);
    this.bogenSchluessel = ''; this.bogenFehlt = true;
    this.stickerLoslassen();
  }

  /**
   * Die gezeichneten Sticker vergessen und ihre Pixel gleich freigeben: Cairo-Flächen warten sonst auf den GC,
   * der ihre Größe nicht kennt (Audit R2, Sticker 5).
   */
  stickerLoslassen() {
    canvasesLost();
    for (const c of this.gezeichnet?.keys() ?? []) { try { c.freigeben?.(); } catch { /* schon frei */ } }
    this.gezeichnet = new Map();
  }

  // ---------- links: die Fragen ----------
  fragen() {
    const seite = new Adw.PreferencesPage();

    this.welche = new Adw.PreferencesGroup({ title: 'Welche?' });
    const knoepfe = new Gtk.Box({ spacing: 6, valign: Gtk.Align.CENTER });
    const alle = new Gtk.Button({ label: 'Alle', css_classes: ['flat'] });
    alle.connect('clicked', () => { selectAll(cardItems.value, true); setLooseSelected(true); });
    const keine = new Gtk.Button({ label: 'Keine', css_classes: ['flat'] });
    keine.connect('clicked', () => { selectAll(cardItems.value, false); setLooseSelected(false); });
    // Nur die Ordner, die hier noch nie einen Sticker hatten (wie „Noch nie gedruckt“ in 0.7.4).
    this.neue = new Gtk.Button({ label: 'Neue', css_classes: ['flat'], visible: false, tooltip_text: 'Noch nie gedruckt' });
    this.neue.connect('clicked', () => { const n = this.frisch ?? []; selectAll(cardItems.value, false); selectAll(n, true); setLooseSelected(false); });
    knoepfe.append(this.neue); knoepfe.append(alle); knoepfe.append(keine);
    this.alleKnopf = alle; this.keineKnopf = keine;
    this.welche.set_header_suffix(knoepfe);
    this.auswahl = new Adw.ExpanderRow({ title: 'Ordner' });
    // Die Liste hat ihre eigene Höhe und rollt selbst: aufgeklappt schiebt sie „Aussehen“ und „Papier“ nicht weg.
    this.listeBox = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'], margin_start: 8, margin_end: 8, margin_top: 8, margin_bottom: 8 });
    const rollen = new Gtk.ScrolledWindow({ child: this.listeBox, hscrollbar_policy: Gtk.PolicyType.NEVER, propagate_natural_height: true, max_content_height: 264 });
    this.listeRollen = rollen;
    // Am Ende der Liste rollt das Mausrad die Seite weiter (Regel 6; Audit R1, Layout 3).
    const rad = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL });
    rad.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
    rad.connect('scroll', (_c, _dx, dy) => {
      const a = rollen.vadjustment;
      const amEnde = dy > 0 ? a.value >= a.upper - a.page_size - 0.5 : dy < 0 ? a.value <= a.lower + 0.5 : false;
      if (!amEnde) return false;
      let aussen = rollen.get_parent();
      while (aussen && !(aussen instanceof Gtk.ScrolledWindow)) aussen = aussen.get_parent();
      if (!aussen) return false;
      const b = aussen.vadjustment;
      // Schritt wie GTK beim Mausrad: Seitenhöhe hoch 2/3.
      const schritt = Math.pow(b.page_size, 2 / 3) * dy;
      b.value = Math.max(b.lower, Math.min(b.upper - b.page_size, b.value + schritt));
      return true;
    });
    rollen.add_controller(rad);
    // Suchen in der Liste (Frank 15.11.: „Bei dem links oben wär ne Suchfunktion auch schön“), bei 55 Ordnern.
    const suche = new Gtk.SearchEntry({ placeholder_text: 'Suchen', margin_start: 8, margin_end: 8, margin_top: 8 });
    const klein = (t) => String(t ?? '').toLocaleLowerCase('de');
    this.listeBox.set_filter_func((z) => { const q = klein(suche.text).trim(); return !q || klein(`${z.title ?? ''} ${z.subtitle ?? ''}`).includes(q); });
    suche.connect('search-changed', () => { this.listeBox.invalidate_filter(); this.listeBox.queue_resize(); rollen.queue_resize(); });
    const sucheBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    sucheBox.append(suche); sucheBox.append(rollen);
    this.auswahl.add_row(sucheBox);
    const huelle = sucheBox.get_parent();
    if (huelle instanceof Gtk.ListBoxRow) { huelle.activatable = false; huelle.selectable = false; }
    this.auswahl.connect('notify::expanded', () => { if (this.auswahl.expanded) void this.coverLaden(); });
    this.welche.add(this.auswahl);
    // Die vier Wege, etwas dazuzunehmen, unter einer Zeile (aufgeräumt wie die Web-Version, Frank 14.11.).
    const dazu = new Adw.ExpanderRow({ title: 'Mehr hinzufügen …' });
    dazu.add_prefix(new Gtk.Image({ icon_name: 'list-add-symbolic' }));
    this.welche.add(dazu);
    const bilder = new Adw.ActionRow({ title: 'Eigene Bilder …', activatable: true });
    bilder.add_prefix(new Gtk.Image({ icon_name: 'list-add-symbolic' }));
    bilder.connect('activated', () => this.eigeneBilder());
    dazu.add_row(bilder);
    // Cover suchen auch ohne SD-Karte: das Bild kommt als eigener Sticker dazu (Frank 13.11.).
    const suchen = new Adw.ActionRow({ title: 'Cover suchen …', activatable: true });
    suchen.add_prefix(new Gtk.Image({ icon_name: 'list-add-symbolic' }));
    suchen.connect('activated', () => this.coverSuchen());
    dazu.add_row(suchen);
    const worte = new Adw.ActionRow({ title: 'Wort + Piktogramm …', activatable: true });
    worte.add_prefix(new Gtk.Image({ icon_name: 'list-add-symbolic' }));
    worte.connect('activated', () => wortkarteDialog(this.f));
    dazu.add_row(worte);
    const spezial = new Adw.ActionRow({ title: 'Spezialkarte …', activatable: true });
    spezial.add_prefix(new Gtk.Image({ icon_name: 'list-add-symbolic' }));
    spezial.connect('activated', () => spezialkarteDialog(this.f));
    dazu.add_row(spezial);
    seite.add(this.welche);

    const aussehen = new Adw.PreferencesGroup({ title: 'Aussehen' });
    this.aussehenGruppe = aussehen;
    // Klassisch zeigt erst einmal keinen Text links und rechts (Frank 14.11.); ein früher gemerkter Titel für Klassisch gilt einmal nicht mehr.
    try {
      if (!localStorage.getItem('dudelo-klassisch-ohne-text')) {
        localStorage.setItem('dudelo-klassisch-ohne-text', '1');
        const d0 = design.value;
        if (d0.titleByStyle?.blur || (d0.style === 'blur' && d0.showTitle)) updateDesign({ titleByStyle: { ...d0.titleByStyle, blur: false }, ...(d0.style === 'blur' ? { showTitle: false } : {}) });
      }
    } catch { /* ohne Speicher bleibt es, wie es ist */ }
    // Vollbild zeigt nur das Cover, wie im Forum (Frank 18.11.2026); ein früher gemerkter Titel für Vollbild gilt einmal nicht mehr.
    try {
      if (!localStorage.getItem('dudelino-vollbild-ohne-text')) {
        localStorage.setItem('dudelino-vollbild-ohne-text', '1');
        const d0 = design.value;
        if (d0.titleByStyle?.full || (d0.style === 'full' && d0.showTitle)) updateDesign({ titleByStyle: { ...d0.titleByStyle, full: false }, ...(d0.style === 'full' ? { showTitle: false } : {}) });
      }
    } catch { /* ohne Speicher bleibt es, wie es ist */ }
    // Stil als vier Vorschaubilder statt Aufklappliste, wie in der Web-Version (Frank 14.11.: „viel besser“).
    this.stile = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.SINGLE, min_children_per_line: 4, max_children_per_line: 4, homogeneous: true, column_spacing: 4, row_spacing: 4, margin_top: 8, margin_bottom: 8, margin_start: 6, margin_end: 6 });
    this.stile.update_property([Gtk.AccessibleProperty.LABEL], ['Stil']);
    this.stilBilder = [];
    for (const l of LOOKS) {
      const b = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, margin_top: 6, margin_bottom: 6 });
      const bild = new Gtk.Picture({ content_fit: Gtk.ContentFit.CONTAIN, can_shrink: true, height_request: 48 });
      b.append(bild); b.append(new Gtk.Label({ label: l.name, css_classes: ['caption'] }));
      this.stilBilder.push(bild);
      this.stile.append(b);
    }
    const stilWahl = () => { const k = this.stile.get_selected_children()[0]; return k ? k.get_index() : -1; };
    this.stile.connect('selected-children-changed', () => { const id = LOOKS[stilWahl()]?.id; if (id && id !== design.value.style) updateDesign({ style: id }); });
    this.stilZeigen = (li: number) => { if (li >= 0 && stilWahl() !== li) this.stile.select_child(this.stile.get_child_at_index(li)); };
    this.stilZeigen(Math.max(0, LOOKS.findIndex((l) => l.id === design.value.style)));
    const stilZeile = new Adw.PreferencesRow({ activatable: false, selectable: false, child: this.stile });
    aussehen.add(stilZeile);
    // Klassisch ist immer verwaschen; Unschärfe und Helligkeit lassen sich feinjustieren (Frank 01.12.2026).
    this.unschaerfe = regler('Unschärfe', 'blurAmount');
    this.helligkeit = regler('Helligkeit', 'blurLight');
    aussehen.add(this.unschaerfe); aussehen.add(this.helligkeit);
    // Nur noch Rund, Detektiv und Buch (Fable 17.11.); eine früher gewählte andere Schrift wird Rund.
    if (!FONT_CHOICES.some((f) => f.id === design.value.font)) updateDesign({ font: 'round' });
    this.schrift = new Adw.ComboRow({ title: 'Schrift', model: Gtk.StringList.new(FONT_CHOICES.map((s) => s.name)) });
    this.schrift.selected = Math.max(0, FONT_CHOICES.findIndex((s) => s.id === design.value.font));
    this.schrift.connect('notify::selected', () => { const id = FONT_CHOICES[this.schrift.selected]?.id; if (id && id !== design.value.font) updateDesign({ font: id }); });
    aussehen.add(this.schrift);
    const d = () => design.value;
    this.format = wahl('Format', [{ value: 'landscape', label: 'Quer' }, { value: 'portrait', label: 'Hochkant' }, { value: 'auto', label: 'Wie das Bild' }], () => d().orientation, (v) => updateDesign({ orientation: v }));
    this.ganz = wahl('Bild', [{ value: false, label: 'Zugeschnitten' }, { value: true, label: 'Ganz gezeigt' }], () => d().wholePicture, (v) => updateDesign({ wholePicture: v }));
    // Bildkarte: das Cover auf weißem Papier oder auf seiner Farbe (Frank 01.12.2026).
    this.papierGrund = wahl('Hintergrund', [{ value: 'paper', label: 'Weiß' }, { value: 'cover', label: 'Coverfarbe' }], () => d().cardGround ?? 'paper', (v) => updateDesign({ cardGround: v }));
    this.dunkel = wahl('Titel auf dem Bild', [{ value: false, label: 'Farbbalken' }, { value: true, label: 'Bild abgedunkelt' }], () => d().darken, (v) => updateDesign({ darken: v }));
    seite.add(aussehen);

    this.titel = schalter('Titel', () => d().showTitle, (v) => updateDesign({ showTitle: v }));
    this.nummer = schalter('Nummer', () => d().showNumber, (v) => updateDesign({ showNumber: v }));
    this.dauer = schalter('Dauer', () => d().showLength !== false, (v) => updateDesign({ showLength: v }));
    // Kassette ohne Streifen mit Reihe und Nummer: nur Cover und Titelfeld (Frank 18.11.2026).
    this.streifen = schalter('Seitenstreifen', () => d().showSpine !== false, (v) => updateDesign({ showSpine: v }));
    this.logo = wahl('Logo', [{ value: 'none', label: 'Ohne' }, { value: 'tonuino', label: 'TonUINO' }, { value: 'text', label: 'Schriftzug' }, { value: 'image', label: 'Eigenes Bild' }], () => d().logo,
      (v) => (v === 'image' && !logoImage.value ? void this.logoLaden() : updateDesign({ logo: v })));
    this.logoText = new Adw.EntryRow({ title: 'Schriftzug', text: d().logoText ?? '' });
    this.logoText.connect('changed', () => { const t = this.logoText.text.slice(0, 24); if (t !== d().logoText) updateDesign({ logoText: t }); });
    this.logoBild = new Adw.ActionRow({ title: 'Logo-Bild', use_markup: false });
    const anderes = new Gtk.Button({ label: 'Anderes Bild', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
    anderes.connect('clicked', () => void this.logoLaden());
    const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', tooltip_text: 'Entfernen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
    weg.connect('clicked', () => { void setLogoImage(null); updateDesign({ logo: 'none' }); });
    this.logoBild.add_suffix(anderes); this.logoBild.add_suffix(weg);
    this.einfaerben = schalter('Logo einfärben', () => d().logoTint, (v) => updateDesign({ logoTint: v }));

    const papier = new Adw.PreferencesGroup({ title: 'Papier' });
    this.papier = new Adw.ComboRow({ title: 'Stickerpapier' });
    // Im Aufklappmenü die ganzen Namen, umbrochen statt abgeschnitten (Audit R2, Sticker 9).
    const papierFabrik = new Gtk.SignalListItemFactory();
    papierFabrik.connect('setup', (_f, li) => {
      const b = new Gtk.Box({ spacing: 6 });
      b.append(new Gtk.Label({ xalign: 0, wrap: true, max_width_chars: 34, width_chars: 20, hexpand: true }));
      b.append(new Gtk.Image({ icon_name: 'object-select-symbolic' }));
      li.set_child(b);
    });
    // Der Haken folgt der Wahl, nicht nur beim ersten Aufklappen (Audit R3, Sticker 6).
    const gebunden = new Set<any>();
    const haken = (li) => { const h = li.child?.get_first_child()?.get_next_sibling(); if (h) h.opacity = li.position === this.papier.selected ? 1 : 0; };
    papierFabrik.connect('bind', (_f, li) => {
      const l = li.child.get_first_child();
      l.label = li.item?.string ?? '';
      gebunden.add(li); haken(li);
    });
    papierFabrik.connect('unbind', (_f, li) => { gebunden.delete(li); });
    this.papier.list_factory = papierFabrik;
    this.papierListe = [];
    this.papierListeNeu();
    this.papier.connect('notify::selected', () => {
      for (const li of gebunden) haken(li);
      // Beim Tauschen der Liste springt die Wahl kurz auf 0: das ist keine Wahl (Klicktest 17.11.: eigene Größe wurde zu HERMA).
      if (this.papierBau) return;
      const t = this.papierListe[this.papier.selected];
      if (!t || t.id === template.value.id) return;
      updatePrint({ templateId: t.id }); this.blatt = 0;
      // Das Ergebnis „Ist schon gewählt“ stimmt nach einer anderen Wahl nicht mehr (Klicktest 17.11.).
      if (this.code?.text.trim()) this.codeSuchen();
    });
    papier.add(this.papier);
    // „Nummer auf der Packung“ (wie PaperCodeSearch in 0.7.4).
    this.code = new Adw.EntryRow({ title: 'Nummer auf der Packung' });
    this.codeTreffer = new Adw.ActionRow({ visible: false, use_markup: false, subtitle_lines: 0 });
    this.codeKnopf = new Gtk.Button({ valign: Gtk.Align.CENTER });
    this.codeTreffer.add_suffix(this.codeKnopf);
    this.codeKnopf.connect('clicked', () => this.codeAktion?.());
    this.code.connect('changed', () => this.codeSuchen());
    this.eigene = new Adw.ActionRow({ title: 'Eigene Größe …', activatable: true });
    this.eigene.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    this.eigene.connect('activated', () => eigeneGroesseDialog(this.f));
    this.erstes = new Adw.SpinRow({ title: 'Erstes freies Feld', subtitle: 'Auf einem angefangenen Blatt', adjustment: new Gtk.Adjustment({ lower: 1, upper: 10, step_increment: 1, value: 1 }) });
    this.erstes.connect('notify::value', () => {
      const n = Math.round(this.erstes.value) - 1;
      // Einzeln als abgezogen markierte Felder hinter dem ersten freien bleiben (Audit R2, Sticker 6).
      if (n !== firstField(usedSlots.value, slotsPerSheet(template.value)) - 1) abgezogenSetzen(withFirstField(usedSlots.value, n + 1));
    });
    papier.add(this.erstes);
    this.marken = schalter('Schnittmarken', () => { const p = printOptions.value; return p.cutMarks || p.cutLines; }, (v) => updatePrint({ cutMarks: v }));
    this.randSchluessel = '';
    this.rand = new Adw.ComboRow({ title: 'Weißer Rand' });
    this.rand.connect('notify::selected', () => { const m = this.randListe?.[this.rand.selected]; if (m !== undefined && m !== printOptions.value.marginMm) setMargin(template.value.id, m); });
    this.rueck = wahl('Rückseite', [{ value: 'none', label: 'Keine' }, { value: 'list', label: 'Titelliste' }, { value: 'qr', label: 'QR-Code' }], () => printSetup.value.back ?? 'none', (v) => updatePrint({ back: v }));
    this.rueck.subtitle = 'Beidseitig drucken, an der langen Kante wenden';
    this.ausrichten = new Adw.ActionRow({ title: 'Drucker einrichten …', subtitle: '', activatable: true });
    this.ausrichten.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    this.ausrichten.connect('activated', () => druckerEinrichten(this.f));
    // Alles Weitere unter „Mehr“, wie in der Web-Version (Frank 14.11.).
    // Die Unterzeile nennt nur, was beim gewählten Papier drin ist (optionen(), Audit 0.5.5 S6).
    const mehr = (this.mehr = new Adw.ExpanderRow({ title: 'Mehr' }));
    for (const r of [this.ausrichten, this.code, this.codeTreffer, this.eigene, this.rand, this.marken, this.rueck]) mehr.add_row(r);
    // Was auf dem Sticker steht, bleibt sichtbar unter „Aussehen“ (Frank 15.11.: „zu viel wichtiges weggeklappt wie Titel und co“).
    for (const r of [this.format, this.papierGrund, this.ganz, this.dunkel, this.titel, this.nummer, this.dauer, this.streifen, this.logo, this.logoText, this.logoBild, this.einfaerben]) this.aussehenGruppe.add(r);
    papier.add(mehr);
    seite.add(papier);

    // Unten fest, bei jeder Fenstergröße zu sehen (Audit 0.4.5, C2.1): Drucken und Speichern.
    const fuss = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 10 });
    this.druckKnopf = new Gtk.Button({ label: 'Drucken', css_classes: ['pill', 'suggested-action'], hexpand: true });
    // Sofort sichtbar, dass es losgeht, bis der Druckdialog da ist (Frank 14.11.: „man denkt, es geht nicht“).
    const druckBereit = new Gtk.Box({ spacing: 8, halign: Gtk.Align.CENTER });
    druckBereit.append(new Gtk.Spinner({ spinning: true })); druckBereit.append(new Gtk.Label({ label: 'Wird vorbereitet …' }));
    this.druckKnopf.connect('clicked', () => this.erstCover(true, () => {
      if (this.druckKnopf.child === druckBereit) return;
      this.druckKnopf.child = druckBereit;
      const fertig = () => { this.druckKnopf.label = 'Drucken'; };
      // Zwei Bilder Zeit, damit der Kreisel erscheint, bevor gearbeitet wird.
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => { Promise.resolve(this.drucken()).then(fertig, fertig); return GLib.SOURCE_REMOVE; });
    }));
    this.druckKnopf.connect('map', () => druckerVorladen());
    this.speicherKnopf = new Gtk.Button({ label: 'Als PDF speichern', css_classes: ['pill'], hexpand: true });
    this.speicherKnopf.connect('clicked', () => this.erstCover(false, () => this.speichern()));
    this.fortschritt = new Gtk.ProgressBar({ visible: false, show_text: true });
    // Auf dem Handy steht der Bogen nicht daneben: ein Knopf zeigt ihn.
    this.ansehen = new Gtk.Button({ label: 'Blatt ansehen', css_classes: ['pill', 'flat'] });
    this.ansehen.connect('clicked', () => { this.split.show_content = true; });
    this.split.bind_property('collapsed', this.ansehen, 'visible', 2 /* SYNC_CREATE */);
    const reihe = new Gtk.Box({ spacing: 8 });
    reihe.append(this.speicherKnopf); reihe.append(this.druckKnopf);
    fuss.append(this.fortschritt); fuss.append(this.ansehen); fuss.append(reihe);
    const tv = new Adw.ToolbarView({ content: seite });
    tv.add_bottom_bar(fuss);
    // Die Seite rollt in einem ScrolledWindow der PreferencesPage: seine Höhe bestimmt, wie hoch die Ordnerliste sein darf.
    const finde = (w) => { for (let c = w.get_first_child(); c; c = c.get_next_sibling()) { if (c instanceof Gtk.ScrolledWindow) return c; const t = finde(c); if (t) return t; } return null; };
    this.seitenRollen = finde(seite);
    const neuMessen = () => {
      if (this._hoeheWarten) return;
      this._hoeheWarten = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { this._hoeheWarten = 0; this.listeHoehe(); return GLib.SOURCE_REMOVE; });
    };
    this.seitenRollen?.vadjustment.connect('notify::page-size', neuMessen);
    this.seitenRollen?.vadjustment.connect('notify::upper', neuMessen);
    this.auswahl.connect('notify::expanded', neuMessen);
    return tv;
  }

  /** Die Zeilen, die nur manchmal passen, und ihre Werte (wie „Mehr“ in 0.7.4). */
  optionen() {
    const d = design.value, t = template.value, pr = printOptions.value, klein = kompakt(t);
    for (const r of [this.format, this.papierGrund, this.ganz, this.dunkel, this.titel, this.nummer, this.dauer, this.streifen, this.logo, this.einfaerben, this.marken, this.rueck]) r.auffrischen();
    // Stil und Schrift können auch von anderswo kommen (z. B. „Auf Bildkarte stellen“, Audit R2, Sticker 1).
    const li = LOOKS.findIndex((l) => l.id === d.style), si = FONT_CHOICES.findIndex((x) => x.id === d.font);
    this.stilZeigen(li);
    void this.stilVorschau();
    this.unschaerfe.visible = this.helligkeit.visible = d.style === 'blur';
    this.unschaerfe.auffrischen(); this.helligkeit.auffrischen();
    this.papierGrund.visible = d.style === 'bild';
    if (si >= 0 && this.schrift.selected !== si) this.schrift.selected = si;
    this.format.visible = !klein;
    this.ganz.visible = d.style !== 'full' && d.style !== 'bild';
    // Vollbild has no colour band any more (Frank 17.11.2026: „Ganzes Bild, kein Band“): nothing to choose.
    this.dunkel.visible = false;
    this.titel.visible = !klein;
    // Runde und sehr kleine Sticker zeigen keine Dauer (Audit R2, Sticker 7).
    this.dauer.visible = !klein;
    this.streifen.visible = !klein && d.style === 'tape';
    // Die Dauer steht unter dem Titel: ohne Titel wirkt der Schalter nicht (Audit R3, Sticker 7).
    this.dauer.sensitive = d.showTitle;
    this.logo.subtitle = klein && d.logo !== 'none' && !compactLogoFits(t.label) ? 'Auf so kleinen Stickern ist kein Platz für ein Logo.' : '';
    this.logoText.visible = d.logo === 'text';
    if (this.logoText.visible && this.logoText.text !== d.logoText) this.logoText.text = d.logoText ?? '';
    this.logoBild.visible = d.logo === 'image' && !!logoImage.value;
    this.logoBild.subtitle = logoImage.value?.name ?? '';
    this.einfaerben.visible = d.logo === 'image';
    this.marken.visible = t.kind === 'cut-yourself' || t.kind === 'photo';
    this.marken.title = t.label.shape === 'round' ? 'Kreise zum Ausschneiden' : 'Schnittmarken';
    const raender = marginChoices(t.label);
    this.rand.visible = raender.length > 1;
    const key = t.id + raender.join();
    if (key !== this.randSchluessel) { this.randSchluessel = key; this.randListe = raender; this.rand.model = Gtk.StringList.new(raender.map((m) => (m ? `${m} mm` : 'Ohne'))); }
    const ri = raender.indexOf(pr.marginMm);
    if (ri >= 0 && this.rand.selected !== ri) this.rand.selected = ri;
    this.rueck.visible = !!settings.value.stickerBacks && t.output === 'pdf';
    this.ausrichten.visible = t.output === 'pdf' && slotsPerSheet(t) > 1;
    { const z = printerLine(); this.ausrichten.subtitle = z.charAt(0).toUpperCase() + z.slice(1); }
    const drin = [this.ausrichten.visible && 'Drucker einrichten', this.rand.visible && 'Rand', this.marken.visible && this.marken.title, this.rueck.visible && 'Rückseite'].filter(Boolean);
    if (this.mehr) this.mehr.subtitle = drin.length ? drin.join(', ') : 'Nummer auf der Packung, eigene Größe';
  }

  papierListeNeu() {
    const eigen = ownTemplate.value;
    const liste = [...BUILTIN_TEMPLATES, ...(eigen ? [eigen] : [])];
    const key = liste.map((t) => t.id + t.name).join();
    if (key !== this.papierSchluessel) {
      this.papierSchluessel = key; this.papierListe = liste;
      this.papierBau = true;
      try { this.papier.model = Gtk.StringList.new(liste.map((t) => (t === eigen ? (/^Eigene Größe/i.test(t.name) ? t.name : `Eigene Größe: ${t.name}`) : paperName(t)))); }
      finally { this.papierBau = false; }
    }
    const sel = this.papierListe.findIndex((x) => x.id === template.value.id);
    if (sel >= 0 && this.papier.selected !== sel) this.papier.selected = sel;
    if (this.eigene) this.eigene.title = eigen ? 'Eigene Größe ändern …' : 'Eigene Größe …';
  }

  codeSuchen() {
    const m = findPaperByCode(this.code.text);
    const gefunden = m.kind === 'found' ? getTemplate(m.templateId) : undefined;
    this.codeTreffer.visible = m.kind === 'known' || m.kind === 'unknown' || (m.kind === 'found' && !!gefunden);
    if (!this.codeTreffer.visible) return;
    if (gefunden) {
      const schon = template.value.id === gefunden.id;
      this.codeTreffer.title = `${m.entry.maker} ${m.entry.codes[0]}: ${m.entry.what}. ${schon ? `Ist schon gewählt: „${gefunden.name}“.` : `Passt: „${gefunden.name}“.`}`;
      this.codeKnopf.visible = !schon; this.codeKnopf.label = 'Nehmen';
      this.codeAktion = () => { updatePrint({ templateId: gefunden.id }); this.codeSuchen(); };
    } else {
      this.codeTreffer.title = m.kind === 'known' ? `${m.entry.maker} ${m.entry.codes[0]}: ${m.entry.what}. ${m.entry.note ?? ''}` : 'Nummer unbekannt.';
      this.codeKnopf.visible = true; this.codeKnopf.label = 'Eigene Größe';
      this.codeAktion = () => eigeneGroesseDialog(this.f);
    }
  }

  async logoLaden() {
    try {
      const [q] = await plat().pickFiles({ multiple: false, extensions: ['png', 'svg', 'jpg', 'jpeg', 'webp'] });
      if (!q) { this.logo.auffrischen(); return; }
      if (q.size > 5 * 1024 * 1024) throw new Error('Das Bild ist größer als 5 MB.');
      const data = await q.read(0, q.size);
      const type = q.name.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : sniffImageType(data);
      if (!type) throw new Error('Kein lesbares Bild (PNG, SVG, JPG).');
      await setLogoImage({ data, type, name: q.name });
      updateDesign({ logo: 'image' });
    } catch (e) { this.logo.auffrischen(); this.f.meldung(`Das Logo ließ sich nicht laden: ${fehlerText(e)}`, { fehler: true }); }
  }

  /** Beim ersten Mal: die Ordner, die noch nie einen Sticker hatten (wie 0.7.4). */
  vorwaehlen() {
    const id = catalog.value?.id, items = cardItems.value;
    if (!id || this.vorgewaehlt.has(id) || !items.length) return;
    this.vorgewaehlt.add(id);
    if (items.some(isSelected) || looseStickers.value.some((l) => !l.off)) return;
    const ordner = items.filter((i) => i.folder !== undefined);
    selectAll(neverPrinted(printedRecord.value, id, ordner) ?? ordner, true);
  }

  liste() {
    const items = cardItems.value, lose = looseStickers.value;
    const gewaehlt = items.filter(isSelected);
    const ordner = items.filter((i) => i.folder !== undefined);
    const frisch = neverPrinted(printedRecord.value, catalog.value?.id, ordner);
    const gOrdner = gewaehlt.filter((i) => i.folder !== undefined);
    const nurFrisch = !!frisch && frisch.length < ordner.length && gOrdner.length === frisch.length && gOrdner.every((c) => frisch.includes(c));
    const worte = lose.filter((l) => !l.off && isWordSticker(l)).length;
    this.welche.description = chosenLine({ folders: gOrdner.length, allFolders: ordner.length, fresh: nurFrisch, specials: gewaehlt.length - gOrdner.length, pictures: lose.filter((l) => !l.off).length - worte, words: worte });
    this.frisch = frisch;
    this.neue.visible = !!frisch?.length && frisch.length < ordner.length && !(nurFrisch && gewaehlt.length === gOrdner.length && lose.every((l) => l.off));
    // Die Zeilen nur dort neu, wo sich etwas geändert hat; sonst nur die Haken. Die übrigen Zeilen bleiben stehen,
    // damit die Liste nicht nach oben springt (z. B. nach „Entfernen“) und der nächste Klick das gemeinte Häkchen trifft.
    const schluessel = JSON.stringify([items.map((i) => [i.key, i.title, coverUrlFor(i.folder ?? -1) ?? '']), lose.map((l) => [l.id, l.title, l.url])]);
    if (schluessel !== this.listenSchluessel) {
      this.listenSchluessel = schluessel;
      const zeile = (k: string, sig: string, titel: string, untertitel: string, symbol: string, bildUrl: string | undefined, an: () => boolean, setzen: (v: boolean) => void, sticker: () => any, entfernen?: () => void) => {
        const haken = new Gtk.CheckButton({ valign: Gtk.Align.CENTER });
        const z = new Adw.ActionRow({ title: titel, subtitle: untertitel, activatable_widget: haken, use_markup: false });
        const bild = new Gtk.Image({ icon_name: symbol, pixel_size: 32, css_classes: ['dim-label'] });
        z.add_prefix(bild);
        z.add_prefix(haken);
        // Stift an jeder gewählten Zeile: „Sticker anpassen“ (wie 0.7.4, Audit 0.4.5 C2.7).
        // „Bild zu klein“ (wie StickerPage.tsx in 0.7.4): nur an gewählten Zeilen.
        const klein = new Gtk.Label({ label: 'Bild zu klein', valign: Gtk.Align.CENTER, visible: false, css_classes: ['warning', 'caption-heading'] });
        z.add_suffix(klein);
        const stift = new Gtk.Button({ icon_name: 'document-edit-symbolic', tooltip_text: 'Sticker anpassen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
        stift.connect('clicked', () => { const s = sticker(); if (s) this.anpassen(s); });
        z.add_suffix(stift);
        if (entfernen) {
          const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', tooltip_text: 'Entfernen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
          weg.connect('clicked', entfernen);
          z.add_suffix(weg);
        }
        haken.connect('toggled', () => { if (haken.active !== an()) setzen(haken.active); });
        return { k, sig, zeile: z, haken, stift, klein, an, bild, bildUrl, skey: k.startsWith('c:') ? k.slice(2) : k };
      };
      const soll: { k: string; sig: string; baue: () => any }[] = [];
      for (const it of items) {
        const finde = () => cardItems.value.find((c) => c.key === it.key) ?? it;
        const url = it.folder !== undefined ? coverUrlFor(it.folder) : undefined;
        const titel = it.folder !== undefined ? `${nr2(it.folder)}  ${it.title}` : it.title;
        const k = 'c:' + it.key, sig = JSON.stringify([titel, url ?? '']);
        soll.push({ k, sig, baue: () => zeile(k, sig, titel, it.folder !== undefined ? '' : 'Spezialkarte',
          it.folder !== undefined ? 'folder-music-symbolic' : 'starred-symbolic', url,
          () => isSelected(finde()), (v) => setSelected(finde(), v), () => stickerFromCard(finde())) });
      }
      for (const l of lose) {
        const k = 'l:' + l.id, sig = JSON.stringify([l.title, l.url, isWordSticker(l)]);
        soll.push({ k, sig, baue: () => zeile(k, sig, l.title || 'Eigenes Bild', isWordSticker(l) ? 'Wortkarte' : 'Eigenes Bild', 'image-x-generic-symbolic', l.url,
          () => !looseStickers.value.find((x) => x.id === l.id)?.off, (v) => setLooseSelected(v, l.id),
          () => stickerItems.value.find((x) => x.key === `l:${l.id}`), () => removeLooseSticker(l.id)) });
      }
      const alt = this.zeilen ?? [];
      const altNach = new Map(alt.map((z) => [z.k, z]));
      const bleibt = soll.filter((s) => altNach.get(s.k)?.sig === s.sig).map((s) => s.k);
      // Nur wiederverwenden, wenn die Reihenfolge gleich bleibt; sonst alles neu.
      const gleich = alt.map((z) => z.k).filter((k) => bleibt.includes(k)).join('\n') === bleibt.join('\n');
      const bleibtSet = new Set(gleich ? bleibt : []);
      const fokus = this.f.win?.get_focus?.();
      let fokusStelle = -1;
      for (const [i, z] of alt.entries()) {
        if (bleibtSet.has(z.k)) continue;
        if (fokus && (fokus === z.zeile || fokus.is_ancestor(z.zeile))) fokusStelle = i;
        this.listeBox.remove(z.zeile);
      }
      this.zeilen = [];
      for (const [i, s] of soll.entries()) {
        if (bleibtSet.has(s.k)) { this.zeilen.push(altNach.get(s.k)); continue; }
        const z = s.baue();
        this.listeBox.insert(z.zeile, i);
        this.zeilen.push(z);
      }
      // Stand der Fokus in einer entfernten Zeile: die Zeile an derselben Stelle bekommt ihn (statt der ersten der Liste).
      if (fokusStelle >= 0 && this.zeilen.length) this.zeilen[Math.min(fokusStelle, this.zeilen.length - 1)].haken.grab_focus();
      // So hoch wie die Zeilen, höchstens so hoch, dass die Stile darunter noch ganz zu sehen sind (listeHoehe).
      this.listeHoehe();
      const urls = new Set(this.zeilen.map((z) => z.bildUrl));
      for (const k of [...this.kleineCover.keys()]) if (!urls.has(k)) this.kleineCover.delete(k);
      if (this.auswahl.expanded) void this.coverLaden();
    }
    const setup = this.einrichtung();
    const unscharf = new Set(stickerItems.value.filter((i) => { try { return printsBlurry(i, setup); } catch { return false; } }).map((i) => i.key));
    for (const z of this.zeilen) {
      const an = z.an();
      if (z.haken.active !== an) z.haken.active = an;
      z.stift.visible = an;
      z.klein.visible = an && unscharf.has(z.skey);
    }
    // Nur nennen, was da ist (Audit R2, Sticker 10, N8).
    const teile = [ordner.length && 'Ordner', items.length > ordner.length && 'Karten', lose.length && 'Bilder'].filter(Boolean) as string[];
    this.auswahl.title = teile.length > 1 ? `${teile.slice(0, -1).join(', ')} und ${teile[teile.length - 1]}` : (teile[0] ?? 'Ordner');
    // Ohne SD-Karte und ohne eigene Bilder: keine leere Liste, kein „Alle“/„Keine“ (Audit R1, Eltern 5).
    const etwas = items.length + lose.length > 0;
    this.auswahl.visible = this.alleKnopf.visible = this.keineKnopf.visible = etwas;
    if (!etwas) this.auswahl.expanded = false;
    // Mit SD-Karte: die Liste beim ersten Mal aufgeklappt, bei den zuletzt hinzugefügten Ordnern (Frank 14.11.).
    const kid = catalog.value?.id;
    if (kid && ordner.length && this.aufgeklapptFuer !== kid) {
      this.aufgeklapptFuer = kid;
      this.auswahl.expanded = true;
      const neu = Object.entries(catalog.value?.folders ?? {}).reduce((b, [k, e]: [string, any]) => ((e?.addedAt ?? 0) > b.t ? { t: e.addedAt, nr: Number(k) } : b), { t: 0, nr: -1 });
      const z = neu.nr >= 0 ? this.zeilen.find((x) => x.k === `c:${ordner.find((o) => o.folder === neu.nr)?.key}`) : undefined;
      if (z) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
        const [ok, , y] = z.zeile.translate_coordinates(this.listeBox, 0, 0);
        const a = this.listeRollen.vadjustment;
        // Der neueste Ordner unten im sichtbaren Teil, die davor darüber.
        if (ok) a.value = Math.max(a.lower, Math.min(a.upper - a.page_size, y + z.zeile.get_height() - a.page_size + 8));
        return false;
      });
    }
  }

  /**
   * Höhe der Ordnerliste nach dem Platz im Fenster, nicht nach dem Bildschirm: höchstens 264 Pixel, und nur so hoch,
   * dass die Stile unter „Aussehen“ samt Namen ohne Rollen zu sehen sind; mindestens gut zwei Zeilen (Audit 0.5.4, S2).
   */
  listeHoehe() {
    const rollen = this.listeRollen, aussen = this.seitenRollen, n = this.zeilen?.length ?? 0;
    if (!rollen) return;
    const zeile = Math.max(40, this.zeilen?.[0]?.zeile.get_height() || 56);
    const voll = n * zeile + 16;
    let max = 264;
    const inhalt = aussen?.get_child();
    if (aussen && inhalt && this.stile.get_mapped() && rollen.get_mapped()) {
      const [ok, , y] = this.stile.translate_coordinates(inhalt, 0, 0);
      // Was über der Liste und unter ihr bis zum unteren Rand der Stil-Zeile steht, ohne die Liste selbst.
      if (ok) max = Math.floor(aussen.vadjustment.page_size - (y + this.stile.get_height() - rollen.get_height()) - 18);
    }
    max = Math.max(Math.min(2 * zeile + 24, voll), Math.min(264, max));
    if (Math.abs(rollen.max_content_height - max) > 1 || rollen.min_content_height !== Math.min(max, voll)) {
      // GTK will die kleinste Höhe nie über der größten: erst die kleinste senken.
      rollen.min_content_height = -1;
      rollen.max_content_height = max;
      rollen.min_content_height = Math.min(max, voll);
    }
  }

  /** Die kleinen Cover der Liste (Audit 0.4.5, D6): erst wenn sie aufgeklappt ist, eins nach dem anderen im Leerlauf. */
  async coverLaden() {
    if (this._coverLaeuft) return;
    this._coverLaeuft = true;
    const px = 32 * Math.max(1, this.f.win?.get_scale_factor?.() ?? 1);
    const ruhe = () => new Promise((r) => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { r(null); return GLib.SOURCE_REMOVE; }));
    try {
      for (let z; (z = (this.zeilen ?? []).find((x) => x.bildUrl && !x.bildGeladen));) {
        z.bildGeladen = true;
        let t = this.kleineCover.get(z.bildUrl);
        if (t === undefined) {
          try {
            const blob = globalThis.__blobAus?.(z.bildUrl);
            const bytes = blob ? await globalThis.__blobBytes(blob) : null;
            t = bytes ? kleinesBild(bytes, px) : null;
          } catch (e) { printerr('sticker: kleines Cover: ' + fehlerText(e)); t = null; }
          this.kleineCover.set(z.bildUrl, t);
        }
        if (t) { z.bild.set_from_paintable(t); z.bild.remove_css_class('dim-label'); }
        await ruhe();
      }
    } finally { this._coverLaeuft = false; }
  }

  /** Vor Druck und PDF: gewählte Ordner ohne Cover? Erst fragen (wie 0.7.4). */
  erstCover(drucken: boolean, weiter: () => void) {
    const nr = cardItems.value.filter((i) => i.folder !== undefined && isSelected(i)).map((i) => i.folder);
    let ohne = [];
    // Auch für die gemerkte Box ohne Karte (coverlessOnCard kennt beide).
    try { ohne = nr.length ? coverlessOnCard(nr) : []; } catch (e) { printerr('sticker: ohne Cover: ' + fehlerText(e)); }
    if (!ohne.length) { weiter(); return; }
    const d = new Adw.AlertDialog({
      heading: ohne.length === 1 ? 'Ein Sticker ohne Cover' : `${ohne.length} Sticker ohne Cover`,
      body: ohneCoverText(ohne.map((t) => stickerItems.value.find((i) => i.folder === t.folder)).filter(Boolean).map((i) => designFor(i, design.value).style)),
    });
    d.add_response('abbrechen', 'Abbrechen');
    d.add_response('so', drucken ? 'So drucken' : 'So speichern');
    d.add_response('suchen', 'Cover suchen');
    d.set_response_appearance('suchen', Adw.ResponseAppearance.SUGGESTED);
    d.default_response = 'suchen'; d.close_response = 'abbrechen';
    d.connect('response', (_d, r) => {
      if (r === 'so') weiter();
      else if (r === 'suchen') alleCoverDialog(this.f, ohne.map((t) => t.folder));
    });
    d.present(this.f.win);
  }

  /** Cover suchen ohne SD-Karte: das Bild kommt mit Titel, Interpret und Länge des Albums als eigener Sticker dazu. */
  coverSuchen(ziel?: { sheet: number; slot: number }) {
    coverDialog(this.f, 0, '', (bild, titel, info) => {
      const endung = /png/.test(bild.mimeType) ? 'png' : 'jpg';
      const name = `${titel.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${endung}`;
      const vorher = new Set(looseStickers.value.map((l) => l.id));
      addLooseStickers([{ name, title: titel, artist: info?.artist, length: info?.length, pictogram: bild.source === 'ARASAAC', blob: new Blob([bild.data], { type: bild.mimeType }) }]);
      this.aufFeld(vorher, ziel);
    });
  }

  /** Den ersten neuen eigenen Sticker auf das angeklickte leere Feld legen (Audit R1, Eltern 4). */
  aufFeld(vorher: Set<string>, ziel?: { sheet: number; slot: number }) {
    if (!ziel) return;
    const neu = looseStickers.value.find((l) => !vorher.has(l.id));
    if (!neu) return;
    const i = stickerItems.value.findIndex((x) => x.key === `l:${neu.id}`);
    const von = i >= 0 ? placement.value.spots[i] : undefined;
    if (!von || (von.sheet === ziel.sheet && von.slot === ziel.slot)) return;
    if (placement.value.pages[ziel.sheet]?.[ziel.slot]) return; // inzwischen belegt
    placeSticker(von, ziel);
  }

  async eigeneBilder(ziel?: { sheet: number; slot: number }) {
    try {
      const q = await plat().pickFiles({ multiple: true, extensions: IMAGE_EXTENSIONS });
      const bilder = q.filter((s) => IMAGE_EXTENSIONS.includes(s.name.split('.').pop()?.toLowerCase() ?? ''));
      if (!bilder.length) return;
      const dateien = await Promise.all(bilder.map(async (s) => ({ name: s.name, blob: await imageBlobOf(s) })));
      const vorher = new Set(looseStickers.value.map((l) => l.id));
      const doppelt = addLooseStickers(dateien.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })));
      this.aufFeld(vorher, ziel);
      if (doppelt) this.f.meldung(doppelt === 1 ? 'Ein Bild war schon da' : `${doppelt} Bilder waren schon da`);
    } catch (e) { this.f.meldung(`Die Bilder ließen sich nicht öffnen: ${fehlerText(e)}`, { fehler: true }); }
  }

  // ---------- rechts: der Bogen ----------
  bogenSeite() {
    const tv = new Adw.ToolbarView();
    const kopf = new Adw.HeaderBar({ show_start_title_buttons: false, show_end_title_buttons: false });
    this.zurueck = new Gtk.Button({ icon_name: 'go-previous-symbolic', tooltip_text: 'Blatt davor' });
    this.weiter = new Gtk.Button({ icon_name: 'go-next-symbolic', tooltip_text: 'Nächstes Blatt' });
    this.zurueck.connect('clicked', () => { this.blatt--; this.auffrischen(); });
    this.weiter.connect('clicked', () => { this.blatt++; this.auffrischen(); });
    this.blattTitel = new Adw.WindowTitle({ title: 'Blatt' });
    kopf.set_title_widget(this.blattTitel);
    kopf.pack_start(this.zurueck); kopf.pack_end(this.weiter);
    tv.add_top_bar(kopf);
    // Startet so breit wie der Platz (wie 0.7.4), dann scrollen. Zoomen mit den Knöpfen, Strg + Mausrad oder zwei Fingern.
    this.bild = new Gtk.Picture({ content_fit: Gtk.ContentFit.CONTAIN, can_shrink: true, halign: Gtk.Align.CENTER, valign: Gtk.Align.START, margin_top: 12, margin_bottom: 18, margin_start: 18, margin_end: 18, css_classes: ['card'] });
    this.zoom = 1; // 1 = so breit wie der Platz
    // Über dem Blatt: der gezogene Sticker und das Zielfeld (beim Verschieben), sonst leer.
    // Die Klammer hält das Blatt so breit wie gezeigt: das Bild selbst wäre sonst so breit wie gezeichnet (Audit R2, Sticker 13).
    this.klammer = new Adw.Clamp({ child: this.bild, maximum_size: 10000, tightening_threshold: 10000 });
    this.ebene = new Gtk.Overlay({ child: this.klammer, halign: Gtk.Align.CENTER, valign: Gtk.Align.START });
    const rollen = new Gtk.ScrolledWindow({ hexpand: true, vexpand: true, child: this.ebene, hscrollbar_policy: Gtk.PolicyType.AUTOMATIC });
    let platz = 0;
    const passen = () => {
      const w = rollen.get_width(), h = rollen.get_height();
      if (w < 50 || !this.masse) return;
      const { pw, ph } = this.masse;
      // Die ganze Seite: so groß, dass sie ganz in den Platz passt. Weiter hinaus geht es nicht.
      const ganz = Math.min(1, ((h - 30) / ph) * pw / (w - 36));
      if (this.zoom < ganz) this.zoom = ganz;
      const breite = Math.max(100, Math.round((w - 36) * this.zoom));
      this.bild.set_size_request(breite, Math.round(breite * ph / pw));
      this.klammer.maximum_size = this.klammer.tightening_threshold = breite + 36;
      // Schärfe nachziehen, wenn das Bild deutlich größer (oder wieder kleiner) gezeigt wird als gezeichnet.
      const { k, basis, mm } = this.masse;
      const ziel = (breite * Math.max(1, this.f.win?.get_scale_factor?.() ?? 1)) / mm;
      // So fein zeichnen wie angezeigt, Pixel für Pixel: ein kleiner gezeigtes Bild wird am Schirm weich (Audit 0.5.4, S3).
      if (Math.abs(ziel - k) > k * 0.01 && !(ziel > k && k >= 16 * (this.f.win?.get_scale_factor?.() > 1 ? 1.5 : 1))) {
        this.zielK = ziel;
        if (this._schaerfe) GLib.source_remove(this._schaerfe);
        this._schaerfe = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => { this._schaerfe = 0; void this.auffrischen(); return GLib.SOURCE_REMOVE; });
      }
      raus.sensitive = this.zoom > ganz + 0.01; rein.sensitive = this.zoom < 4;
      // Der Rahmen des Feldes folgt, sobald das Bild seine neue Größe hat.
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { this.zeigeFokus?.(); return GLib.SOURCE_REMOVE; });
    };
    this.passen = passen;
    // Wie fein gezeichnet werden muss, schon vor dem ersten Bild (sonst erst weich, dann scharf; Audit R1, Layout 9).
    this.zielJetzt = () => {
      const w = rollen.get_width(), h = rollen.get_height(), t = template.value;
      if (w < 50 || h < 50) return 0;
      const ganz = Math.min(1, ((h - 30) / t.page.heightMm) * t.page.widthMm / (w - 36));
      const breite = Math.max(100, Math.round((w - 36) * Math.max(this.zoom, ganz)));
      return (breite * Math.max(1, this.f.win?.get_scale_factor?.() ?? 1)) / t.page.widthMm;
    };
    // Neu einpassen, wenn sich der Platz ändert: die Seitengröße der Rollbalken meldet das, ohne dass etwas mitläuft
    // (früher ein Rückruf bei jedem Bild, 179 Aufwachen je Sekunde für immer, Audit 0.4.5 T4).
    const platzPruefen = () => {
      if (this._platzWarten) return;
      this._platzWarten = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
        this._platzWarten = 0;
        const w = rollen.get_width() * 10000 + rollen.get_height();
        if (w !== platz) { platz = w; passen(); }
        return GLib.SOURCE_REMOVE;
      });
    };
    rollen.hadjustment.connect('notify::page-size', platzPruefen);
    rollen.vadjustment.connect('notify::page-size', platzPruefen);
    rollen.connect('map', platzPruefen);
    const zoome = (f: number) => { this.zoom = Math.min(4, this.zoom * f); passen(); };
    const knoepfe = new Gtk.Box({ css_classes: ['linked'], valign: Gtk.Align.CENTER });
    const raus = new Gtk.Button({ icon_name: 'zoom-out-symbolic', tooltip_text: 'Kleiner' });
    const passt = new Gtk.Button({ icon_name: 'zoom-fit-best-symbolic', tooltip_text: 'So breit wie der Platz' });
    const rein = new Gtk.Button({ icon_name: 'zoom-in-symbolic', tooltip_text: 'Größer' });
    raus.connect('clicked', () => zoome(1 / 1.25)); rein.connect('clicked', () => zoome(1.25)); passt.connect('clicked', () => { this.zoom = 1; passen(); });
    knoepfe.append(raus); knoepfe.append(passt); knoepfe.append(rein);
    const rad = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL });
    rad.connect('scroll', (c, _dx, dy) => { if (!(c.get_current_event_state() & Gdk.ModifierType.CONTROL_MASK)) return false; zoome(dy < 0 ? 1.1 : 1 / 1.1); return true; });
    rad.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
    rollen.add_controller(rad);
    const finger = new Gtk.GestureZoom();
    let vorher = 1;
    finger.connect('begin', () => (vorher = this.zoom));
    finger.connect('scale-changed', (_g, f) => { this.zoom = Math.min(4, vorher * f); passen(); });
    rollen.add_controller(finger);
    const ueber = rollen;
    this.bild.set_cursor_from_name('pointer');
    // Ziehen: Sticker auf ein anderes Feld legen (tauscht, wie 0.7.4). Der Sticker folgt ruhig dem Zeiger,
    // sein alter Platz wird blass, das Zielfeld bekommt einen Rahmen. Loslassen tauscht, ohne Rückflug.
    // Nur tippen: anpassen bzw. leeres Feld als verbraucht markieren.
    const geist = new Gtk.Picture({ can_shrink: false, content_fit: Gtk.ContentFit.FILL, halign: Gtk.Align.START, valign: Gtk.Align.START, can_target: false, visible: false, opacity: 0.92, css_classes: ['gezogen'] });
    const quellFeld = new Gtk.Box({ halign: Gtk.Align.START, valign: Gtk.Align.START, can_target: false, visible: false, css_classes: ['quell-feld'] });
    const zielFeld = new Gtk.Box({ halign: Gtk.Align.START, valign: Gtk.Align.START, can_target: false, visible: false, css_classes: ['ziel-feld'] });
    // Das Feld, das die Tastatur gerade hat (Pfeiltasten, Audit 0.4.8 Abgleich 4).
    bogenStil();
    const fokusFeld = new Gtk.Box({ halign: Gtk.Align.START, valign: Gtk.Align.START, can_target: false, visible: false, css_classes: ['fokus-feld'] });
    for (const w of [fokusFeld, quellFeld, zielFeld, geist]) this.ebene.add_overlay(w);
    // X oben rechts auf dem Sticker unter dem Zeiger (wie 0.7.4, Frank 13.11.): eigene Bilder löschen, Ordner vom Bogen nehmen.
    const weg = new Gtk.Button({ icon_name: 'window-close-symbolic', css_classes: ['circular', 'osd'], halign: Gtk.Align.START, valign: Gtk.Align.START, visible: false });
    this.ebene.add_overlay(weg);
    let wegFuer = null;
    weg.connect('clicked', () => { const it = wegFuer; weg.visible = false; wegFuer = null; if (!it) return; const l = looseIdOf(it); if (l) removeLooseSticker(l); else removeFromSheet(it); });
    const zeigeWeg = (ex: number, ey: number) => {
      if (zug?.von || !this.masse) { weg.visible = false; return; }
      const [, p] = this.ebene.compute_point(this.bild, new Graphene.Point({ x: ex, y: ey }));
      const feld = this.feldAn(p.x, p.y);
      const it = feld ? (placement.value.pages[this.blatt] ?? [])[feld.index] : null;
      if (!it) { weg.visible = false; return; }
      const r = this.feldRechteck(feld);
      const [, q] = this.bild.compute_point(this.ebene, new Graphene.Point({ x: r.wx + r.pw * r.s, y: r.wy }));
      weg.margin_start = Math.max(0, Math.round(q.x - 40)); weg.margin_top = Math.round(q.y + 6);
      weg.tooltip_text = looseIdOf(it) ? 'Löschen' : 'Vom Blatt nehmen';
      wegFuer = it; weg.visible = true;
    };
    const ueberBogen = new Gtk.EventControllerMotion();
    ueberBogen.connect('motion', (_c, x, y) => zeigeWeg(x, y));
    ueberBogen.connect('leave', () => { weg.visible = false; });
    this.ebene.add_controller(ueberBogen);
    const legeAuf = (w, r) => { const [, p] = this.bild.compute_point(this.ebene, new Graphene.Point({ x: r.wx, y: r.wy })); w.margin_start = Math.round(p.x); w.margin_top = Math.round(p.y); w.width_request = Math.round(r.pw * r.s); w.height_request = Math.round(r.ph * r.s); };
    const ziehen = new Gtk.GestureDrag();
    let zug = null; // { von, r, ab: [x, y], dx, dy, h0, v0 }
    // Am Rand mitrollen (Audit 0.4.8, F13): solange der Zeiger nah am Rand steht, rollt der Bogen weiter.
    let rollUhr = 0, tempo = [0, 0];
    const rollStopp = () => { if (rollUhr) GLib.source_remove(rollUhr); rollUhr = 0; tempo = [0, 0]; };
    const aufhoeren = () => { rollStopp(); zug = null; geist.visible = quellFeld.visible = zielFeld.visible = false; geist.paintable = null; this.bild.set_cursor_from_name('pointer'); };
    /** Geist und Zielfeld an die Stelle, an der der Zeiger jetzt über dem Bild steht (mit dem, was seitdem gerollt ist). */
    const bewege = () => {
      if (!zug?.von) return;
      const dx = zug.dx + (rollen.hadjustment.value - zug.h0), dy = zug.dy + (rollen.vadjustment.value - zug.v0);
      const [x, y] = zug.ab;
      geist.margin_start = Math.round(zug.start[0] + dx); geist.margin_top = Math.round(zug.start[1] + dy);
      const nach = this.feldAn(x + dx, y + dy);
      if (nach && nach.index !== zug.von.index) { legeAuf(zielFeld, this.feldRechteck(nach)); zielFeld.visible = true; }
      else zielFeld.visible = false;
    };
    const randRollen = () => {
      const [x, y] = zug.ab;
      const [, p] = this.bild.compute_point(rollen, new Graphene.Point({ x: x + zug.dx, y: y + zug.dy }));
      const rand = 48, w = rollen.get_width(), h = rollen.get_height();
      const stufe = (v, max) => (v < rand ? -Math.ceil((rand - Math.max(0, v)) / 4) : v > max - rand ? Math.ceil((v - (max - rand)) / 4) : 0);
      tempo = [stufe(p.x, w), stufe(p.y, h)];
      if ((tempo[0] || tempo[1]) && !rollUhr) {
        rollUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
          if (!zug?.von || (!tempo[0] && !tempo[1])) { rollUhr = 0; return GLib.SOURCE_REMOVE; }
          for (const [adj, v] of [[rollen.hadjustment, tempo[0]], [rollen.vadjustment, tempo[1]]]) if (v) adj.value = Math.max(adj.lower, Math.min(adj.upper - adj.page_size, adj.value + v));
          bewege();
          return GLib.SOURCE_CONTINUE;
        });
      }
    };
    ziehen.connect('drag-begin', (_g, x, y) => { zug = { ab: [x, y], von: null, dx: 0, dy: 0 }; });
    ziehen.connect('drag-update', (_g, dx, dy) => {
      if (!zug) return;
      const [x, y] = zug.ab;
      if (!zug.von) {
        if (Math.hypot(dx, dy) < 8) return;
        const von = this.feldAn(x, y);
        if (!von || !(placement.value.pages[this.blatt] ?? [])[von.index]) { zug = null; return; }
        const r = this.feldRechteck(von);
        const tex = this.bild.paintable;
        if (!r || !tex) { zug = null; return; }
        try {
          const pb = Gdk.pixbuf_get_from_texture(tex);
          const kx = Math.max(0, Math.round(r.px)), ky = Math.max(0, Math.round(r.py));
          const kw = Math.max(1, Math.min(pb.get_width() - kx, Math.round(r.pw))), kh = Math.max(1, Math.min(pb.get_height() - ky, Math.round(r.ph)));
          // So groß wie der Sticker auf dem Schirm, nicht wie gezeichnet (Audit R2, Sticker 8).
          const sw = Math.max(1, Math.round(r.pw * r.s)), sh = Math.max(1, Math.round(r.ph * r.s));
          geist.paintable = Gdk.Texture.new_for_pixbuf(pb.new_subpixbuf(kx, ky, kw, kh).scale_simple(sw, sh, GdkPixbuf.InterpType.BILINEAR));
        } catch (e) { logError(e); zug = null; return; }
        zug.von = von; zug.r = r;
        legeAuf(quellFeld, r); legeAuf(geist, r);
        zug.start = [geist.margin_start, geist.margin_top];
        quellFeld.visible = geist.visible = true;
        this.bild.set_cursor_from_name('grabbing');
        // Für Esc: die Tasten kommen beim Bogen an.
        this.bild.grab_focus();
      }
      // GTK rechnet dx/dy schon mit dem gerollten Bogen; was danach noch rollt, zählt bewege() dazu.
      zug.dx = dx; zug.dy = dy; zug.h0 = rollen.hadjustment.value; zug.v0 = rollen.vadjustment.value;
      bewege();
      randRollen();
    });
    ziehen.connect('drag-end', (_g, dx, dy) => {
      if (!zug) return;
      const [x, y] = zug.ab, von = zug.von;
      aufhoeren();
      if (!von) { if (Math.hypot(dx, dy) < 8) this.feldGeklickt(x, y); return; }
      const nach = this.feldAn(x + dx, y + dy);
      if (!nach || von.index === nach.index) return;
      if (!placeSticker({ sheet: this.blatt, slot: von.index }, { sheet: this.blatt, slot: nach.index })) this.f.meldung('Auf dieses Feld kann der Sticker nicht.');
    });
    ziehen.connect('cancel', aufhoeren);
    this.bild.add_controller(ziehen);

    // Tastatur: Tab bringt den Fokus auf den Bogen, Pfeile wählen ein Feld. Leertaste nimmt den Sticker auf,
    // dann tauschen die Pfeile ihn Feld für Feld weiter; Leertaste oder Enter legt ihn ab, Esc stellt alles zurück.
    // Enter auf einem Sticker: anpassen.
    this.bild.focusable = true;
    // Nicht den ganzen Bogen ans Ende rollen, wenn er den Fokus bekommt: zeigeFokus() rollt das Feld ins Bild.
    { const vp = rollen.get_child(); if (vp instanceof Gtk.Viewport) vp.scroll_to_focus = false; }
    let feldNr = 0, halten = null; // halten: { pins } von vorher, für Esc
    const zeigeFokus = () => {
      const t = template.value, n = slotsPerSheet(t);
      if (feldNr >= n) feldNr = Math.max(0, n - 1);
      const an = this.bild.has_focus && !zug?.von && !!this.masse && this.inhalt.visible_child_name === 'bogen' && (halten || this.f.win?.focus_visible);
      if (!an) { fokusFeld.visible = false; return; }
      const r = this.feldRechteck(slotRects(t)[feldNr]);
      if (!r) { fokusFeld.visible = false; return; }
      legeAuf(fokusFeld, r);
      halten ? fokusFeld.add_css_class('gehalten') : fokusFeld.remove_css_class('gehalten');
      fokusFeld.visible = true;
      // Das Feld ins Bild rollen.
      const y = fokusFeld.margin_top, x = fokusFeld.margin_start;
      rollen.vadjustment.clamp_page(Math.max(0, y - 12), y + fokusFeld.height_request + 12);
      rollen.hadjustment.clamp_page(Math.max(0, x - 12), x + fokusFeld.width_request + 12);
    };
    this.zeigeFokus = zeigeFokus;
    // Nach einem Klick gehen die Pfeiltasten vom angeklickten Feld aus.
    this.fokusAuf = (nr: number) => { feldNr = nr; zeigeFokus(); };
    const ablegen = (zurueck: boolean) => {
      if (!halten) return;
      if (zurueck) {
        stickerPins.value = halten.pins; feldNr = halten.feld;
        if (this.blatt !== halten.blatt) { this.blatt = halten.blatt; void this.auffrischen(); }
      }
      halten = null;
      zeigeFokus();
    };
    const fokus = new Gtk.EventControllerFocus();
    // has_focus stimmt erst nach dem Signal.
    fokus.connect('enter', () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { zeigeFokus(); return GLib.SOURCE_REMOVE; }));
    fokus.connect('leave', () => { ablegen(true); fokusFeld.visible = false; });
    this.bild.add_controller(fokus);
    // Leeres Feld mit der Tastatur: dasselbe Menü wie beim Klick (Audit R1, Texte K5).
    const menueAmFeld = () => {
      const r = this.feldRechteck(slotRects(template.value)[feldNr]);
      if (!r) return;
      const nr = feldNr;
      // Erst nach dem Tastendruck öffnen: mitten in der Taste findet GTK unter X11 keinen Bildschirm für das Menü.
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { this.leeresFeldMenue(r.wx + (r.pw * r.s) / 2, r.wy + (r.ph * r.s) / 2, nr); return GLib.SOURCE_REMOVE; });
    };
    const tasten = new Gtk.EventControllerKey();
    tasten.connect('key-pressed', (_c, keyval, _code, state) => {
      const name = Gdk.keyval_name(keyval);
      // Beim Ziehen mit der Maus: Esc bricht ab, der Sticker bleibt, wo er war (Audit 0.4.8, F13).
      if (zug) { if (name === 'Escape') { aufhoeren(); return true; } return false; }
      if (state & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK)) return false;
      if (!this.masse || this.inhalt.visible_child_name !== 'bogen') return false;
      const seiten = placement.value.pages, t = template.value, n = slotsPerSheet(t);
      const hier = { sheet: this.blatt, slot: feldNr };
      const sticker = (seiten[this.blatt] ?? [])[feldNr];
      const schritt = SCHRITTE[name];
      if (schritt) {
        const ziel = halten
          ? stepSpot(hier, schritt, t.grid, seiten.length, blockedSlots(n, usedSlots.value))
          : stepSpot(hier, schritt, t.grid, seiten.length, new Set());
        if (ziel.sheet === hier.sheet && ziel.slot === hier.slot) return true;
        if (halten && !placeSticker(hier, ziel)) { this.f.meldung('Auf dieses Feld kann der Sticker nicht.'); return true; }
        feldNr = ziel.slot;
        if (ziel.sheet !== this.blatt) { this.blatt = ziel.sheet; void this.auffrischen(); }
        zeigeFokus();
        return true;
      }
      if (name === 'space' || name === 'KP_Space') {
        if (halten) ablegen(false);
        else if (sticker) { halten = { pins: stickerPins.value, feld: feldNr, blatt: this.blatt }; zeigeFokus(); }
        else menueAmFeld();
        return true;
      }
      if (name === 'Return' || name === 'KP_Enter') {
        if (halten) ablegen(false);
        else if (sticker) this.anpassen(sticker);
        else menueAmFeld();
        return true;
      }
      // Entf: wie das X auf dem Sticker (Audit R1, Texte K6).
      if ((name === 'Delete' || name === 'KP_Delete') && sticker && !halten) {
        const l = looseIdOf(sticker);
        if (l) removeLooseSticker(l); else removeFromSheet(sticker);
        return true;
      }
      if (name === 'Escape' && halten) { ablegen(true); return true; }
      return false;
    });
    this.bild.add_controller(tasten);
    this.leer = new Adw.StatusPage({ icon_name: 'printer-symbolic', title: 'Noch keine Sticker ausgewählt', description: '' });
    // Wie in 0.7.4: auf dem leeren Blatt gleich ein Cover suchen.
    const leerKnopf = new Gtk.Button({ label: 'Cover suchen …', css_classes: ['pill', 'suggested-action'], halign: Gtk.Align.CENTER });
    leerKnopf.connect('clicked', () => this.coverSuchen());
    this.leer.set_child(leerKnopf);
    this.inhalt = new Gtk.Stack({ hhomogeneous: false });
    this.inhalt.add_named(ueber, 'bogen'); this.inhalt.add_named(this.leer, 'leer');
    tv.set_content(this.inhalt);
    // Unten: was auf dem Blatt ist, daneben das Zoomen (liegt so nicht auf den Stickern).
    this.zeile = new Gtk.Label({ css_classes: ['dim-label'], wrap: true, xalign: 0, hexpand: true });
    const unten = (this.unten = new Gtk.Box({ spacing: 12, margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 10 }));
    this.ordnung = new Gtk.Button({ label: 'Reihenfolge zurücksetzen', css_classes: ['flat'], visible: false, valign: Gtk.Align.CENTER });
    this.ordnung.connect('clicked', () => resetPlacement());
    unten.append(this.zeile); unten.append(this.ordnung); unten.append(knoepfe);
    tv.add_bottom_bar(unten);
    return tv;
  }

  /** Ein leeres Feld anklicken: es ist schon verbraucht, gedruckt wird dahinter (wie 0.7.4). */
  /** Wo ein Feld im Bild liegt: in Bildpixeln (px…) und im Widget (wx, wy), s = Maßstab Bild → Widget. */
  feldRechteck(r) {
    if (!this.masse) return null;
    const { pw, ph, k } = this.masse;
    const w = this.bild.get_width(), h = this.bild.get_height();
    const s = Math.min(w / pw, h / ph), ox = (w - pw * s) / 2, oy = (h - ph * s) / 2;
    return { px: r.x * k, py: r.y * k, pw: r.width * k, ph: r.height * k, s, wx: ox + r.x * k * s, wy: oy + r.y * k * s };
  }

  feldAn(x: number, y: number) {
    if (!this.masse) return null;
    const { pw, ph } = this.masse;
    const w = this.bild.get_width(), h = this.bild.get_height();
    const s = Math.min(w / pw, h / ph), ox = (w - pw * s) / 2, oy = (h - ph * s) / 2;
    const xm = (x - ox) / s / this.masse.k, ym = (y - oy) / s / this.masse.k;
    return slotRects(template.value).find((r) => xm >= r.x && xm <= r.x + r.width && ym >= r.y && ym <= r.y + r.height) ?? null;
  }

  /** Einen Sticker anpassen: Text, Farbe, Format, Ausschnitt (wie 0.7.4). */
  anpassen(it) { stickerAnpassen(this.f, it, this.einrichtung(false)); }

  feldGeklickt(x: number, y: number) {
    if (!this.masse) return;
    const feld = this.feldAn(x, y);
    if (!feld) return;
    const it = (placement.value.pages[this.blatt] ?? [])[feld.index];
    this.fokusAuf?.(feld.index);
    if (it) { this.anpassen(it); return; }
    // Leeres Feld: Cover oder Bild dazu, oder als schon abgezogen markieren (Frank 13.11.).
    this.leeresFeldMenue(x, y, feld.index);
  }

  leeresFeldMenue(x: number, y: number, nr: number) {
    const m = new Gio.Menu();
    m.append('Cover suchen …', 'feld.cover');
    m.append('Eigenes Bild …', 'feld.bild');
    const frei = !new Set(usedSlots.value).has(nr) || this.blatt !== 0;
    if (this.blatt === 0) m.append(frei ? 'Schon abgezogen' : 'Wieder frei', 'feld.frei');
    const g = new Gio.SimpleActionGroup();
    const a = (n, f) => { const x = new Gio.SimpleAction({ name: n }); x.connect('activate', f); g.add_action(x); };
    const ziel = frei ? { sheet: this.blatt, slot: nr } : undefined;
    a('cover', () => this.coverSuchen(ziel));
    a('bild', () => void this.eigeneBilder(ziel));
    a('frei', () => this.feldUmschalten(nr));
    // Ein Menü für alle Felder, das am Bild hängen bleibt: ein nach dem Schließen abgehängtes Menü
    // brachte GTK beim nächsten Tastendruck zum Absturz (gdk_surface_request_motion, Audit R2, N1).
    let p = this.feldMenue;
    if (!p) {
      p = this.feldMenue = new Gtk.PopoverMenu({ has_arrow: true });
      p.set_parent(this.bild);
      p.connect('closed', () => { if (this.bild.get_mapped()) this.bild.grab_focus(); });
    }
    p.menu_model = m;
    p.insert_action_group('feld', g);
    p.pointing_to = new Gdk.Rectangle({ x: Math.round(x), y: Math.round(y), width: 1, height: 1 });
    p.popup();
  }

  /** Ein leeres Feld auf dem ersten Blatt: schon benutzt oder wieder frei. */
  feldUmschalten(nr: number) {
    if (this.blatt !== 0) return;
    const used = new Set(usedSlots.value);
    used.has(nr) ? used.delete(nr) : used.add(nr);
    abgezogenSetzen([...used].sort((a, b) => a - b));
  }

  /** Die Vorschaubilder der Stile: der erste gewählte Sticker in jedem Stil, nur neu, wenn sich etwas ändert. */
  async stilVorschau() {
    // Nichts gewählt: der erste Ordner mit Cover, sonst das Cover der Startkarte, sonst ein Beispiel ohne Cover (Audit 0.5.4, S1).
    const it = stickerItems.value[0] ?? cardSample() ?? this.startBeispiel() ?? SAMPLE;
    const setup = this.einrichtung(false);
    const schluessel = it ? JSON.stringify([renderKey({ ...it, design: undefined }, { ...setup, design: { ...setup.design, style: 'tape' } }, 6), setup.template.id, setup.design.titleByStyle, setup.design.style === 'blur' || setup.design.style === 'full' ? setup.design.showTitle : null]) : '';
    if (schluessel === this.stilSchluessel) return;
    this.stilSchluessel = schluessel;
    for (let i = 0; i < LOOKS.length; i++) {
      const bild = this.stilBilder[i];
      if (!it) { bild.set_paintable(null); continue; }
      try {
        const c = await gleichHoch((k) => renderPreview({ ...it, design: undefined }, { ...setup, design: changedDesign(setup.design, { style: LOOKS[i].id }) }, k));
        if (schluessel !== this.stilSchluessel) return;
        bild.set_paintable(textur(c));
      } catch (e) { printerr('stil-vorschau: ' + e); }
    }
  }

  /** Das Cover der Startkarte (startkarte.ts) als Beispiel-Sticker; null, solange es keins gibt. */
  startBeispiel() {
    if (this._startBeispiel !== undefined) return this._startBeispiel;
    this._startBeispiel = null;
    void startkarte().then((k) => {
      if (!k?.bytes?.length) return;
      const typ = k.bytes[0] === 0x89 ? 'image/png' : k.bytes[0] === 0x52 ? 'image/webp' : 'image/jpeg';
      this._startBeispiel = { ...SAMPLE, key: 'beispiel', title: k.titel || SAMPLE.title, subtitle: undefined, number: undefined,
        picture: { kind: 'blob', id: 'startkarte', blob: new Blob([k.bytes], { type: typ }) } };
      if (!stickerItems.peek().length && !cardSample()) void this.stilVorschau();
    }).catch(() => undefined);
    return null;
  }

  einrichtung(bleed = true) {
    const pr = printOptions.value;
    return { design: design.value, template: template.value, bleedMm: bleed ? pr.bleedMm : 0, marginMm: pr.marginMm, logo: logoImage.value, back: backMode.value };
  }

  async auffrischen() {
    const nr = ++this.zeichnung;
    const t = template.value, items = stickerItems.value, pages = placement.value.pages;
    const proBlatt = slotsPerSheet(t);
    const bilder = t.output === 'images', foto = t.output === 'jpeg';
    this.blatt = Math.max(0, Math.min(this.blatt, pages.length - 1));
    this.zurueck.visible = this.weiter.visible = pages.length > 1;
    this.zurueck.sensitive = this.blatt > 0; this.weiter.sensitive = this.blatt < pages.length - 1;
    this.blattTitel.title = pages.length > 1 ? `Blatt ${this.blatt + 1} von ${pages.length}` : 'Blatt';
    this.blattTitel.subtitle = '';
    this.zeile.label = `${sheetLine(t, proBlatt, bilder)}`;
    this.ordnung.visible = placement.value.moved;
    this.druckKnopf.visible = !bilder && !foto;
    this.speicherKnopf.label = bilder ? 'Bilder speichern (ZIP)' : foto ? 'Als Bild speichern' : 'Als PDF speichern';
    this.speicherKnopf.css_classes = bilder || foto ? ['pill', 'suggested-action'] : ['pill'];
    this.druckKnopf.sensitive = this.speicherKnopf.sensitive = !!items.length && !this.laeuft;
    this.erstes.adjustment.upper = Math.max(1, proBlatt);
    this.erstes.visible = proBlatt > 1;
    const erstes = firstField(usedSlots.value, proBlatt);
    if (Math.round(this.erstes.value) !== erstes) this.erstes.value = erstes;
    this.papierListeNeu();
    // Leeres Blatt: kein Zoomen, keine Zeile „10 pro Blatt“ (Audit R2, Sticker 14).
    this.unten.visible = !!items.length;
    if (!items.length) { this.inhalt.visible_child_name = 'leer'; this.bild.set_paintable(null); this.bogenSchluessel = ''; return; }
    this.inhalt.visible_child_name = 'bogen';

    // Der Bogen so fein, wie das Fenster ihn zeigt (Pixel je Millimeter), höchstens 16 je mm (Frank 13.11.).
    // Genau in Anzeigegröße: ein größer gezeichnetes Bild verkleinert GTK weich (Audit 0.5.4, S3). Beim Zoomen zeichnet
    // passen() erst nach einer kurzen Pause neu, und die Sticker der alten Feinheit werden gleich freigegeben (Audit R1, Stabil 5).
    const hd = this.f.win.get_scale_factor?.() > 1 ? 1.5 : 1;
    const basis = Math.max(2, Math.min(8, 1600 / t.page.heightMm)) * hd;
    const jetzt = this.zielJetzt?.() || this.zielK || 0;
    const k = jetzt > 0 ? Math.min(16 * hd, jetzt) : basis;
    const pw = Math.round(t.page.widthMm * k), ph = Math.round(t.page.heightMm * k);
    // Andere Feinheit: die Sticker der alten bleiben sonst im Speicher (Audit R2, Sticker 5).
    if (this.masse && this.masse.k !== k && !this.laeuft) this.stickerLoslassen();
    this.masse = { pw, ph, k, basis, mm: t.page.widthMm };
    this.passen?.();
    // Gezeichnet wird nur, wenn jemand hinsieht, und nicht neben PDF oder Druck (die zeichnen selbst).
    if (!this.sichtbar() || this.laeuft) { this.bogenFehlt = true; return; }
    const felder = slotRects(t);
    const setup = this.einrichtung(false);
    // Jeder Sticker in seiner eigenen besten Farbe, egal was daneben steht (Frank 17.11.).
    const seite = pages[this.blatt] ?? [];
    if (nr !== this.zeichnung) return;
    const gone = this.blatt === 0 ? new Set(usedSlots.value) : new Set();
    // Schon so gezeichnet? Dann bleibt das Bild (die einzelnen Sticker merkt sich renderPreview).
    const schluessel = JSON.stringify([t.id, k, this.blatt, setup.back, [...gone], felder.map((r) => (seite[r.index] ? renderKey(seite[r.index], setup, k) : ''))]);
    if (schluessel === this.bogenSchluessel && this.bild.paintable) { this.bogenFehlt = false; return; }
    const fertig = [];
    const fehler = [];
    for (const r of felder) {
      const it = seite[r.index];
      if (!it) { fertig.push(null); continue; }
      try { const c = await alsVorschau(() => renderPreview(it, setup, k)); (this.gezeichnet ??= new Map()).set(c, renderKey(it, setup, k)); fertig.push(c); }
      catch (e) { printerr('sticker: ' + e); fehler.push({ it, e }); fertig.push(null); }
      if (nr !== this.zeichnung) return; // inzwischen geändert
    }
    const lw = new Leinwand(pw, ph);
    const c = lw.getContext('2d');
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, pw, ph);
    const rund = t.label.shape === 'round';
    for (const r of felder) {
      const x = r.x * k, y = r.y * k, w = r.width * k, h = r.height * k, rad = rund ? Math.min(w, h) / 2 : t.label.cornerRadiusMm * k;
      const form = () => { c.beginPath(); if (rund) c.arc(x + w / 2, y + h / 2, rad, 0, Math.PI * 2); else c.roundRect(x, y, w, h, rad); };
      const bild = fertig[r.index];
      if (bild) {
        c.save(); form(); c.clip();
        // Hochkant auf querem Feld (oder umgekehrt): gedreht wie im PDF (planSheet), nie verzerrt (Frank 14.11.).
        if ((bild.width > bild.height) !== (w > h) && Math.abs(bild.width - bild.height) > 2) {
          c.translate(x + w / 2, y + h / 2); c.rotate(Math.PI / 2); c.drawImage(bild, -h / 2, -w / 2, h, w);
        } else {
          // Auf ganze Pixel: sonst wird der Sticker beim Einsetzen um einen Bruchteil verschoben und weich.
          const x0 = Math.round(x), y0 = Math.round(y);
          c.drawImage(bild, x0, y0, Math.abs(bild.width - w) < 1.5 ? bild.width : w, Math.abs(bild.height - h) < 1.5 ? bild.height : h);
        }
        c.restore();
      } else if (gone.has(r.index)) {
        form(); c.fillStyle = '#e4e4e7'; c.fill();
        c.fillStyle = '#71717a'; c.font = `600 ${(4 * k).toFixed(1)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('schon abgezogen', x + w / 2, y + h / 2);
      } else {
        form(); c.setLineDash([2 * k, 1.5 * k]); c.lineWidth = Math.max(1, 0.3 * k); c.strokeStyle = '#a1a1aa'; c.stroke(); c.setLineDash([]);
      }
    }
    if (nr !== this.zeichnung) { lw.freigeben(); return; }
    this.bild.set_paintable(textur(lw));
    // Die Textur hat die Pixel; die Fläche des Bogens gleich freigeben.
    lw.freigeben();
    // Sticker, die renderPreview schon vergessen hat (Grenze im Speicher), nicht hier weiter festhalten:
    // sonst wächst der Speicher mit jedem Blatt und jeder Größe (Audit R3, Sticker 5).
    for (const [alt, key] of this.gezeichnet ?? []) {
      if (fertig.includes(alt) || finishedPreview(key) === alt) continue;
      try { alt.freigeben?.(); } catch { /* schon frei */ }
      this.gezeichnet.delete(alt);
    }
    this.bogenFehlt = false;
    this.zeigeFokus?.();
    // Ein Sticker, der sich nicht zeichnen lässt, bleibt nicht still leer: einmal sagen, welcher.
    if (fehler.length) {
      const neu = fehler.map((x) => x.it.key).join();
      if (neu !== this.fehlerGemeldet) {
        this.fehlerGemeldet = neu;
        this.f.meldung(fehler.length === 1 ? `Der Sticker „${fehler[0].it.title}“ ließ sich nicht zeichnen: ${fehlerText(fehler[0].e)}` : `${fehler.length} Sticker ließen sich nicht zeichnen: ${fehlerText(fehler[0].e)}`, { fehler: true });
      }
      this.bogenSchluessel = '';
    } else { this.bogenSchluessel = schluessel; this.fehlerGemeldet = ''; }
  }

  // ---------- Drucken und Speichern ----------
  bogenEinrichtung(cal = calibration.value, probe = false) {
    const pr = printOptions.value;
    return { ...this.einrichtung(), usedSlots: usedSlots.value, pins: printPins.value, calibration: cal, cutMarks: pr.cutMarks, cutLines: pr.cutLines, outlines: probe,
      title: catalog.value?.name ? `Sticker für ${catalog.value.name}` : 'TonUINO-Sticker' };
  }

  async arbeit(titel: string, f: (fortschritt) => Promise<void>, fehler = 'Speichern hat nicht geklappt') {
    if (this.laeuft) return;
    this.laeuft = true; this.druckKnopf.sensitive = this.speicherKnopf.sensitive = false;
    this.fortschritt.visible = true; this.fortschritt.fraction = 0; this.fortschritt.text = titel;
    // Messen (nur mit TONUINO_MESSEN): längste Zeit ohne neues Bild im Fenster.
    let tick = 0, letzt = 0, luecke = 0, bilder = 0; const t0 = GLib.get_monotonic_time();
    if (GLib.getenv('TONUINO_MESSEN')) tick = this.fortschritt.add_tick_callback((_w, uhr) => { const t = uhr.get_frame_time(); if (letzt) luecke = Math.max(luecke, t - letzt); letzt = t; bilder++; return GLib.SOURCE_CONTINUE; });
    try {
      // Für Papier und Datei der beste Bildfilter (die Vorschau nimmt den schnelleren).
      await fuerDruck(() => f((p) => {
        this.fortschritt.fraction = p.total ? Math.min(1, p.done / p.total) : 0;
        this.fortschritt.text = p.total ? `${titel}: ${Math.min(p.done, p.total)} von ${p.total}` : titel;
      }));
    } catch (e) { this.f.meldung(`${fehler}: ${fehlerText(e)}`, { fehler: true }); }
    finally {
      if (tick) { this.fortschritt.remove_tick_callback(tick); printerr(`MESSEN ${titel}: ${((GLib.get_monotonic_time() - t0) / 1e6).toFixed(2)} s, längste Lücke ${(luecke / 1e6).toFixed(2)} s, ${bilder} Bilder`); }
      this.laeuft = false; this.fortschritt.visible = false; this.auffrischen();
    }
  }

  gedruckt() { markPrinted(catalog.value?.id, cardItems.value.filter(isSelected)); }

  speichern() {
    const t = template.value, items = stickerItems.value, base = fileBase(catalog.value?.name, t);
    return this.arbeit('Sticker werden gezeichnet', async (p) => {
      if (t.output === 'images') {
        const zip = await buildZip(items, this.einrichtung(), p);
        if (await plat().files.save(`${base}.zip`, zip)) { this.gedruckt(); this.f.meldung('Bilder gespeichert (ZIP)'); }
      } else if (t.output === 'jpeg') {
        const blaetter = await buildPhotoSheets(items, this.bogenEinrichtung(), p);
        let n = 0;
        for (const [i, b] of blaetter.entries()) if (await plat().files.save(blaetter.length > 1 ? `${base} Blatt ${i + 1}.jpg` : `${base}.jpg`, b)) n++;
        if (n) { this.gedruckt(); this.f.meldung('Gespeichert. Für Abzüge in 13 × 18 cm, ohne Rand.'); }
      } else {
        const pdf = await buildPdf(items, this.bogenEinrichtung(), p);
        if (await plat().files.save(`${base}.pdf`, pdf)) { this.gedruckt(); this.f.meldung('PDF gespeichert'); }
      }
    });
  }

  drucken() {
    const t = template.value, base = fileBase(catalog.value?.name, t);
    // Nach Probedruck und „Passt alles?“ nicht gleich noch „Sitzt es?“ fragen (Audit R2, Sticker 11).
    let probeGedruckt = false;
    return druckDialog(this.f, {
      name: `${base}.pdf`, page: t.page, twoSided: backMode.value !== 'none',
      // Erst wenn der Drucker gewählt ist: seine Korrektur setzt die Sticker (wie 0.7.4).
      // Die Sticker, die beim Drucken gewählt sind (nicht die beim Öffnen des Dialogs).
      pdf: (fortschritt, art) => { if (art?.probe) probeGedruckt = true; return fuerDruck(() => buildPdf(stickerItems.value, this.bogenEinrichtung(calibration.value, !!art?.probe), fortschritt)); },
      arbeit: (f) => this.arbeit('Sticker werden gezeichnet', f, 'Drucken hat nicht geklappt'),
      gedruckt: () => this.gedruckt(),
      ohneDrucker: () => this.speichern(),
      // Etikettenbogen: erst ein Probedruck auf Normalpapier, danach „Passt alles?“ (wie 0.7.4).
      probe: t.kind === 'die-cut',
      einrichten: () => druckerEinrichten(this.f),
      danach: () => { if (probeGedruckt) { probeGedruckt = false; if (t.output === 'pdf' && slotsPerSheet(t) > 1) merkeGefragt(activePrinter.value, t.id); return; } this.sitztEs(t); },
    });
  }

  /** Nach dem ersten Druck auf einem Papier mit diesem Drucker: „Sitzt es?“ (wie FitCheckDialog.tsx in 0.7.4). */
  sitztEs(t) {
    if (t.output !== 'pdf' || slotsPerSheet(t) < 2) return;
    const drucker = activePrinter.value;
    if (gefragt().has(fitKey(drucker, t.id))) return;
    const d = new Adw.AlertDialog({ heading: 'Sitzt es?', body: 'Liegen die Bilder genau auf den Stickern?'});
    // Zusage zuletzt, wie bei „Passt alles?“ (Adwaita-Regel; Audit 0.4.9, Layout N4).
    d.add_response('streifen', 'Weißer Streifen am Rand');
    d.add_response('doppelt', 'Schrift doppelt oder Streifen im Bild');
    d.add_response('spaeter', 'Später');
    d.add_response('ja', 'Ja, alles sitzt');
    d.set_response_appearance('ja', Adw.ResponseAppearance.SUGGESTED);
    d.default_response = 'ja';
    d.close_response = 'spaeter';
    d.connect('response', (_d, r) => {
      // „Später“ (oder Esc): beim nächsten Druck wieder fragen, das Blatt ist vielleicht noch nicht da (Audit R1, Eltern 15).
      if (r === 'spaeter') return;
      merkeGefragt(drucker, t.id);
      if (r === 'streifen') druckerEinrichten(this.f);
      else if (r === 'doppelt') {
        const h = new Adw.AlertDialog({
          heading: 'Doppelte Schrift oder Streifen',
          body: 'Das kommt vom Drucker, nicht von den Stickern: Der Druckkopf ist nicht mehr genau ausgerichtet, oder eine Düse ist eingetrocknet. '
            + 'Abhilfe am Drucker: „Druckkopf ausrichten“ (oft unter „Wartung“), bei Streifen auch „Druckqualität prüfen“. Danach die Sticker noch einmal drucken.',
        });
        h.add_response('ok', 'Schließen');
        h.present(this.f.win);
      }
    });
    d.present(this.f.win);
  }

}

