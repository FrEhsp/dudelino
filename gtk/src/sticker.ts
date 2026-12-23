// „Sticker drucken“ mit GTK: links Sticker | Aussehen | Papier, rechts das Blatt.
// Gezeichnet wird mit der Sticker-Logik von 0.7.4 (features/stickers), auf der Leinwand (leinwand.ts).
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import GObject from 'gi://GObject';
import Gdk from 'gi://Gdk?version=4.0';
import type { StickerSeitenFelder } from '../typen/felder';
import { batch, effect } from '@preact/signals';
import { canvasesLost } from '../../src/ui/repaint';
import GdkPixbuf from 'gi://GdkPixbuf';
import { catalog, plat, selection, coverUrlFor } from '../../src/app/state';
import { cardItems, extraSelection, isSelected, selectAll } from '../../src/features/cards/items';
import { IMAGE_EXTENSIONS, addLooseStickers, baseKey, looseIdOf, imageBlobOf, isWordSticker, looseStickers, measurePictures, releasePictures, pictureSizes, removeLooseSticker, setLooseSelected, stickerFromCard, stickerItems } from '../../src/features/stickers/content';
import { coverlessOnCard } from '../../src/features/stickers/coverless';
import { cropMarkSegments, gapMarkSegments } from '../../src/core/stickers/pdf';
import { calibration, changedDesign, design, designFor, loadLogoImage, logoImage, ownTemplate, printOptions, printSetup, setLogoImage, setMargin, template, updateDesign, updatePrint, usedSlots, wholeOnCompact } from '../../src/features/stickers/design';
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
import { buildPdf, buildPhotoSheets, buildZip, finishedPreview, logoDrawable, logoTakesColour, printsBlurry, renderKey, renderPreview } from '../../src/features/stickers/pipeline';
import { continueSheet, copiesOf, MAX_COPIES, placeSticker, placement, printPins, resetPlacement, restOfSheet, setCopies, setUsedSlots, sheetItems, startNewSheet, stickerCopies, stickerPins, takeOff, watchSheet } from '../../src/features/stickers/placement';
import { blockedSlots, movedOf, pinsOf, stepSpot } from '../../src/core/stickers/placement';
import { fitKey } from '../../src/core/stickers/fitcheck';
import { activePrinter } from '../../src/features/stickers/printers';
import { loadPrinted, markPrinted, newGroup, printedRecord } from '../../src/features/stickers/printedStore';
import { firstField, matchesSearch, paperName, sheetLine, usedUpTo, withFirstField } from '../../src/features/stickers/summary';
import { BUILTIN_TEMPLATES } from '../../src/core/stickers/templates';
import { slotRects, slotsPerSheet } from '../../src/core/stickers/slots';
import { Leinwand, alsVorschau, fuerDruck, textur } from './leinwand';
import { bildEndungen, kleineTextur } from './bilder';
import { druckDialog, druckerVorladen } from './druck';
import { zuletztGespeichert } from './dienst';
import { spezialkarteDialog } from './spezialkarten';
import { alleCoverDialog, coverDialog, coverVorschlaege, holeBild } from './fachdialoge';
import { takeProposal } from '../../src/features/covers/autoCoverState';
import { startkarte } from './startkarte';
import { SAMPLE, cardSample } from '../../src/features/stickers/StickerPage';
import type { StickerStyle } from '../../src/core/stickers/layout';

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

// Über das PDF-Programm gedruckt, „Sitzt es?“ steht noch aus: Drucker und Papier. Die Frage kam sonst, bevor etwas gedruckt sein konnte (Prüfung 22.12. B8).
const OFFEN_KEY = 'tonuino-studio:sitzt-offen';

// Pfeiltasten auf dem Bogen (wie sheetMove.ts in 0.7.4).
const SCHRITTE = { Left: 'left', Right: 'right', Up: 'up', Down: 'down', KP_Left: 'left', KP_Right: 'right', KP_Up: 'up', KP_Down: 'down', Page_Up: 'prevSheet', Page_Down: 'nextSheet' };

let bogenCss = null;
function bogenStil() {
  if (bogenCss) return;
  bogenCss = new Gtk.CssProvider();
  bogenCss.load_from_string('.fokus-feld { border: 2px solid @accent_color; border-radius: 6px; } .fokus-feld.gehalten { border-width: 4px; background-color: alpha(@accent_bg_color, 0.12); }');
  Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), bogenCss, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
}

// Wie groß das Blatt gezeigt wird: 'breite' (die Vorgabe), 'ganz' oder eine Zahl (1 = so breit wie der Platz).
const ANSICHT_KEY = 'dudelino-blatt-ansicht';
function gemerkteAnsicht(): 'breite' | 'ganz' | number {
  try { const w = localStorage.getItem(ANSICHT_KEY), n = Number(w); return w === 'ganz' ? 'ganz' : n > 0 && n <= 4 ? n : 'breite'; }
  catch { return 'breite'; }
}

/** Ob das System ein Bild öffnen kann (beschädigt, zu groß, oder ein Format ohne Leser). */
async function bildLesbar(blob: Blob): Promise<boolean> {
  try { return !!kleineTextur(new Uint8Array(await blob.arrayBuffer()), 64); } catch { return false; }
}

export interface StickerSeite extends StickerSeitenFelder {}
export class StickerSeite {
  f: any;
  split: Adw.NavigationSplitView;
  blatt = 0;
  laeuft = false;
  zeichnung = 0;
  /** Der Bogen ist noch nicht gezeichnet, weil die Seite nicht zu sehen war (Audit 0.4.5, T8). */
  bogenFehlt = true;
  /** Die Vorschaubilder der Stile warten, bis die Seite zu sehen ist. */
  stilFehlt = false;
  bogenSchluessel = '';
  /** Leeres Feld, auf das der nächste Haken in der Liste seinen Sticker legt. */
  wartendesFeld = null;
  /** Was Strg+Z zurücknimmt: vom Blatt genommen, gelöscht, verschoben, Anzahl und abgezogene Felder. noch(): es gibt noch etwas zurückzunehmen. */
  schritte: { noch: () => boolean; run: () => void; key: string; seit?: () => any }[] = [];
  /** Seit dem letzten Druck: welche Ordner in „Neu“ standen und welche es gab; null: wie der Stand es sagt. */
  neuFest: { neu: Set<string>; alle: Set<string> } | null = null;
  /** Kleine Cover der Auswahlliste, nach Bild-Adresse. */
  kleineCover = new Map<string, any>();

  constructor(f) {
    this.f = f;
    this.split = new Adw.NavigationSplitView({ min_sidebar_width: 340, max_sidebar_width: 420, sidebar_width_fraction: 0.32 });
    this.split.set_sidebar(new Adw.NavigationPage({ child: this.fragen(), title: 'Sticker drucken' }));
    this.split.set_content(new Adw.NavigationPage({ child: this.bogenSeite(), title: 'Blatt' }));
    this.kuerzel();
    // Neue Ordner wählt der Kern von selbst (features/stickers/newFolders.ts, startet mit restoreLooseStickers).
    void loadLogoImage(); void loadAllTitleFaces(); void loadPrinted(); void restoreLooseStickers();
    // Mehrere Änderungen auf einmal: ein Durchgang im Leerlauf.
    const spaeter = (name: string, fn: () => void) => {
      if (this[name]) return;
      this[name] = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { this[name] = 0; fn(); return GLib.SOURCE_REMOVE; });
    };
    effect(() => {
      // Alles, was den Bogen ändert.
      sheetItems.value; design.value; template.value; usedSlots.value; placement.value; restOfSheet.value; logoImage.value; printOptions.value;
      spaeter('_bogenWarten', () => { void this.auffrischen(); void this.stilVorschau(); void measurePictures(stickerItems.peek()).catch(() => undefined); });
    });
    effect(() => {
      design.value; template.value; printOptions.value; printSetup.value; settings.value; logoImage.value; calibration.value;
      spaeter('_optionenWarten', () => this.optionen());
    });
    // „Logo einfärben“ nur, wo es etwas ändert: nicht bei einem JPG und nicht bei einem Schild mit Schrift darauf.
    effect(() => {
      const logo = logoImage.value;
      void logoTakesColour(logo).then((ja) => { if (logoImage.peek() !== logo || this.logoFaerbbar === ja) return; this.logoFaerbbar = ja; this.optionen(); }, () => undefined);
    });
    effect(() => {
      // Auch die Auswahl selbst: „Alle“ und „Keine“ ändern die Häkchen sofort (Audit 0.4.5, A4).
      cardItems.value; looseStickers.value; printedRecord.value; selection.value; extraSelection.value;
      // „Bild zu klein“ hängt an Bildgröße, Stil, Papier und Rand.
      pictureSizes.value; design.value; template.value; printOptions.value; logoImage.value; stickerCopies.value;
      spaeter('_listeWarten', () => this.liste());
    });
    // Eine andere SD-Karte: ihre Ordner haben mit den alten Schritten nichts zu tun.
    effect(() => { catalog.value?.id; this.schritte = []; this.neuFest = null; });
    // Gezeichnet wird erst, wenn die Seite zu sehen ist.
    f.stack?.connect('notify::visible-child-name', () => {
      if (this.sichtbar()) { if (this._freigeben) GLib.source_remove(this._freigeben); this._freigeben = 0; if (this.bogenFehlt) void this.auffrischen(); else if (this.stilFehlt) void this.stilVorschau(); return; }
      if (this.neuFest) { this.neuFest = null; this.liste(); }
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
    // Auch die ausgepackten Cover (nach einem PDF mit 40 Stickern rund 180 MB): die nächste Zeichnung lädt sie neu.
    releasePictures();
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

  // ---------- links: Sticker | Aussehen | Papier ----------
  fragen() {
    this.teile = new Gtk.Stack();
    this.teile.add_titled(this.teilSticker(), 'sticker', 'Sticker');
    this.teile.add_titled(this.teilAussehen(), 'aussehen', 'Aussehen');
    this.teile.add_titled(this.teilPapier(), 'papier', 'Papier');
    // Nur Wörter: bei 340 Pixeln passt „Aussehen“ sonst nicht, und die Reiter oben sehen schon anders aus.
    const kopf = new Adw.HeaderBar({ show_start_title_buttons: false, show_end_title_buttons: false, title_widget: new Gtk.StackSwitcher({ stack: this.teile, valign: Gtk.Align.CENTER }) });
    const tv = new Adw.ToolbarView({ content: this.teile });
    tv.add_top_bar(kopf);
    tv.add_bottom_bar(this.fuss());
    return tv;
  }

  /** Einen der drei Teile öffnen; sonst bleibt offen, was offen war. */
  teil(name: 'sticker' | 'aussehen' | 'papier') { this.teile.visible_child_name = name; }

  // ---------- Teil „Sticker“: was aufs Blatt kommt ----------
  teilSticker() {
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    // Vier Wege, etwas dazuzunehmen: ein Menü oben; ohne SD-Karte und ohne Bilder stehen sie als Zeilen da.
    const wege: [string, string, () => void][] = [
      ['Eigene Bilder …', 'bilder', () => void this.eigeneBilder()],
      ['Cover suchen …', 'cover', () => this.coverSuchen()],
      ['Wort + Piktogramm …', 'worte', () => wortkarteDialog(this.f)],
      ['Spezialkarte …', 'spezial', () => spezialkarteDialog(this.f)],
    ];
    const menue = new Gio.Menu(), aktionen = new Gio.SimpleActionGroup();
    for (const [titel, name, tun] of wege) {
      menue.append(titel, `blatt.${name}`);
      const a = new Gio.SimpleAction({ name });
      a.connect('activate', tun);
      aktionen.add_action(a);
    }
    box.insert_action_group('blatt', aktionen);
    // Suchen (Frank 15.11.: „Bei dem links oben wär ne Suchfunktion auch schön“) und Hinzufügen stehen fest über der Liste.
    this.suche = new Gtk.SearchEntry({ placeholder_text: 'Suchen', hexpand: true });
    this.suche.connect('search-changed', () => this.filtern());
    // Enter: der erste Treffer kommt aufs Blatt (ist er schon da, zeigt es ihn), das Wort ist gleich zum Überschreiben markiert.
    this.suche.connect('activate', () => {
      this.filtern();
      const treffer = this.suche.text.trim() ? this.sichtbareZeilen() : [], z = treffer.find((x) => !x.an());
      if (z) this.schalte(z, true); else if (treffer[0]) this.zeigeAufBlatt(treffer[0].skey);
      this.suche.select_region(0, -1);
    });
    this.suche.connect('stop-search', () => { this.suche.text = ''; this.feldWartet(null); });
    // Strg+A im leeren Suchfeld meint die Liste.
    const imFeld = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
    imFeld.connect('key-pressed', (_c, keyval, _code, state) => { if (this.suche.text || !(state & Gdk.ModifierType.CONTROL_MASK) || (keyval !== Gdk.KEY_a && keyval !== Gdk.KEY_A)) return false; this.alleTreffer(!(state & Gdk.ModifierType.SHIFT_MASK)); return true; });
    this.suche.add_controller(imFeld);
    const hinzu = new Gtk.MenuButton({ child: new Adw.ButtonContent({ icon_name: 'list-add-symbolic', label: 'Hinzufügen' }), menu_model: menue });
    const oben = new Gtk.Box({ spacing: 8, margin_start: 12, margin_end: 12, margin_top: 6 });
    oben.append(this.suche); oben.append(hinzu);
    this.zaehler = new Gtk.Label({ xalign: 0, hexpand: true, ellipsize: 3, css_classes: ['dim-label', 'numeric'] });
    this.alleKnopf = new Gtk.Button({ label: 'Alle', css_classes: ['flat'] });
    this.alleKnopf.connect('clicked', () => this.alleTreffer(true));
    this.keineKnopf = new Gtk.Button({ label: 'Keine', css_classes: ['flat'] });
    this.keineKnopf.connect('clicked', () => this.alleTreffer(false));
    const stand = new Gtk.Box({ spacing: 0, margin_start: 18, margin_end: 12, margin_top: 4, margin_bottom: 4 });
    stand.append(this.zaehler); stand.append(this.alleKnopf); stand.append(this.keineKnopf);
    box.append(oben); box.append(stand);
    this.listenKopf = [oben, stand];

    // Die Liste ist der einzige Roller und nimmt die ganze Höhe (Frank 20.12.2026: Rollen im Rollen nervt).
    const inhalt = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 18, margin_start: 12, margin_end: 12, margin_top: 2, margin_bottom: 18 });
    // Mit dem Zeiger auf einer Zeile nimmt Gtk.ListBox Strg+A sonst für sich, und nichts passiert.
    const inListe = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
    inListe.connect('key-pressed', (_c, keyval, _code, state) => { if (!(state & Gdk.ModifierType.CONTROL_MASK) || (keyval !== Gdk.KEY_a && keyval !== Gdk.KEY_A) || this.f.win.get_focus() instanceof Gtk.Text) return false; this.alleTreffer(!(state & Gdk.ModifierType.SHIFT_MASK)); return true; });
    inhalt.add_controller(inListe);
    const seite = (this.listeRollen = new Gtk.ScrolledWindow({ child: inhalt, vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER }));
    const gruppe = (title: string, description = '') => {
      const g = new Adw.PreferencesGroup({ title, description, visible: false });
      const liste = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'] });
      g.add(liste);
      inhalt.append(g);
      return { g, liste, zeilen: [] };
    };
    this.gruppen = { neu: gruppe('Neu', 'Noch nicht gedruckt'), ordner: gruppe('Ordner'), karten: gruppe('Spezialkarten'), bilder: gruppe('Eigene Bilder') };
    this.nurNeue = new Gtk.Button({ label: 'Nur diese', css_classes: ['flat'], valign: Gtk.Align.CENTER });
    this.nurNeue.connect('clicked', () => batch(() => { this.setzeViele(this.zeilen, false); this.setzeViele(this.gruppen.neu.zeilen, true); }));
    this.gruppen.neu.g.set_header_suffix(this.nurNeue);
    const ohne = new Adw.PreferencesGroup({ visible: false });
    for (const [titel, , tun] of wege) {
      const z = new Adw.ActionRow({ title: titel, activatable: true });
      z.add_prefix(new Gtk.Image({ icon_name: 'list-add-symbolic' }));
      z.connect('activated', tun);
      ohne.add(z);
    }
    inhalt.append(ohne);
    this.ohneBestand = ohne;
    this.nichts = new Adw.PreferencesGroup({ visible: false });
    this.nichts.add(new Gtk.Label({ label: 'Nichts gefunden', css_classes: ['dim-label'], margin_top: 12 }));
    inhalt.append(this.nichts);
    // Umschalt + Klick wählt den Bereich seit dem letzten Klick: die Taste merken, bevor das Häkchen springt.
    const druck = new Gtk.GestureClick({ button: 1, propagation_phase: Gtk.PropagationPhase.CAPTURE });
    druck.connect('pressed', (g) => { this.umschalt = !!(g.get_current_event_state() & Gdk.ModifierType.SHIFT_MASK); });
    seite.add_controller(druck);
    const rechts = new Gtk.GestureClick({ button: 3 });
    rechts.connect('pressed', (_g, _n, x, y) => { const z = this.zeileBei(seite, x, y); if (z) this.zeilenMenue(seite, x, y, z); });
    seite.add_controller(rechts);
    const tasten = new Gtk.EventControllerKey();
    tasten.connect('key-pressed', (_c, keyval, _code, state) => {
      const name = Gdk.keyval_name(keyval), z = this.zeileMitFokus();
      if (!z) return false;
      if ((name === 'Delete' || name === 'KP_Delete') && z.lose) { this.bildLoeschen(z.lose); return true; }
      if (name === 'Menu' || (name === 'F10' && state & Gdk.ModifierType.SHIFT_MASK)) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { const [ok, b] = z.zeile.compute_bounds(seite); if (ok) this.zeilenMenue(seite, b.get_x() + 60, b.get_y() + b.get_height() / 2, z); return GLib.SOURCE_REMOVE; });
        return true;
      }
      return false;
    });
    seite.add_controller(tasten);
    seite.connect('map', () => { void this.coverLaden(); this.rollen(); });
    this.zeilen = [];
    box.append(seite);
    return box;
  }

  /** Strg+F: die Suche über der Liste, was darin steht markiert (main.ts). */
  sucheOeffnen() {
    this.teil('sticker');
    if (this.split.collapsed) this.split.show_content = false;
    if (!this.suche.get_mapped()) return;
    this.suche.grab_focus();
    this.suche.select_region(0, -1);
  }

  /** Von anderswo mit fertiger Auswahl hierher („Sticker drucken“ am Ordner, nach dem Hinzufügen): Liste offen, beim Gewählten. Eigene Bilder gehören nicht dazu. */
  zeigeGewaehlte() {
    setLooseSelected(false);
    this.teil('sticker');
    this.suche.text = '';
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => { const z = this.zeilen.find((x) => x.an()); if (z) this.rolleZu(z.k); return GLib.SOURCE_REMOVE; });
  }

  /** Alt+1/2/3 die Teile, Strg+A alle, Strg+Umschalt+A keine, Strg+Z der letzte Schritt auf dem Blatt. In einem Textfeld bleibt Strg+A beim Text. */
  kuerzel() {
    const c = new Gtk.ShortcutController({ scope: Gtk.ShortcutScope.GLOBAL });
    const taste = (kuerzel: string, tun: () => void) => c.add_shortcut(new Gtk.Shortcut({
      trigger: Gtk.ShortcutTrigger.parse_string(kuerzel),
      action: (Gtk.CallbackAction as any).new(() => { if (!this.split.get_mapped() || this.f.dialogOffen()) return false; tun(); return true; }),
    }));
    (['sticker', 'aussehen', 'papier'] as const).forEach((t, i) => taste(`<Alt>${i + 1}`, () => this.teil(t)));
    taste('<Control>a', () => { this.teil('sticker'); this.alleTreffer(true); });
    taste('<Control><Shift>a', () => { this.teil('sticker'); this.alleTreffer(false); });
    taste('<Control>z', () => { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.schrittZurueck(); return GLib.SOURCE_REMOVE; }); });
    this.split.add_controller(c);
  }

  merke(schritt) { this.schritte.push(schritt); if (this.schritte.length > 50) this.schritte.shift(); }

  /** Den letzten Schritt auf dem Blatt zurücknehmen; was inzwischen anders wieder da ist, wird übersprungen. */
  schrittZurueck() {
    for (let s; (s = this.schritte.pop());) if (s.noch()) { s.run(); if (s.key) this.zeigeAufBlatt(s.key); return; }
  }

  /** Anzahl, abgezogene Felder und Reihenfolge ändern: `tun` ist ein Schritt für Strg+Z. */
  mitSchritt(tun: () => void, key = '') { const seit = watchSheet(); tun(); this.merkeSeit(seit, key); }

  /** Was sich seit `seit` (watchSheet) geändert hat, als ein Schritt; mehrere Klicks auf „+“ zählen zusammen. */
  merkeSeit(seit, key = '') {
    const s = seit();
    if (this.schritte.at(-1)?.seit === seit) this.schritte.pop();
    if (s) this.merke({ key, seit, noch: s.left, run: s.undo });
  }

  /** Strg+Z in einem Menü oder Popover auf der Seite (`w`): dort kommt das Kürzel des Fensters nicht an. */
  zurueckTaste(w, danach?: () => void) {
    const c = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
    c.connect('key-pressed', (_c, keyval, _code, state) => {
      if ((keyval !== Gdk.KEY_z && keyval !== Gdk.KEY_Z) || (state & Gtk.accelerator_get_default_mod_mask()) !== Gdk.ModifierType.CONTROL_MASK) return false;
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.schrittZurueck(); danach?.(); return GLib.SOURCE_REMOVE; });
      return true;
    });
    w.add_controller(c);
  }

  /** Ein Sticker liegt jetzt woanders: Strg+Z legt ihn zurück, solange danach nichts anderes verschoben wurde. */
  merkeVerschoben(vorher, key: string) {
    const nachher = stickerPins.value;
    if (nachher !== vorher) this.merke({ key, noch: () => stickerPins.value === nachher, run: () => { stickerPins.value = vorher; } });
  }

  sichtbareZeilen() { return this.zeilen.filter((z) => z.zeile.visible); }

  /** Die Zeilen auf die Suche eingrenzen, dazu Zähler und Überschriften. */
  filtern() {
    const q = this.suche.text;
    for (const z of this.zeilen) z.zeile.visible = matchesSearch(q, ...z.worte());
    this.stand();
  }

  /** Alle oder keine; bei offener Suche nur die Treffer. */
  alleTreffer(an: boolean) { this.setzeViele(this.sichtbareZeilen(), an); }

  setzeViele(zeilen, an: boolean) {
    const karten = new Set(zeilen.filter((z) => !z.lose).map((z) => z.skey)), lose = new Set(zeilen.filter((z) => z.lose).map((z) => z.lose));
    batch(() => {
      selectAll(cardItems.value.filter((i) => karten.has(i.key)), an);
      if (lose.size) looseStickers.value = looseStickers.value.map((l) => (lose.has(l.id) && !l.off !== an ? { ...l, off: an ? undefined : true } : l));
    });
  }

  /** Eine Zeile von Hand an oder aus; mit Umschalt alle bis zur vorigen. */
  schalte(z, an: boolean) {
    const sicht = this.sichtbareZeilen(), von = this.umschalt ? sicht.findIndex((x) => x.k === this.letzte) : -1, bis = sicht.indexOf(z);
    this.umschalt = false; this.letzte = z.k;
    const alle = von >= 0 && bis >= 0 ? sicht.slice(Math.min(von, bis), Math.max(von, bis) + 1) : [z];
    const ziel = an ? this.wartendesFeld : null;
    this.feldWartet(null);
    this.dazu(ziel, () => this.setzeViele(alle, an));
    // Wo er gelandet ist: das Blatt schlägt dort auf und rahmt ihn kurz.
    if (an) this.zeigeAufBlatt(z.skey);
  }

  /** Etwas aufs Blatt nehmen; mit einem Ziel liegt der erste neue Sticker dort und alle anderen bleiben, wo sie sind (Frank 14.11.). */
  dazu(ziel, tun: () => void) {
    const t = template.value, n = slotsPerSheet(t), vorher = sheetItems.value.map((x) => x.key), pins = pinsOf(vorher, placement.value.spots);
    batch(() => {
      tun();
      if (!ziel || t.output === 'images' || placement.value.pages.length === 0) return;
      const da = new Set(vorher), neu = sheetItems.value.find((x) => !da.has(x.key));
      if (!neu || Object.values(pins).some((p) => p.sheet === ziel.sheet && p.slot === ziel.slot)) return;
      stickerPins.value = movedOf({ ...pins, [neu.key]: ziel }, n, usedSlots.value);
    });
  }

  zeileBei(seite, x: number, y: number) {
    for (let w = seite.pick(x, y, Gtk.PickFlags.DEFAULT); w; w = w.get_parent()) if (w instanceof Gtk.ListBoxRow) return this.zeilen.find((z) => z.zeile === w) ?? null;
    return null;
  }

  zeileMitFokus() {
    for (let w = this.f.win?.get_focus?.(); w; w = w.get_parent()) if (w instanceof Gtk.ListBoxRow) return this.zeilen.find((z) => z.zeile === w) ?? null;
    return null;
  }

  /** Eine Zeile ins Bild rollen, sobald die Liste zu sehen ist. */
  rolleZu(k: string) { this.hin = k; GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => { this.rollen(); return GLib.SOURCE_REMOVE; }); }
  rollen() {
    const z = this.hin && this.zeilen.find((x) => x.k === this.hin), a = this.listeRollen?.vadjustment;
    if (!z || !z.zeile.get_mapped() || !(a?.page_size > 1)) return;
    // Eine neue Zeile hat ihren Platz erst nach dem nächsten Anordnen.
    if (z.zeile.get_height() < 1 || z.zeile.get_width() < 1) { this.rolleZu(this.hin); return; }
    this.hin = '';
    const [ok, b] = z.zeile.compute_bounds(this.listeRollen);
    if (!ok) return;
    const y = b.get_y() + a.value, h = b.get_height();
    // Schon ganz zu sehen: nichts bewegen. Sonst in die Mitte.
    if (b.get_y() >= 0 && b.get_y() + h <= a.page_size) return;
    a.value = Math.max(a.lower, Math.min(a.upper - a.page_size, y - (a.page_size - h) / 2));
  }

  /** Die Zeile zum Sticker unter dem Zeiger; null: keine. */
  zeileZeigen(key: string | null) {
    if (this.gezeigteZeile?.skey === key) return;
    this.gezeigteZeile?.zeile.remove_css_class('gewaehlt');
    this.gezeigteZeile = key ? this.zeilen.find((z) => z.skey === key) ?? null : null;
    this.gezeigteZeile?.zeile.add_css_class('gewaehlt');
  }

  // ---------- Teil „Aussehen“ ----------
  teilAussehen() {
    const seite = new Adw.PreferencesPage();
    const aussehen = new Adw.PreferencesGroup();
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
    this.stile.connect('selected-children-changed', () => { const id = LOOKS[stilWahl()]?.id; if (id && id !== design.value.style) updateDesign({ style: id as StickerStyle }); });
    this.stilZeigen = (li: number) => { if (li >= 0 && stilWahl() !== li) this.stile.select_child(this.stile.get_child_at_index(li)); };
    this.stilZeigen(Math.max(0, LOOKS.findIndex((l) => l.id === design.value.style)));
    const stilZeile = (this.stilZeile = new Adw.PreferencesRow({ activatable: false, selectable: false, child: this.stile }));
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
    this.ganz = wahl('Bild', [{ value: false, label: 'Zugeschnitten' }, { value: true, label: 'Ganz gezeigt' }],
      // Runde und quadratische Sticker haben ihre eigene Wahl: dort gibt es keine Stile (Fund S5).
      () => (kompakt(template.value) ? wholeOnCompact(d()) : d().wholePicture), (v) => updateDesign(kompakt(template.value) ? { wholeCompact: v } : { wholePicture: v }));
    // Bildkarte: das Cover auf weißem Papier oder auf seiner Farbe (Frank 01.12.2026).
    this.papierGrund = wahl('Hintergrund', [{ value: 'paper', label: 'Weiß' }, { value: 'cover', label: 'Coverfarbe' }], () => d().cardGround ?? 'paper', (v) => updateDesign({ cardGround: v }));
    this.dunkel = wahl('Titel auf dem Bild', [{ value: false, label: 'Farbbalken' }, { value: true, label: 'Bild abgedunkelt' }], () => d().darken, (v) => updateDesign({ darken: v }));
    this.titel = schalter('Titel', () => d().showTitle, (v) => updateDesign({ showTitle: v }));
    this.nummer = schalter('Nummer', () => d().showNumber, (v) => updateDesign({ showNumber: v }));
    this.dauer = schalter('Dauer', () => d().showLength !== false, (v) => updateDesign({ showLength: v }));
    // Kassette ohne Streifen mit Reihe und Nummer: nur Cover und Titelfeld (Frank 18.11.2026).
    this.streifen = schalter('Seitenstreifen', () => d().showSpine !== false, (v) => updateDesign({ showSpine: v }));
    this.logo = wahl('Logo', [{ value: 'none', label: 'Ohne' }, { value: 'tonuino', label: 'TonUINO' }, { value: 'text', label: 'Schriftzug' }, { value: 'image', label: 'Eigenes Bild' }], () => d().logo,
      (v) => (v === 'image' && !logoImage.value ? void this.logoLaden() : updateDesign({ logo: v })));
    this.logoText = new Adw.EntryRow({ title: 'Schriftzug', text: d().logoText ?? '' });
    // Was nicht mehr draufkommt, nimmt das Feld nicht an (vorher verschwand der Rest erst nach dem Tippen, Fund S6).
    (this.logoText.get_delegate() as Gtk.Text).max_length = 24;
    this.logoText.connect('changed', () => { const t = this.logoText.text.slice(0, 24); if (t !== d().logoText) updateDesign({ logoText: t }); });
    this.logoBild = new Adw.ActionRow({ title: 'Logo-Bild', use_markup: false });
    const anderes = new Gtk.Button({ label: 'Anderes Bild', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
    anderes.connect('clicked', () => void this.logoLaden());
    const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', tooltip_text: 'Entfernen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
    weg.connect('clicked', () => { void setLogoImage(null); updateDesign({ logo: 'none' }); });
    this.logoBild.add_suffix(anderes); this.logoBild.add_suffix(weg);
    this.einfaerben = schalter('Logo einfärben', () => d().logoTint, (v) => updateDesign({ logoTint: v }));

    // Was auf dem Sticker steht, ist immer zu sehen (Frank 15.11.: „zu viel wichtiges weggeklappt wie Titel und co“).
    for (const r of [this.format, this.papierGrund, this.ganz, this.dunkel, this.titel, this.nummer, this.dauer, this.streifen, this.logo, this.logoText, this.logoBild, this.einfaerben]) aussehen.add(r);
    seite.add(aussehen);
    return seite;
  }

  // ---------- Teil „Papier“ ----------
  teilPapier() {
    const seite = new Adw.PreferencesPage();
    const papier = new Adw.PreferencesGroup();
    this.papier = new Adw.ComboRow({ title: 'Stickerpapier' });
    // Im Aufklappmenü die ganzen Namen, umbrochen statt abgeschnitten (Audit R2, Sticker 9).
    const papierFabrik = new Gtk.SignalListItemFactory();
    papierFabrik.connect('setup', (_f, li: Gtk.ListItem) => {
      const b = new Gtk.Box({ spacing: 6 });
      b.append(new Gtk.Label({ xalign: 0, wrap: true, max_width_chars: 34, width_chars: 20, hexpand: true }));
      b.append(new Gtk.Image({ icon_name: 'object-select-symbolic' }));
      li.set_child(b);
    });
    // Der Haken folgt der Wahl, nicht nur beim ersten Aufklappen (Audit R3, Sticker 6).
    const gebunden = new Set<any>();
    const haken = (li) => { const h = li.child?.get_first_child()?.get_next_sibling(); if (h) h.opacity = li.position === this.papier.selected ? 1 : 0; };
    papierFabrik.connect('bind', (_f, li: Gtk.ListItem) => {
      const l = li.child.get_first_child() as Gtk.Label;
      l.label = (li.item as Gtk.StringObject)?.string ?? '';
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
    this.marken = schalter('Schnittmarken', () => { const p = printOptions.value; return p.cutMarks || p.cutLines; }, (v) => updatePrint({ cutMarks: v }));
    this.randSchluessel = '';
    this.rand = new Adw.ComboRow({ title: 'Weißer Rand' });
    this.rand.connect('notify::selected', () => { const m = this.randListe?.[this.rand.selected]; if (m !== undefined && m !== printOptions.value.marginMm) setMargin(template.value.id, m); });
    this.rueck = wahl('Rückseite', [{ value: 'none', label: 'Keine' }, { value: 'list', label: 'Titelliste' }, { value: 'qr', label: 'QR-Code' }], () => printSetup.value.back ?? 'none', (v) => updatePrint({ back: v }));
    this.rueck.subtitle = 'Beidseitig drucken, an der langen Kante wenden';
    this.ausrichten = new Adw.ActionRow({ title: 'Drucker einrichten …', subtitle: '', activatable: true });
    this.ausrichten.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    this.ausrichten.connect('activated', () => druckerEinrichten(this.f));
    this.sitztZeile = new Adw.ActionRow({ title: 'Sitzt der letzte Druck?', activatable: true, visible: false });
    this.sitztZeile.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    this.sitztZeile.connect('activated', () => this.sitztEs(template.value));
    for (const r of [this.sitztZeile, this.ausrichten, this.rand, this.marken, this.rueck]) papier.add(r);
    seite.add(papier);
    // Seltener: ein Papier, das nicht in der Liste steht. Offen, der Teil hat Platz genug.
    const anderes = new Adw.PreferencesGroup({ title: 'Anderes Papier' });
    for (const r of [this.code, this.codeTreffer, this.eigene]) anderes.add(r);
    seite.add(anderes);
    return seite;
  }

  fuss() {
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
    return fuss;
  }

  /** „Sitzt der letzte Druck?“ nur, solange die Frage für diesen Drucker und dieses Papier offen ist. */
  sitztZeigen() {
    const k = fitKey(activePrinter.value, template.value.id);
    this.sitztZeile.visible = localStorage.getItem(OFFEN_KEY) === k && !gefragt().has(k);
  }

  /** Die Zeilen, die nur manchmal passen, und ihre Werte (wie „Mehr“ in 0.7.4). */
  optionen() {
    const d = design.value, t = template.value, pr = printOptions.value, klein = kompakt(t);
    this.sitztZeigen();
    for (const r of [this.format, this.papierGrund, this.ganz, this.dunkel, this.titel, this.nummer, this.dauer, this.streifen, this.logo, this.einfaerben, this.marken, this.rueck]) r.auffrischen();
    // Stil und Schrift können auch von anderswo kommen (z. B. „Auf Bildkarte stellen“, Audit R2, Sticker 1).
    const li = LOOKS.findIndex((l) => l.id === d.style), si = FONT_CHOICES.findIndex((x) => x.id === d.font);
    this.stilZeigen(li);
    void this.stilVorschau();
    // Rund und quadratisch sehen alle Stile gleich aus: keine Wahl, die nichts ändert (Fund S5).
    this.stilZeile.visible = !klein;
    this.unschaerfe.visible = this.helligkeit.visible = !klein && d.style === 'blur';
    this.unschaerfe.auffrischen(); this.helligkeit.auffrischen();
    this.papierGrund.visible = !klein && d.style === 'bild';
    if (si >= 0 && this.schrift.selected !== si) this.schrift.selected = si;
    this.format.visible = !klein;
    this.ganz.visible = klein || (d.style !== 'full' && d.style !== 'bild');
    // Vollbild has no colour band any more (Frank 17.11.2026: „Ganzes Bild, kein Band“): nothing to choose.
    this.dunkel.visible = false;
    this.titel.visible = !klein;
    // Runde und sehr kleine Sticker zeigen keine Dauer (Audit R2, Sticker 7).
    this.dauer.visible = !klein;
    this.streifen.visible = !klein && d.style === 'tape';
    // Die Dauer steht unter dem Titel: ohne Titel wirkt der Schalter nicht (Audit R3, Sticker 7).
    this.dauer.sensitive = d.showTitle;
    const logoPasst = !klein || compactLogoFits(t.label);
    this.logo.visible = logoPasst;
    this.logoText.visible = logoPasst && d.logo === 'text';
    if (this.logoText.visible && this.logoText.text !== d.logoText) this.logoText.text = d.logoText ?? '';
    this.logoBild.visible = logoPasst && d.logo === 'image' && !!logoImage.value;
    this.logoBild.subtitle = logoImage.value?.name ?? '';
    this.einfaerben.visible = logoPasst && d.logo === 'image' && !!this.logoFaerbbar;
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
    if (m.kind === 'found' && gefunden) {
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
      const [q] = await plat().pickFiles({ multiple: false, extensions: bildEndungen(['png', 'svg', 'jpg', 'jpeg', 'webp']) });
      if (!q) { this.logo.auffrischen(); return; }
      if (q.size > 5 * 1024 * 1024) throw new Error('Das Bild ist größer als 5 MB.');
      const data = await q.read(0, q.size);
      const type = q.name.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : sniffImageType(data);
      if (!type) throw new Error('Kein lesbares Bild (PNG, SVG, JPG).');
      if (!(await logoDrawable({ data, type, name: q.name }))) throw new Error('Das Bild lässt sich nicht öffnen.');
      await setLogoImage({ data, type, name: q.name });
      updateDesign({ logo: 'image' });
    } catch (e) { this.logo.auffrischen(); this.f.meldung(`Das Logo ließ sich nicht laden: ${fehlerText(e)}`, { fehler: true }); }
  }

  liste() {
    const items = cardItems.value, lose = looseStickers.value;
    const ordner = items.filter((i) => i.folder !== undefined), karten = items.filter((i) => i.folder === undefined);
    // „Neu“ steht oben, sobald es daneben auch schon gedruckte Ordner gibt.
    // Nach dem Drucken bleibt die Aufteilung stehen, bis die Seite wieder betreten wird: sonst springt die Liste (22.12.2026).
    const frisch = new Set(newGroup(printedRecord.value, catalog.value?.id, ordner).map((i) => i.key)), fest = this.neuFest;
    const istNeu = (i) => (fest?.alle.has(i.key) ? fest.neu.has(i.key) : frisch.has(i.key));
    const karte = (it) => {
      const finde = () => cardItems.value.find((c) => c.key === it.key) ?? it;
      const url = it.folder !== undefined ? coverUrlFor(it.folder) : undefined;
      const titel = it.folder !== undefined ? `${nr2(it.folder)}  ${it.title}` : it.title;
      return { k: 'c:' + it.key, sig: JSON.stringify([titel, url ?? '']), baue: () => this.zeile({
        k: 'c:' + it.key, skey: it.key, titel, untertitel: '', symbol: it.folder !== undefined ? 'folder-music-symbolic' : 'starred-symbolic', bildUrl: url,
        an: () => isSelected(finde()), worte: () => { const s = stickerFromCard(finde()); return [titel, s.title, s.subtitle, s.series, s.detail, s.byline]; },
      }) };
    };
    const bild = (l) => ({ k: 'l:' + l.id, sig: JSON.stringify([l.title, l.url, isWordSticker(l)]), baue: () => this.zeile({
      k: 'l:' + l.id, skey: 'l:' + l.id, lose: l.id, titel: l.title || 'Eigenes Bild', untertitel: isWordSticker(l) ? 'Wortkarte' : '', symbol: 'image-x-generic-symbolic', bildUrl: l.url,
      an: () => !looseStickers.value.find((x) => x.id === l.id)?.off, worte: () => { const x = looseStickers.value.find((y) => y.id === l.id) ?? l; return [x.title, x.artist]; },
    }) });
    const g = this.gruppen;
    const vorher = new Set(this.zeilen.map((z) => z.k));
    const neu = [
      this.fuelle(g.neu, ordner.filter(istNeu).map(karte)),
      this.fuelle(g.ordner, ordner.filter((i) => !istNeu(i)).map(karte)),
      this.fuelle(g.karten, karten.map(karte)),
      this.fuelle(g.bilder, lose.map(bild)),
    ].some(Boolean);
    const nochNie = ordner.some((i) => istNeu(i) && frisch.has(i.key));
    g.neu.g.description = nochNie || !fest ? 'Noch nicht gedruckt' : 'Gerade gedruckt';
    if (neu) {
      this.zeilen = Object.values(g).flatMap((x: any) => x.zeilen);
      // Weitere Karten eines Ordners (eine Folge, ein Titel) sind keine Spezialkarten.
      g.karten.g.title = karten.some((i) => i.data.folder) ? 'Weitere Karten' : 'Spezialkarten';
      const urls = new Set(this.zeilen.map((z) => z.bildUrl));
      for (const k of [...this.kleineCover.keys()]) if (!urls.has(k)) this.kleineCover.delete(k);
      if (this.teile.get_mapped()) void this.coverLaden();
      // Gerade dazugekommen (dieselbe SD-Karte): dorthin rollen, bei einem Bild oder einer Spezialkarte auch aus „Aussehen“ heraus.
      const kid = catalog.value?.id ?? '';
      if (this.listenKarte === kid) {
        const dazu = this.zeilen.filter((z) => !vorher.has(z.k)), erste = dazu.find((z) => z.lose || z.skey.startsWith('x:')) ?? dazu[0];
        if (erste && (erste.lose || erste.skey.startsWith('x:'))) this.teil('sticker');
        if (erste && dazu.length < this.zeilen.length) { if (this.suche.text) this.suche.text = ''; this.rolleZu(erste.k); }
      }
      this.listenKarte = kid;
    }
    const setup = this.einrichtung();
    const unscharf = new Set(stickerItems.value.filter((i) => { try { return printsBlurry(i, setup); } catch { return false; } }).map((i) => i.key));
    for (const z of this.zeilen) {
      const an = z.an(), n = an ? copiesOf(z.skey) : 1;
      if (z.haken.active !== an) z.haken.active = an;
      z.stift.visible = an;
      z.klein.visible = an && unscharf.has(z.skey);
      z.anzahl.visible = n > 1; z.anzahl.label = `${n} ×`;
    }
    this.filtern();
  }

  /** Eine Gruppe auf die gewünschten Zeilen bringen; true: es hat sich etwas geändert. Was gleich bleibt, bleibt stehen, damit
   *  die Liste nicht springt und der nächste Klick das gemeinte Häkchen trifft. */
  fuelle(g, soll: { k: string; sig: string; baue: () => any }[]): boolean {
    const schluessel = soll.map((s) => s.k + s.sig).join('\n');
    if (schluessel === g.schluessel) return false;
    g.schluessel = schluessel;
    const alt = g.zeilen, altNach = new Map<string, any>(alt.map((z) => [z.k, z]));
    const bleibt = soll.filter((s) => altNach.get(s.k)?.sig === s.sig).map((s) => s.k);
    // Nur wiederverwenden, wenn die Reihenfolge gleich bleibt; sonst alles neu.
    const gleich = alt.map((z) => z.k).filter((k) => bleibt.includes(k)).join('\n') === bleibt.join('\n');
    const bleibtSet = new Set(gleich ? bleibt : []);
    const fokus = this.f.win?.get_focus?.();
    let fokusStelle = -1;
    for (const [i, z] of alt.entries()) {
      if (bleibtSet.has(z.k)) continue;
      if (fokus && (fokus === z.zeile || fokus.is_ancestor(z.zeile))) fokusStelle = i;
      if (this.gezeigteZeile === z) this.gezeigteZeile = null;
      g.liste.remove(z.zeile);
    }
    g.zeilen = soll.map((s, i) => {
      if (bleibtSet.has(s.k)) return altNach.get(s.k);
      const z = Object.assign(s.baue(), { sig: s.sig });
      g.liste.insert(z.zeile, i);
      return z;
    });
    // Stand der Fokus in einer entfernten Zeile: die Zeile an derselben Stelle bekommt ihn (statt der ersten der Liste).
    if (fokusStelle >= 0 && g.zeilen.length) g.zeilen[Math.min(fokusStelle, g.zeilen.length - 1)].zeile.grab_focus();
    return true;
  }

  zeile(o: { k: string; skey: string; lose?: string; titel: string; untertitel: string; symbol: string; bildUrl?: string; an: () => boolean; worte: () => (string | undefined)[] }) {
    // Die ganze Zeile schaltet, auch mit Leertaste und Enter; ein Halt je Zeile für Tab und Pfeile.
    const haken = new Gtk.CheckButton({ valign: Gtk.Align.CENTER, focusable: false });
    const zeile = new Adw.ActionRow({ title: o.titel, subtitle: o.untertitel, activatable_widget: haken, use_markup: false, title_lines: 2 });
    const bild = new Gtk.Image({ icon_name: o.symbol, pixel_size: 32, css_classes: ['dim-label'] });
    zeile.add_prefix(bild);
    zeile.add_prefix(haken);
    // „Bild zu klein“ (wie StickerPage.tsx in 0.7.4), Anzahl und Stift nur an gewählten Zeilen.
    const klein = new Gtk.Label({ label: 'Bild zu klein', valign: Gtk.Align.CENTER, visible: false, css_classes: ['warning', 'caption-heading'] });
    const anzahl = new Gtk.Label({ valign: Gtk.Align.CENTER, visible: false, css_classes: ['numeric', 'heading'] });
    const stift = new Gtk.Button({ icon_name: 'document-edit-symbolic', tooltip_text: 'Sticker anpassen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
    stift.connect('clicked', () => { const s = stickerItems.value.find((x) => x.key === o.skey); if (s) this.anpassen(s); });
    for (const w of [klein, anzahl, stift]) zeile.add_suffix(w);
    if (o.lose) {
      const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', tooltip_text: 'Löschen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
      weg.connect('clicked', () => this.bildLoeschen(o.lose));
      zeile.add_suffix(weg);
    }
    const z = { ...o, zeile, haken, stift, klein, anzahl, bild };
    haken.connect('toggled', () => { if (haken.active !== o.an()) this.schalte(z, haken.active); });
    // Zeile und Sticker gehören sichtbar zusammen: der Zeiger auf der Zeile rahmt den Sticker auf dem Blatt.
    const zeiger = new Gtk.EventControllerMotion();
    zeiger.connect('enter', () => { this.zeigerAuf = o.skey; this.rahme?.(o.skey); });
    zeiger.connect('leave', () => { this.zeigerAuf = ''; this.rahme?.(null); });
    zeile.add_controller(zeiger);
    return z;
  }

  /** Zähler, Überschriften und was ohne Bestand oder ohne Treffer dasteht. */
  stand() {
    const sucht = !!this.suche.text.trim(), sicht = this.sichtbareZeilen(), n = this.zeilen.filter((z) => z.an()).length, alle = this.zeilen.length;
    // Mehrfach gedruckt: wie viele Sticker es sind.
    const sticker = sheetItems.value.length, sorte = this.zeilen.every((z) => !z.an() || z.skey.startsWith('f')) ? 'Ordner' : 'gewählt';
    this.zaehler.label = sucht ? `${sicht.length === 1 ? '1 Treffer' : `${sicht.length} Treffer`} · ${n} gewählt` : sticker !== n ? `${n} ${sorte} · ${sticker} Sticker` : `${n} von ${alle} gewählt`;
    for (const w of this.listenKopf) w.visible = alle > 0;
    this.ohneBestand.visible = !alle;
    this.nichts.visible = alle > 0 && !sicht.length;
    this.alleKnopf.sensitive = sicht.some((z) => !z.an());
    this.keineKnopf.sensitive = sicht.some((z) => z.an());
    const g = this.gruppen, da = [];
    for (const x of Object.values(g) as any[]) { x.g.visible = x.zeilen.some((z) => z.zeile.visible); if (x.zeilen.length) da.push(x); }
    // Nur eine Sorte: die Überschrift sagt nichts.
    if (da.length === 1 && da[0] === g.ordner) g.ordner.g.title = ''; else g.ordner.g.title = 'Ordner';
    this.nurNeue.visible = n !== g.neu.zeilen.length || !g.neu.zeilen.every((z) => z.an());
  }

  /** Ein eigenes Bild löschen, mit „Rückgängig“: es kommt mit Text, Farbe und Platz zurück. */
  bildLoeschen(id: string) {
    const i = looseStickers.value.findIndex((l) => l.id === id), l = looseStickers.value[i];
    if (!l) return;
    const pins = stickerPins.value, n = copiesOf(`l:${id}`);
    removeLooseSticker(id);
    const noch = () => !looseStickers.value.some((x) => x.id === id);
    const run = () => batch(() => {
      if (!noch()) return;
      const liste = [...looseStickers.value];
      liste.splice(Math.min(i, liste.length), 0, { ...l, url: URL.createObjectURL(l.blob) });
      looseStickers.value = liste;
      if (n > 1) setCopies(`l:${id}`, n);
      if (pins) stickerPins.value = pins;
    });
    this.merke({ key: `l:${id}`, noch, run });
    this.f.meldung(`„${l.title}“ gelöscht`, { fehler: false, aktion: { label: 'Rückgängig', run } });
  }

  /** Einen Sticker vom Blatt: ein Exemplar von mehreren (oder alle), ein eigenes Bild ganz, ein Ordner nur ohne Haken. */
  vomBlatt(it, alle = false) {
    const key = baseKey(it), n = copiesOf(key), l = looseIdOf(it);
    if (l && (alle || n < 2)) { this.bildLoeschen(l); return; }
    if (!stickerItems.value.some((x) => x.key === key)) return;
    const run = takeOff(it, alle);
    this.merke({ key, noch: () => copiesOf(key) < n || !stickerItems.value.some((x) => x.key === key), run });
  }

  // ---------- Menüs an Zeile, Sticker und leerem Feld ----------
  /**
   * Ein Menü je Fläche, das an ihr hängen bleibt: ein nach dem Schließen abgehängtes Menü brachte GTK beim nächsten
   * Tastendruck zum Absturz (gdk_surface_request_motion, Audit R2, N1).
   */
  menueZeigen(an, x: number, y: number, abschnitte: any[][]) { // ein Punkt: [Text, tun] oder ein eigenes Bedienteil
    const m = new Gio.Menu(), g = new Gio.SimpleActionGroup();
    let nr = 0;
    const eigene = [];
    const punkt = (menue, inhalt) => {
      const name = `p${nr++}`;
      if (inhalt instanceof Gtk.Widget) {
        const i = new Gio.MenuItem();
        i.set_attribute_value('custom', GLib.Variant.new_string(name));
        menue.append_item(i); eigene.push([inhalt, name]);
        return;
      }
      const [text, tun] = inhalt;
      const a = new Gio.SimpleAction({ name });
      a.connect('activate', tun);
      g.add_action(a);
      menue.append(text, `punkt.${name}`);
    };
    for (const l of abschnitte) { const s = new Gio.Menu(); for (const p of l.filter(Boolean)) punkt(s, p); if (s.get_n_items()) m.append_section(null, s); }
    let p = an._menue;
    if (!p) {
      p = an._menue = new Gtk.PopoverMenu({ has_arrow: true });
      p.set_parent(an);
      this.zurueckTaste(p, () => { for (const w of p._eigene) w._zurueck?.(); });
      if (an === this.bild) p.connect('closed', () => { if (this.bild.get_mapped() && !this.wartendesFeld) this.bild.grab_focus(); });
    }
    p.menu_model = m;
    p._eigene = eigene.map(([w]) => w);
    for (const [w, name] of eigene) p.add_child(w, name);
    p.insert_action_group('punkt', g);
    p.pointing_to = new Gdk.Rectangle({ x: Math.round(x), y: Math.round(y), width: 1, height: 1 });
    // GTK zieht die Trennstriche erst im Leerlauf ein; vorher geöffnet, ist das Menü um sie zu niedrig.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE + 10, () => { if (an.get_mapped()) p.popup(); return GLib.SOURCE_REMOVE; });
  }

  /** „Anzahl“ gleich im Menü, daneben so viele, wie auf die Blätter noch passen. */
  anzahlMenue(key: string) {
    const n = copiesOf(key), t = template.value, proBlatt = slotsPerSheet(t), pages = placement.value.pages.length;
    const voll = Math.min(MAX_COPIES, n + pages * proBlatt - blockedSlots(proBlatt, usedSlots.value).size - sheetItems.value.length);
    const zeile = new Gtk.Box({ spacing: 18, margin_start: 12, margin_end: 6 });
    const zahl = new Gtk.SpinButton({ adjustment: new Gtk.Adjustment({ lower: 1, upper: MAX_COPIES, step_increment: 1, value: n }), width_chars: 2, valign: Gtk.Align.CENTER });
    zahl.update_property([Gtk.AccessibleProperty.LABEL], ['Anzahl']);
    // Solange das Menü offen ist, ein Schritt für Strg+Z; nach dem Zurücknehmen beginnt der nächste.
    let seit = watchSheet();
    zahl.connect('value-changed', () => { const w = Math.round(zahl.value); if (w === copiesOf(key)) return; setCopies(key, w); this.merkeSeit(seit, key); this.zeigeAufBlatt(key); });
    zeile._zurueck = () => { zahl.value = copiesOf(key); seit = watchSheet(); };
    zeile.append(new Gtk.Label({ label: 'Anzahl', xalign: 0, hexpand: true })); zeile.append(zahl);
    return [zeile, voll > n && proBlatt > 1 && t.output !== 'images' && ['Blatt füllen', () => { this.mitSchritt(() => setCopies(key, voll), key); this.zeigeAufBlatt(key); }]];
  }

  zeilenMenue(seite, x: number, y: number, z) {
    const s = stickerItems.value.find((i) => i.key === z.skey);
    this.menueZeigen(seite, x, y, [
      s ? [['Anpassen …', () => this.anpassen(s)], ...this.anzahlMenue(z.skey)] : [],
      [['Nur diesen wählen', () => batch(() => { this.setzeViele(this.zeilen, false); this.setzeViele([z], true); })]],
      z.lose ? [['Löschen', () => this.bildLoeschen(z.lose)]] : [],
    ]);
  }

  stickerMenue(x: number, y: number, nr: number, it) {
    const mehrere = copiesOf(baseKey(it)) > 1, lose = looseIdOf(it);
    this.zeileZeigen(baseKey(it));
    this.menueZeigen(this.bild, x, y, [
      [['Anpassen …', () => this.anpassen(it)], ...this.anzahlMenue(baseKey(it))],
      [mehrere && ['Einen wegnehmen', () => this.vomBlatt(it)], lose ? ['Löschen', () => this.bildLoeschen(lose)] : ['Vom Blatt nehmen', () => this.vomBlatt(it, true)]],
      this.abgezogenMenue(nr),
    ]);
  }

  /** Was auf dem angefangenen Blatt schon weg ist: ein Feld oder alle bis hier. Nur auf dem ersten Blatt. */
  abgezogenMenue(nr: number) {
    const n = slotsPerSheet(template.value), weg = usedSlots.value;
    if (this.blatt !== 0 || n < 2 || template.value.output === 'images') return [];
    if (weg.includes(nr)) return [['Wieder frei', () => this.feldUmschalten(nr)], weg.length > 1 && ['Alle Felder wieder frei', () => this.mitSchritt(() => setUsedSlots([]))]];
    return [nr > 0 && nr < n - 1 && ['Bis hier abgezogen', () => this.mitSchritt(() => setUsedSlots(usedUpTo(usedSlots.value, nr)))], [nr > 0 && nr < n - 1 ? 'Nur dieses abgezogen' : 'Schon abgezogen', () => this.feldUmschalten(nr)]];
  }

  /** Leeres Feld: etwas dazunehmen, genau hierhin, oder als abgezogen vermerken (Frank 13.11.). */
  leeresFeldMenue(x: number, y: number, nr: number) {
    const frei = this.blatt !== 0 || !usedSlots.value.includes(nr), ziel = { sheet: this.blatt, slot: nr };
    this.menueZeigen(this.bild, x, y, [
      frei ? [this.zeilen.some((z) => !z.an()) && ['Aus der Liste …', () => { this.feldWartet(ziel); this.sucheOeffnen(); }], ['Cover suchen …', () => this.coverSuchen(ziel)], ['Eigenes Bild …', () => void this.eigeneBilder(ziel)]] : [],
      this.abgezogenMenue(nr),
    ]);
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
            t = kleineTextur(bytes, px);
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
    const nummern = ohne.map((t) => t.folder), da = coverVorschlaege(nummern), einer = ohne.length === 1 && da.length === 1 ? da[0] : null;
    const so = drucken ? 'So drucken' : 'So speichern', treffer = einer?.candidates[0];
    const ohneText = ohneCoverText(ohne.map((t) => stickerItems.value.find((i) => i.folder === t.folder)).filter(Boolean).map((i) => (kompakt(template.value) ? 'blur' : designFor(i, design.value).style)));
    const d = new Adw.AlertDialog(einer
      ? { heading: `Cover-Vorschlag für „${ohne[0].title}“`, body: [treffer.title, treffer.artist].filter(Boolean).join(' · ') }
      : { heading: ohne.length === 1 ? 'Ein Sticker ohne Cover' : `${ohne.length} Sticker ohne Cover`, body: da.length ? (da.length === 1 ? 'Für einen gibt es einen Cover-Vorschlag.' : `Für ${da.length === ohne.length ? 'alle' : da.length} gibt es Cover-Vorschläge.`) : ohneText });
    // Was nebenher gefunden ist, steht gleich in der Frage (Bewertung 22.12. E).
    if (da.length) {
      const bilder = new Gtk.Box({ spacing: 8, halign: Gtk.Align.CENTER }), px = einer ? 160 : 72;
      for (const v of da.slice(0, 4)) { const b = this.f.festesBild({ css_classes: ['card'], tooltip_text: v.title }, px, px); bilder.append(b); void holeBild(v.candidates[0].thumbUrl, b).then((ok) => { if (!ok) b.visible = false; }); }
      d.extra_child = bilder;
    }
    d.add_response('abbrechen', 'Abbrechen');
    d.add_response('so', einer ? 'Ohne Cover' : so);
    d.add_response('suchen', einer ? 'Anderes suchen' : da.length ? 'Vorschläge ansehen' : 'Cover suchen');
    if (einer) d.add_response('nehmen', 'Übernehmen');
    const haupt = einer ? 'nehmen' : 'suchen';
    d.set_response_appearance(haupt, Adw.ResponseAppearance.SUGGESTED);
    d.default_response = haupt; d.close_response = 'abbrechen';
    d.connect('response', (_d, r) => {
      if (r === 'so') weiter();
      else if (r === 'suchen') { if (einer) coverDialog(this.f, einer.folder, einer.title); else alleCoverDialog(this.f, nummern); }
      else if (r === 'nehmen') void this.vorschlagNehmen(einer.folder, treffer.id).then((ok) => { if (ok) weiter(); });
    });
    d.present(this.f.win);
  }

  /** Den Cover-Vorschlag laden und auf die SD-Karte schreiben; danach geht es mit Drucken oder Speichern weiter. */
  async vorschlagNehmen(nr: number, id: string): Promise<boolean> {
    if (this.laeuft) return false;
    let ok = false;
    this.druckKnopf.sensitive = this.speicherKnopf.sensitive = false;
    this.fortschritt.visible = true; this.fortschritt.fraction = 0; this.fortschritt.text = 'Cover wird geladen';
    try { ok = await takeProposal(nr, id); if (!ok) this.f.meldung('Das Cover ließ sich nicht speichern.', { fehler: true }); }
    catch (e) { this.f.meldung(`Das Cover ließ sich nicht laden: ${fehlerText(e)}`, { fehler: true }); }
    this.fortschritt.visible = false;
    await this.auffrischen();
    return ok;
  }

  /** Cover suchen ohne SD-Karte: das Bild kommt mit Titel, Interpret und Länge des Albums als eigener Sticker dazu. */
  coverSuchen(ziel?: { sheet: number; slot: number }) {
    coverDialog(this.f, 0, '', (bild, titel, info) => {
      const endung = /png/.test(bild.mimeType) ? 'png' : 'jpg';
      const name = `${titel.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${endung}`;
      this.dazu(ziel, () => addLooseStickers([{ name, title: titel, artist: info?.artist, length: info?.length, pictogram: bild.source === 'ARASAAC', blob: new Blob([bild.data as BlobPart], { type: bild.mimeType }) }]));
    });
  }

  async eigeneBilder(ziel?: { sheet: number; slot: number }) {
    try {
      const q = await plat().pickFiles({ multiple: true, extensions: bildEndungen(IMAGE_EXTENSIONS) });
      const bilder = q.filter((s) => IMAGE_EXTENSIONS.includes(s.name.split('.').pop()?.toLowerCase() ?? ''));
      if (!bilder.length) return;
      const alle = await Promise.all(bilder.map(async (s) => ({ name: s.name, blob: await imageBlobOf(s) })));
      // Was sich nicht öffnen lässt, käme sonst ohne ein Wort als Sticker ohne Bild auf das Blatt.
      const dateien = [], kaputt = [];
      for (const x of alle) ((await bildLesbar(x.blob)) ? dateien : kaputt).push(x);
      if (kaputt.length) this.f.meldung(kaputt.length === 1 ? `„${kaputt[0].name}“ ließ sich nicht öffnen` : `${kaputt.length} Bilder ließen sich nicht öffnen: ${kaputt.map((x) => x.name).join(', ')}`, { fehler: true });
      if (!dateien.length) return;
      let doppelt = 0;
      this.dazu(ziel, () => { doppelt = addLooseStickers(dateien.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }))); });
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
    // Startet so breit wie der Platz (wie 0.7.4), dann scrollen, danach so groß wie zuletzt. Zoomen mit den Knöpfen, Strg + Mausrad oder zwei Fingern.
    this.bild = new Gtk.Picture({ content_fit: Gtk.ContentFit.CONTAIN, can_shrink: true, halign: Gtk.Align.CENTER, valign: Gtk.Align.START, margin_top: 12, margin_bottom: 18, margin_start: 18, margin_end: 18, css_classes: ['card'] });
    this.zoom = 1; // 1 = so breit wie der Platz
    this.ansicht = gemerkteAnsicht();
    // Über dem Blatt: der gezogene Sticker und das Zielfeld (beim Verschieben), sonst leer.
    // Die Klammer hält das Blatt so breit wie gezeigt: das Bild selbst wäre sonst so breit wie gezeichnet (Audit R2, Sticker 13).
    this.klammer = new Adw.Clamp({ child: this.bild, maximum_size: 10000, tightening_threshold: 10000 });
    this.ebene = new Gtk.Overlay({ child: this.klammer, halign: Gtk.Align.CENTER, valign: Gtk.Align.START });
    const rollen = new Gtk.ScrolledWindow({ hexpand: true, vexpand: true, child: this.ebene, hscrollbar_policy: Gtk.PolicyType.AUTOMATIC });
    let platz = 0;
    // Das ganze Blatt, so dass es in den Platz passt (weiter hinaus geht es nicht), und die Vorgabe: so breit wie der
    // Platz, im großen Fenster aber nur so groß, dass drei Reihen zu sehen sind.
    const stufen = (w: number, h: number) => {
      const t = template.value, felder = slotRects(t).slice(0, 3 * t.grid.cols);
      const hoch = (mm: number, rand: number) => Math.min(1, ((h - rand) / mm) * t.page.widthMm / (w - 36));
      const ganz = hoch(t.page.heightMm, 30);
      return { ganz, breite: Math.max(ganz, hoch(Math.max(...felder.map((r) => r.y + r.height)), 20)) };
    };
    const zoomStufe = (w: number, h: number) => { const s = stufen(w, h); return typeof this.ansicht === 'number' ? Math.max(s.ganz, this.ansicht) : s[this.ansicht]; };
    const passen = () => {
      const w = rollen.get_width(), h = rollen.get_height();
      if (w < 50 || !this.masse) return;
      const { pw, ph } = this.masse;
      const { ganz, breite: vorgabe } = stufen(w, h);
      this.zoom = zoomStufe(w, h);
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
      const istGanz = this.zoom <= ganz + 0.01;
      passt.tooltip_text = istGanz ? 'Große Ansicht' : 'Ganzes Blatt';
      passt.sensitive = !istGanz || vorgabe > ganz + 0.01;
      // Der Rahmen des Feldes folgt, sobald das Bild seine neue Größe hat.
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { this.zeigeFokus?.(); return GLib.SOURCE_REMOVE; });
    };
    this.passen = passen;
    // Wie fein gezeichnet werden muss, schon vor dem ersten Bild (sonst erst weich, dann scharf; Audit R1, Layout 9).
    this.zielJetzt = () => {
      const w = rollen.get_width(), h = rollen.get_height(), t = template.value;
      if (w < 50 || h < 50) return 0;
      const breite = Math.max(100, Math.round((w - 36) * zoomStufe(w, h)));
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
    const zeige = (ansicht: 'breite' | 'ganz' | number) => {
      this.ansicht = ansicht; passen();
      try { localStorage.setItem(ANSICHT_KEY, String(ansicht)); } catch { /* dann gilt es nur für jetzt */ }
    };
    const aufStufe = (z: number) => zeige(z <= stufen(rollen.get_width(), rollen.get_height()).ganz + 0.01 ? 'ganz' : Math.min(4, z));
    const zoome = (f: number) => aufStufe(this.zoom * f);
    const knoepfe = new Gtk.Box({ css_classes: ['linked'], valign: Gtk.Align.CENTER });
    const raus = new Gtk.Button({ icon_name: 'zoom-out-symbolic', tooltip_text: 'Kleiner' });
    const passt = new Gtk.Button({ icon_name: 'zoom-fit-best-symbolic' });
    const rein = new Gtk.Button({ icon_name: 'zoom-in-symbolic', tooltip_text: 'Größer' });
    raus.connect('clicked', () => zoome(1 / 1.25)); rein.connect('clicked', () => zoome(1.25)); passt.connect('clicked', () => zeige(this.zoom <= stufen(rollen.get_width(), rollen.get_height()).ganz + 0.01 ? 'breite' : 'ganz'));
    knoepfe.append(raus); knoepfe.append(passt); knoepfe.append(rein);
    const rad = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL });
    rad.connect('scroll', (c, _dx, dy) => { if (!(c.get_current_event_state() & Gdk.ModifierType.CONTROL_MASK)) return false; zoome(dy < 0 ? 1.1 : 1 / 1.1); return true; });
    rad.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
    rollen.add_controller(rad);
    const finger = new Gtk.GestureZoom();
    let vorher = 1;
    finger.connect('begin', () => (vorher = this.zoom));
    finger.connect('scale-changed', (_g, f) => aufStufe(vorher * f));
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
    // Oben rechts auf dem Sticker unter dem Zeiger: das Menü wie beim Rechtsklick und X (wie 0.7.4, Frank 13.11.): eigene Bilder löschen, Ordner vom Bogen nehmen.
    const mehr = new Gtk.Button({ icon_name: 'view-more-symbolic', tooltip_text: 'Mehr', css_classes: ['circular', 'osd'] });
    const kreuz = new Gtk.Button({ icon_name: 'window-close-symbolic', css_classes: ['circular', 'osd'] });
    const weg = new Gtk.Box({ spacing: 4, halign: Gtk.Align.START, valign: Gtk.Align.START, visible: false });
    weg.append(mehr); weg.append(kreuz);
    this.ebene.add_overlay(weg);
    let wegFuer = null, wegFeld = 0;
    kreuz.connect('clicked', () => { const it = wegFuer; weg.visible = false; wegFuer = null; if (!it) return; this.vomBlatt(it); });
    mehr.connect('clicked', () => {
      if (!wegFuer) return;
      const [ok, p] = mehr.compute_point(this.bild, new Graphene.Point({ x: mehr.get_width() / 2, y: mehr.get_height() }));
      this.fokusAuf?.(wegFeld);
      if (ok) this.stickerMenue(p.x, p.y, wegFeld, wegFuer);
    });
    const zeigeWeg = (ex: number, ey: number) => {
      if (zug?.von || !this.masse) { weg.visible = false; this.zeileZeigen(null); return; }
      const [, p] = this.ebene.compute_point(this.bild, new Graphene.Point({ x: ex, y: ey }));
      const feld = this.feldAn(p.x, p.y);
      const it = feld ? (placement.value.pages[this.blatt] ?? [])[feld.index] : null;
      this.zeileZeigen(it ? baseKey(it) : null);
      if (!it) { weg.visible = false; return; }
      const r = this.feldRechteck(feld);
      const [, q] = this.bild.compute_point(this.ebene, new Graphene.Point({ x: r.wx + r.pw * r.s, y: r.wy }));
      // Auf sehr kleinen Stickern bleibt nur das X, sonst wäre der Sticker nicht mehr zu treffen.
      mehr.visible = r.pw * r.s > 110;
      weg.margin_start = Math.max(0, Math.round(q.x - (mehr.visible ? 78 : 40))); weg.margin_top = Math.round(q.y + 6);
      kreuz.tooltip_text = copiesOf(baseKey(it)) > 1 ? 'Einen wegnehmen' : looseIdOf(it) ? 'Löschen' : 'Vom Blatt nehmen';
      wegFuer = it; wegFeld = feld.index; weg.visible = true;
    };
    const ueberBogen = new Gtk.EventControllerMotion();
    let zeiger = null;
    ueberBogen.connect('motion', (_c, x, y) => { zeiger = [x, y]; zeigeWeg(x, y); });
    // Unter dem ruhenden Zeiger liegt nach einer Änderung vielleicht ein anderer Sticker oder keiner.
    this.zeigerNeu = () => { if (zeiger) zeigeWeg(zeiger[0], zeiger[1]); };
    ueberBogen.connect('leave', () => { zeiger = null; weg.visible = false; this.zeileZeigen(null); });
    this.ebene.add_controller(ueberBogen);
    const legeAuf = (w, r) => { const [, p] = this.bild.compute_point(this.ebene, new Graphene.Point({ x: r.wx, y: r.wy })); w.margin_start = Math.max(0, Math.round(p.x)); w.margin_top = Math.max(0, Math.round(p.y)); w.width_request = Math.round(r.pw * r.s); w.height_request = Math.round(r.ph * r.s); };
    // Rahmen um einen Sticker (alle seine Exemplare auf diesem Blatt): Zeiger auf seiner Zeile, oder kurz, wenn er dazukommt.
    const rahmen = [];
    let rahmenUhr = 0;
    const rahmeFelder = (felder) => {
      while (rahmen.length < felder.length) { const b = new Gtk.Box({ halign: Gtk.Align.START, valign: Gtk.Align.START, can_target: false, css_classes: ['ziel-feld'] }); rahmen.push(b); this.ebene.add_overlay(b); }
      rahmen.forEach((b, i) => { b.visible = i < felder.length; if (felder[i]) legeAuf(b, felder[i]); });
    };
    this.rahme = (key: string | null, dauer = 0) => {
      if (rahmenUhr) { GLib.source_remove(rahmenUhr); rahmenUhr = 0; }
      const da = key && this.masse && this.inhalt.visible_child_name === 'bogen' ? placement.value.pages[this.blatt] ?? [] : [];
      const felder = slotRects(template.value).filter((r) => da[r.index] && baseKey(da[r.index]) === key).map((r) => this.feldRechteck(r));
      rahmeFelder(felder);
      if (dauer && felder.length) {
        const r = felder[0], [, p] = this.bild.compute_point(this.ebene, new Graphene.Point({ x: r.wx, y: r.wy }));
        rollen.vadjustment.clamp_page(Math.max(0, p.y - 12), p.y + r.ph * r.s + 12);
        rahmenUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, dauer, () => { rahmenUhr = 0; if (this.zeigerAuf !== key) rahmeFelder([]); return GLib.SOURCE_REMOVE; });
      }
    };
    // Ein Feld wartet auf einen Sticker aus der Liste („Aus der Liste …“).
    const wartFeld = new Gtk.Box({ halign: Gtk.Align.START, valign: Gtk.Align.START, can_target: false, visible: false, css_classes: ['ziel-feld'] });
    this.ebene.add_overlay(wartFeld);
    this.feldWartet = (ziel) => {
      this.wartendesFeld = ziel;
      const r = ziel && this.masse && ziel.sheet === this.blatt ? this.feldRechteck(slotRects(template.value)[ziel.slot]) : null;
      wartFeld.visible = !!r;
      if (r) legeAuf(wartFeld, r);
    };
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
      // GTK nimmt keine negativen Ränder an: links und oben bleibt der Sticker am Blattrand.
      geist.margin_start = Math.max(0, Math.round(zug.start[0] + dx)); geist.margin_top = Math.max(0, Math.round(zug.start[1] + dy));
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
          for (const [adj, v] of [[rollen.hadjustment, tempo[0]], [rollen.vadjustment, tempo[1]]] as [Gtk.Adjustment, number][]) if (v) adj.value = Math.max(adj.lower, Math.min(adj.upper - adj.page_size, adj.value + v));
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
          const pb = Gdk.pixbuf_get_from_texture(tex as Gdk.Texture);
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
      const vorher = stickerPins.value, it = (placement.value.pages[this.blatt] ?? [])[von.index];
      if (!placeSticker({ sheet: this.blatt, slot: von.index }, { sheet: this.blatt, slot: nach.index })) this.f.meldung('Auf dieses Feld kann der Sticker nicht.');
      else { this.merkeVerschoben(vorher, baseKey(it)); this.bild.grab_focus(); this.fokusAuf(nach.index); }
    });
    ziehen.connect('cancel', aufhoeren);
    this.bild.add_controller(ziehen);
    const rechteTaste = new Gtk.GestureClick({ button: 3 });
    rechteTaste.connect('pressed', (_g, _n, x, y) => {
      const feld = this.feldAn(x, y);
      if (!feld) return;
      const it = (placement.value.pages[this.blatt] ?? [])[feld.index];
      this.fokusAuf?.(feld.index);
      if (it) this.stickerMenue(x, y, feld.index, it); else this.leeresFeldMenue(x, y, feld.index);
    });
    this.bild.add_controller(rechteTaste);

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
      } else this.merkeVerschoben(halten.pins, halten.key);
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
      const nr = feldNr, it = (placement.value.pages[this.blatt] ?? [])[nr];
      // Erst nach dem Tastendruck öffnen: mitten in der Taste findet GTK unter X11 keinen Bildschirm für das Menü.
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { const x = r.wx + (r.pw * r.s) / 2, y = r.wy + (r.ph * r.s) / 2; if (it) this.stickerMenue(x, y, nr, it); else this.leeresFeldMenue(x, y, nr); return GLib.SOURCE_REMOVE; });
    };
    const tasten = new Gtk.EventControllerKey();
    tasten.connect('key-pressed', (_c, keyval, _code, state) => {
      const name = Gdk.keyval_name(keyval);
      // Beim Ziehen mit der Maus: Esc bricht ab, der Sticker bleibt, wo er war (Audit 0.4.8, F13).
      if (zug) { if (name === 'Escape') { aufhoeren(); return true; } return false; }
      if (name === 'Menu' || (name === 'F10' && state & Gdk.ModifierType.SHIFT_MASK)) { if (this.masse && !halten) menueAmFeld(); return true; }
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
        else if (sticker) { halten = { pins: stickerPins.value, feld: feldNr, blatt: this.blatt, key: baseKey(sticker) }; zeigeFokus(); }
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
        this.vomBlatt(sticker);
        return true;
      }
      if (name === 'Escape' && halten) { ablegen(true); return true; }
      if (name === 'Escape' && this.wartendesFeld) { this.feldWartet(null); return true; }
      return false;
    });
    this.bild.add_controller(tasten);
    // Nichts gewählt: die Wege, die am weitesten bringen, zuerst die ganze SD-Karte (Frank 20.12.2026: der Schritt war nicht zu sehen).
    this.leer = new Adw.StatusPage({ icon_name: 'printer-symbolic', title: 'Kein Sticker gewählt' });
    const leerBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
    const leerKnopf = (label: string, tun: () => void) => { const b = new Gtk.Button({ label, css_classes: ['pill'] }); b.connect('clicked', tun); leerBox.append(b); return b; };
    this.leerNeue = leerKnopf('', () => selectAll(newGroup(printedRecord.value, catalog.value?.id, cardItems.value.filter((i) => i.folder !== undefined)), true));
    this.leerAlle = leerKnopf('', () => selectAll(cardItems.value.filter((i) => i.folder !== undefined), true));
    this.leerCover = leerKnopf('Cover suchen …', () => this.coverSuchen());
    this.leerBilder = leerKnopf('Eigene Bilder …', () => void this.eigeneBilder());
    this.leer.set_child(leerBox);
    this.inhalt = new Gtk.Stack({ hhomogeneous: false });
    // Bis ein Blatt gezeichnet ist.
    this.blattDreht = new Gtk.Spinner({ width_request: 48, height_request: 48, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, visible: false, can_target: false });
    const mitDreht = new Gtk.Overlay({ child: ueber });
    mitDreht.add_overlay(this.blattDreht);
    this.inhalt.add_named(mitDreht, 'bogen'); this.inhalt.add_named(this.leer, 'leer');
    tv.set_content(this.inhalt);
    // Unten: was auf dem Blatt ist, daneben das Zoomen (liegt so nicht auf den Stickern).
    // Das angefangene Blatt gehört ans Blatt: ab welchem Feld noch Sticker drauf sind.
    this.erstes = new Adw.SpinRow({ title: 'Erstes freies Feld', adjustment: new Gtk.Adjustment({ lower: 1, upper: 10, step_increment: 1, value: 1 }) });
    this.erstes.connect('notify::value', () => {
      const n = Math.round(this.erstes.value) - 1;
      // Einzeln als abgezogen markierte Felder hinter dem ersten freien bleiben (Audit R2, Sticker 6).
      if (n === firstField(usedSlots.value, slotsPerSheet(template.value)) - 1) return;
      setUsedSlots(withFirstField(usedSlots.value, n + 1));
      this.merkeSeit(popSeit);
    });
    const erstesListe = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE, width_request: 300 });
    // Nach dem Drucken: die übrigen Felder des letzten Blatts (restOfSheet im Kern).
    this.weiterAuf = new Adw.ActionRow({ title: 'Weiter auf dem letzten Blatt', activatable: true });
    this.weiterAuf.connect('activated', () => { erstesPopover.popdown(); this.blatt = 0; this.mitSchritt(continueSheet); });
    erstesListe.append(this.weiterAuf); erstesListe.append(this.erstes);
    this.neuesBlatt = new Gtk.Button({ label: 'Neues Blatt', css_classes: ['flat'], halign: Gtk.Align.END });
    const erstesBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, margin_start: 6, margin_end: 6, margin_top: 6, margin_bottom: 6 });
    erstesBox.append(erstesListe); erstesBox.append(this.neuesBlatt);
    // Am Anfang des Knopfs: mittig rückte „+“ unter dem Zeiger weg, sobald der Knopf „Ab Feld 2“ heißt.
    const erstesPopover = new Gtk.Popover({ child: erstesBox, halign: Gtk.Align.START });
    // Einmal geöffnet, ein Schritt für Strg+Z, so oft auch auf „+“ geklickt wird.
    let popSeit = watchSheet();
    erstesPopover.connect('show', () => { popSeit = watchSheet(); });
    this.zurueckTaste(erstesPopover, () => { popSeit = watchSheet(); });
    // Ein neues Blatt fängt vorn an: die Sticker rücken in ihrer Reihenfolge auf (place im Kern).
    this.neuesBlatt.connect('clicked', () => { this.mitSchritt(startNewSheet); erstesPopover.popdown(); });
    this.angefangen = new Gtk.MenuButton({ label: 'Angefangenes Blatt', css_classes: ['flat'], popover: erstesPopover, direction: Gtk.ArrowType.UP, valign: Gtk.Align.CENTER });
    const unten = (this.unten = new Gtk.Box({ spacing: 12, margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 10 }));
    this.ordnung = new Gtk.Button({ label: 'Reihenfolge zurücksetzen', css_classes: ['flat'], visible: false, valign: Gtk.Align.CENTER });
    this.ordnung.connect('clicked', () => this.mitSchritt(resetPlacement));
    unten.append(this.angefangen); unten.append(new Gtk.Box({ hexpand: true })); unten.append(this.ordnung); unten.append(knoepfe);
    tv.add_bottom_bar(unten);
    return tv;
  }

  /** Den Sticker auf dem Blatt aufschlagen und kurz rahmen, sobald es gezeichnet ist. */
  zeigeAufBlatt(key: string) { this.nachZeichnen = key; GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => { this.aufschlagen(); return GLib.SOURCE_REMOVE; }); }
  aufschlagen() {
    const key = this.nachZeichnen;
    if (!key || !this.sichtbar()) return;
    // Das zuletzt dazugekommene Exemplar.
    let i = -1;
    sheetItems.value.forEach((x, n) => { if (baseKey(x) === key) i = n; });
    const sp = placement.value.spots[i];
    if (!sp || !this.masse) return;
    if (sp.sheet !== this.blatt) { this.blatt = sp.sheet; void this.auffrischen().then(() => this.aufschlagen()); return; }
    this.nachZeichnen = '';
    this.rahme(key, 1200);
  }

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
  anpassen(it) { this.rolleZu((looseIdOf(it) ? '' : 'c:') + baseKey(it)); stickerAnpassen(this.f, stickerItems.value.find((x) => x.key === baseKey(it)) ?? it, this.einrichtung(false)); }

  feldGeklickt(x: number, y: number) {
    if (!this.masse) return;
    const feld = this.feldAn(x, y);
    if (!feld) return;
    const it = (placement.value.pages[this.blatt] ?? [])[feld.index];
    // Danach gehören die Tasten dem Blatt: Pfeile und Entf gehen vom angeklickten Feld aus, auch nach „Sticker anpassen“.
    this.bild.grab_focus();
    this.fokusAuf?.(feld.index);
    this.feldWartet(null);
    if (it) { this.anpassen(it); return; }
    this.leeresFeldMenue(x, y, feld.index);
  }

  /** Ein leeres Feld auf dem ersten Blatt: schon benutzt oder wieder frei. */
  feldUmschalten(nr: number) {
    if (this.blatt !== 0) return;
    const used = new Set(usedSlots.value);
    used.has(nr) ? used.delete(nr) : used.add(nr);
    this.mitSchritt(() => setUsedSlots([...used].sort((a, b) => a - b)));
  }

  /** Die Vorschaubilder der Stile: der erste gewählte Sticker in jedem Stil, nur neu, wenn sich etwas ändert. */
  async stilVorschau() {
    // Erst, wenn die Seite zu sehen ist (beim Start waren das acht gezeichnete Sticker vor dem Regal, die niemand sah),
    // und nach dem Blatt: auffrischen() holt sie dann nach.
    if (!this.sichtbar() || this.bogenFehlt) { this.stilFehlt = true; return; }
    this.stilFehlt = false;
    if (kompakt(template.value)) return;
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
        const c = await gleichHoch((k) => renderPreview({ ...it, design: undefined }, { ...setup, design: changedDesign(setup.design, { style: LOOKS[i].id as StickerStyle }) }, k));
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
        picture: { kind: 'blob', id: 'startkarte', blob: new Blob([k.bytes as BlobPart], { type: typ }) } };
      if (!stickerItems.peek().length && !cardSample()) void this.stilVorschau();
    }).catch(() => undefined);
    return null;
  }

  einrichtung(bleed = true) {
    const pr = printOptions.value;
    return { design: design.value, template: template.value, bleedMm: bleed ? pr.bleedMm : 0, marginMm: pr.marginMm, logo: logoImage.value, back: backMode.value };
  }

  /** Welche Sticker das gezeigte Blatt hat (ohne Aussehen und Größe). */
  bogenDrauf = '';
  _blattUhr = 0;
  blattDreht: Gtk.Spinner;
  blattDrehen(an: boolean) { this.blattDreht.visible = this.blattDreht.spinning = an; this.klammer.opacity = an ? 0 : 1; }

  async auffrischen() {
    const nr = ++this.zeichnung;
    if (this._blattUhr) { GLib.source_remove(this._blattUhr); this._blattUhr = 0; }
    const t = template.value, items = sheetItems.value, pages = placement.value.pages;
    const proBlatt = slotsPerSheet(t);
    const bilder = t.output === 'images', foto = t.output === 'jpeg';
    this.blatt = Math.max(0, Math.min(this.blatt, pages.length - 1));
    this.zurueck.visible = this.weiter.visible = pages.length > 1;
    this.zurueck.sensitive = this.blatt > 0; this.weiter.sensitive = this.blatt < pages.length - 1;
    this.blattTitel.title = pages.length > 1 ? `Blatt ${this.blatt + 1} von ${pages.length}` : 'Blatt';
    this.blattTitel.subtitle = '';
    this.papier.subtitle = sheetLine(t, proBlatt, bilder);
    this.ordnung.visible = placement.value.moved;
    this.druckKnopf.visible = !bilder && !foto;
    this.speicherKnopf.label = bilder ? 'Bilder speichern (ZIP)' : foto ? 'Als Bild speichern' : 'Als PDF speichern';
    this.speicherKnopf.css_classes = bilder || foto ? ['pill', 'suggested-action'] : ['pill'];
    this.druckKnopf.sensitive = this.speicherKnopf.sensitive = !!items.length && !this.laeuft;
    this.druckKnopf.tooltip_text = this.speicherKnopf.tooltip_text = items.length ? null : 'Kein Sticker gewählt';
    this.erstes.adjustment.upper = Math.max(1, proBlatt);
    this.angefangen.visible = proBlatt > 1 && !bilder;
    const erstes = firstField(usedSlots.value, proBlatt), weg = blockedSlots(proBlatt, usedSlots.value).size;
    this.angefangen.label = erstes > 1 ? `Ab Feld ${erstes}` : weg ? (weg === 1 ? '1 Feld abgezogen' : `${weg} Felder abgezogen`) : 'Angefangenes Blatt';
    this.neuesBlatt.sensitive = weg > 0;
    const rest = restOfSheet.value;
    this.weiterAuf.visible = !!rest;
    if (rest) this.weiterAuf.subtitle = `Ab Feld ${rest.field}`;
    if (Math.round(this.erstes.value) !== erstes) this.erstes.value = erstes;
    this.papierListeNeu();
    // Leeres Blatt: kein Zoomen, keine Zeile „10 pro Blatt“ (Audit R2, Sticker 14).
    this.unten.visible = !!items.length;
    if (!items.length) {
      const ordner = cardItems.value.filter((i) => i.folder !== undefined), n = ordner.length, neu = newGroup(printedRecord.value, catalog.value?.id, ordner).length;
      this.leerNeue.visible = neu > 0; this.leerNeue.label = neu === 1 ? '1 neuer Ordner' : `${neu} neue Ordner`;
      this.leerAlle.visible = n > 0; this.leerAlle.label = n === 1 ? '1 Ordner' : `Alle ${n} Ordner`;
      this.leerCover.visible = this.leerBilder.visible = !n;
      const erster = [this.leerNeue, this.leerAlle, this.leerCover].find((b) => b.visible);
      for (const b of [this.leerNeue, this.leerAlle, this.leerCover]) b === erster ? b.add_css_class('suggested-action') : b.remove_css_class('suggested-action');
      this.inhalt.visible_child_name = 'leer'; this.bild.set_paintable(null); this.bogenSchluessel = ''; this.bogenFehlt = false; if (this.stilFehlt) void this.stilVorschau(); return; }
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
    const { cutMarks, cutLines, bleedMm } = printOptions.value;
    const schluessel = JSON.stringify([t.id, k, this.blatt, setup.back, bleedMm, !!cutMarks, !!cutLines, [...gone], felder.map((r) => (seite[r.index] ? renderKey(seite[r.index], setup, k) : ''))]);
    if (schluessel === this.bogenSchluessel && this.bild.paintable) { this.bogenFehlt = false; this.blattDrehen(false); if (this.stilFehlt) void this.stilVorschau(); return; }
    // Kommt etwas anderes aufs Blatt und dauert das Zeichnen, dreht sich der Kreisel; das alte Blatt sähe aus wie das neue.
    const drauf = JSON.stringify([t.id, this.blatt, seite.map((it) => it?.key ?? null)]);
    if (!this.bild.paintable) this.blattDrehen(true);
    else if (drauf !== this.bogenDrauf) this._blattUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => { this._blattUhr = 0; if (nr === this.zeichnung) this.blattDrehen(true); return GLib.SOURCE_REMOVE; });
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
        // Auf kleinen und runden Feldern in zwei Zeilen und kleiner, sonst liefen die Wörter in das nächste Feld.
        const schmal = w < 38 * k, gr = schmal ? Math.min(4 * k, w * 0.14) : 4 * k;
        c.fillStyle = '#71717a'; c.font = `600 ${gr.toFixed(1)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        (schmal ? ['schon', 'abgezogen'] : ['schon abgezogen']).forEach((z, i, a) => c.fillText(z, x + w / 2, y + h / 2 + (i - (a.length - 1) / 2) * gr * 1.2));
      } else {
        form(); c.setLineDash([2 * k, 1.5 * k]); c.lineWidth = Math.max(1, 0.3 * k); c.strokeStyle = '#a1a1aa'; c.stroke(); c.setLineDash([]);
      }
    }
    // Schnittmarken und Kreise, wie sie gedruckt werden (Kern: core/stickers/pdf.ts), so dünn, wie der Bildschirm es kann.
    const bedruckt = felder.filter((r) => seite[r.index]);
    c.lineWidth = Math.max(1, k * 0.09);
    if (cutLines) {
      c.strokeStyle = '#6e6e6e';
      for (const r of bedruckt) {
        c.beginPath();
        if (rund) c.arc((r.x + r.width / 2) * k, (r.y + r.height / 2) * k, (Math.min(r.width, r.height) / 2) * k, 0, Math.PI * 2); else c.roundRect(r.x * k, r.y * k, r.width * k, r.height * k, t.label.cornerRadiusMm * k);
        c.stroke();
      }
    }
    if (cutMarks) {
      const nummern = bedruckt.map((r) => r.index);
      c.strokeStyle = '#000000'; c.beginPath();
      for (const m of [...cropMarkSegments(t, nummern, bleedMm), ...gapMarkSegments(t, nummern, bleedMm)]) { c.moveTo(m.x1 * k, m.y1 * k); c.lineTo(m.x2 * k, m.y2 * k); }
      c.stroke();
    }
    if (nr !== this.zeichnung) { lw.freigeben(); return; }
    this.bild.set_paintable(textur(lw));
    if (this._blattUhr) { GLib.source_remove(this._blattUhr); this._blattUhr = 0; }
    this.bogenDrauf = drauf; this.blattDrehen(false);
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
    if (this.stilFehlt) void this.stilVorschau();
    this.zeigeFokus?.();
    this.zeigerNeu?.();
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

  gedruckt() {
    this.neuFest ??= { neu: new Set(this.gruppen.neu.zeilen.map((z) => z.skey)), alle: new Set(this.zeilen.map((z) => z.skey)) };
    markPrinted(catalog.value?.id, cardItems.value.filter(isSelected));
  }

  /** „… gespeichert“ mit „Öffnen“ für die Datei. */
  gespeichert(text: string) {
    const pfad = zuletztGespeichert;
    const run = () => new Gtk.FileLauncher({ file: Gio.File.new_for_path(pfad) }).launch(this.f.win, null, (l, r) => { try { l.launch_finish(r); } catch (e) { this.f.meldung(`Die Datei ließ sich nicht öffnen: ${fehlerText(e)}`, { fehler: true }); } });
    this.f.meldung(text, pfad ? { fehler: false, aktion: { label: 'Öffnen', run } } : {});
  }

  speichern() {
    const t = template.value, items = sheetItems.value, base = fileBase(catalog.value?.name, t);
    return this.arbeit('Sticker werden gezeichnet', async (p) => {
      if (t.output === 'images') {
        const zip = await buildZip(items, this.einrichtung(), p);
        if (await plat().files.save(`${base}.zip`, zip)) { this.gedruckt(); this.gespeichert('Bilder gespeichert (ZIP)'); }
      } else if (t.output === 'jpeg') {
        const blaetter = await buildPhotoSheets(items, this.bogenEinrichtung(), p);
        let n = 0;
        for (const [i, b] of blaetter.entries()) if (await plat().files.save(blaetter.length > 1 ? `${base} Blatt ${i + 1}.jpg` : `${base}.jpg`, b)) n++;
        if (n) { this.gedruckt(); this.gespeichert('Gespeichert. Für Abzüge in 13 × 18 cm, ohne Rand.'); }
      } else {
        const pdf = await buildPdf(items, this.bogenEinrichtung(), p);
        if (await plat().files.save(`${base}.pdf`, pdf)) { this.gedruckt(); this.gespeichert('PDF gespeichert'); }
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
      pdf: (fortschritt, art) => { if (art?.probe) probeGedruckt = true; return fuerDruck(() => buildPdf(sheetItems.value, this.bogenEinrichtung(calibration.value, !!art?.probe), fortschritt)); },
      arbeit: (f) => this.arbeit('Sticker werden gezeichnet', f, 'Drucken hat nicht geklappt'),
      gedruckt: () => this.gedruckt(),
      ohneDrucker: () => this.speichern(),
      // Etikettenbogen: erst ein Probedruck auf Normalpapier, danach „Passt alles?“ (wie 0.7.4).
      probe: t.kind === 'die-cut',
      einrichten: () => druckerEinrichten(this.f),
      danach: (gedruckt) => { if (probeGedruckt) { probeGedruckt = false; if (t.output === 'pdf' && slotsPerSheet(t) > 1) merkeGefragt(activePrinter.value, t.id); return; }
        if (gedruckt) { this.sitztEs(t); return; }
        if (t.output !== 'pdf' || slotsPerSheet(t) < 2) return;
        try { localStorage.setItem(OFFEN_KEY, fitKey(activePrinter.value, t.id)); } catch { /* dann ohne Zeile */ }
        this.sitztZeigen(); },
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
      this.sitztZeigen();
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

