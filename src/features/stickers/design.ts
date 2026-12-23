import { batch, computed, signal } from '@preact/signals';
import type { BackMode } from '../../core/stickers/backside';
import { knownStyle, type Orientation, type StickerStyle } from '../../core/stickers/layout';
import { ANY_TEMPLATE, calibrationKey, getCalibration, isIdentityCalibration, setCalibration, type Calibration, type CalibrationStore } from '../../core/stickers/calibration';
import { chosenMargin } from '../../core/stickers/margin';
import { BUILTIN_TEMPLATES, defaultPrintOptions, getTemplate, legacyCustomTemplateId, type CustomTemplateParams, type LabelTemplate } from '../../core/stickers/templates';
import { kv } from '../../platform/web/idb';
import { activePrinter, ANY_PRINTER } from './printers';
import { cleanCustomParams, ownTemplateOf } from './customSize';
import { STICKER_FONTS, type FontId } from './fonts';
import type { StickerLook } from '../../core/tonuino/catalog';

/** How the stickers look. Saved in the browser, the same for every box. */
export interface StickerDesign {
  /** Klassisch, Kassette, Bildkarte or Vollbild; the same for every sticker. */
  style: StickerStyle;
  /** "auto": each sticker turned like its picture, so portrait pictures get portrait stickers. */
  orientation: Orientation | 'auto';
  /** Show every picture whole instead of filling the picture area; a sticker's own zoom still wins. */
  wholePicture: boolean;
  /**
   * The same choice on round and square labels, where every style looks alike and none is offered (S5, 22.12.2026).
   * Missing: as the style chosen for the cards shows it (Vollbild fills, the others follow wholePicture).
   */
  wholeCompact?: boolean;
  font: FontId;
  showTitle: boolean;
  /** Vollbild: title in white on a darkened picture instead of on the colour band (a light picture keeps the band). */
  darken: boolean;
  showNumber: boolean;
  /** Number of tracks and running time ("33 Titel · 50 Min."); off hides both (Frank, 13.11.2026). Missing = on. */
  showLength?: boolean;
  /**
   * Kassette: the strip with series and number (the head band upright, the spine across). Off, the cover and
   * the title field in its colour only, the number in that field (Frank 18.11.2026: „bei Kassette den
   * Seitenstreifen ausstellen“). Missing = on.
   */
  showSpine?: boolean;
  /**
   * Klassisch is always the washed-out cover; how strongly (Unschärfe) and how light (Helligkeit) can be fine-tuned,
   * 0..1, missing = 0.5, the look as made (Frank 01.12.2026: „Klassisch heißt immer Verwaschen, bei den anderen
   * Programmen konnte man das aber immer feinjustieren“).
   */
  blurAmount?: number;
  blurLight?: number;
  /**
   * Bildkarte with a cover: the cover on white paper with a small title under it (missing = this), or on the
   * cover's own colour (Frank 01.12.2026: Klassisch on white „Wär das nicht ein guter Standard für Bildkarte?“,
   * „mit kleinem Text darunter, den man ausblenden kann“, „und veränderbare Farbe“).
   */
  cardGround?: 'paper' | 'cover';
  /** "tonuino": the official logo, a trademark of Thorsten Voß. */
  logo: 'none' | 'tonuino' | 'text' | 'image';
  /** Text of the wordmark, e.g. "TonUINO" or "Emmas Box". */
  logoText: string;
  /** Colour the logo like the text (white on dark, dark on light). */
  logoTint: boolean;
  /**
   * "Titel" as last chosen in each style (TODO #116). A style not in here starts with its own default
   * (titleDefault): switching to Klassisch turns the title off, the user's own choice there is kept.
   */
  titleByStyle?: Partial<Record<StickerStyle, boolean>>;
  /** "Format" as last chosen in each style; a style not in here starts with orientationDefault. */
  orientationByStyle?: Partial<Record<StickerStyle, Orientation | 'auto'>>;
}

/**
 * The format a style starts with: Vollbild upright, as the cards of the forum (Frank 26.11.2026: „Wieso sind die
 * bei Vollbild eigentlich nicht automatisch hochkant“), the other styles across (Frank 13.10.2026: „Standard ist
 * Hörspiel quer“). A format chosen in a style is kept for that style.
 */
export function orientationDefault(style: StickerStyle): Orientation | 'auto' {
  return style === 'full' ? 'portrait' : 'landscape';
}

/**
 * Whether a style starts with its title on. Klassisch without (Frank, 22.10.2026, TODO #116: „‚Klassisch'
 * sollte im Standard irgendwie wirklich nicht ‚Titel' angewählt haben … das wirkt dann viel besser“), and
 * Vollbild without (Frank 18.11.2026); the other styles with it, as before.
 */
export function titleDefault(style: StickerStyle): boolean {
  // Vollbild only the cover, as TonUINO users print their cards (Frank 18.11.2026, „Nur Cover, wie im Forum“).
  return style !== 'blur' && style !== 'full';
}

/**
 * The design after a change: a new style brings the title as last chosen in that style, else its default;
 * a title switched on or off is remembered for the style it was switched in.
 */
export function changedDesign(d: StickerDesign, patch: Partial<StickerDesign>): StickerDesign {
  const next = { ...d, ...patch };
  const memory = { ...d.titleByStyle, ...patch.titleByStyle };
  // The style left keeps the title it had there.
  if (patch.style !== undefined && patch.style !== d.style) {
    memory[d.style] = d.showTitle;
    if (patch.showTitle === undefined) next.showTitle = memory[patch.style] ?? titleDefault(patch.style);
  }
  if (patch.showTitle !== undefined) memory[next.style] = patch.showTitle;
  next.titleByStyle = memory;
  // The same for the format.
  const formats = { ...d.orientationByStyle, ...patch.orientationByStyle };
  if (patch.style !== undefined && patch.style !== d.style) {
    formats[d.style] = d.orientation;
    if (patch.orientation === undefined) next.orientation = formats[patch.style] ?? orientationDefault(patch.style);
  }
  if (patch.orientation !== undefined) formats[next.style] = patch.orientation;
  next.orientationByStyle = formats;
  return next;
}

/**
 * The design one sticker is drawn with: its own look over the design for all ("Sticker anpassen"; Frank,
 * 14.11.2026: „Kann man Karten auch einzeln ändern im Stil?“, „Es wär schön, wenn sich alle Optionen auch
 * einzeln ändern lassen pro Karte“). Another style without a title of its own brings the title as last chosen
 * in that style, as changing the style for all does. The same object when nothing differs, so caches keyed
 * on it stay valid.
 */
export function designFor(item: { design?: StickerLook }, d: StickerDesign): StickerDesign {
  const o = item.design;
  if (!o) return d;
  const next: StickerDesign = { ...d };
  let changed = false;
  if (o.style !== undefined && o.style !== d.style) {
    next.style = o.style;
    next.showTitle = d.titleByStyle?.[o.style] ?? titleDefault(o.style);
    next.orientation = d.orientationByStyle?.[o.style] ?? orientationDefault(o.style);
    changed = true;
  }
  if (o.font !== undefined && o.font !== d.font && STICKER_FONTS.some((f) => f.id === o.font)) {
    next.font = o.font as FontId;
    changed = true;
  }
  for (const k of ['wholePicture', 'darken', 'showTitle', 'showNumber', 'logoTint'] as const) {
    if (o[k] !== undefined && o[k] !== next[k]) {
      next[k] = o[k];
      changed = true;
    }
  }
  if (o.showLength !== undefined && o.showLength !== (d.showLength !== false)) {
    next.showLength = o.showLength;
    changed = true;
  }
  if (o.showSpine !== undefined && o.showSpine !== (d.showSpine !== false)) {
    next.showSpine = o.showSpine;
    changed = true;
  }
  if (o.cardGround !== undefined && o.cardGround !== (d.cardGround ?? 'paper')) {
    next.cardGround = o.cardGround;
    changed = true;
  }
  for (const k of ['blurAmount', 'blurLight'] as const) {
    if (o[k] !== undefined && o[k] !== (d[k] ?? 0.5)) {
      next[k] = o[k];
      changed = true;
    }
  }
  if (o.logo !== undefined && o.logo !== d.logo) {
    next.logo = o.logo;
    changed = true;
  }
  return changed ? next : d;
}

/** Whether pictures are shown whole on round and square labels (wholeCompact). */
export function wholeOnCompact(d: StickerDesign): boolean {
  return d.wholeCompact ?? (d.style !== 'full' && d.wholePicture);
}

/** designFor on a round or square label: the picture shown as chosen there, whatever style the cards have. */
export function compactDesignFor(item: { design?: StickerLook }, d: StickerDesign): StickerDesign {
  const own = designFor(item, d);
  const whole = item.design?.wholePicture ?? (item.design?.style === 'full' ? false : d.wholeCompact);
  if (whole === undefined) return own;
  const style = whole && own.style === 'full' ? 'tape' : own.style;
  return style === own.style && whole === own.wholePicture ? own : { ...own, style, wholePicture: whole };
}

export interface PrintSetup {
  templateId: string;
  /** null: what suits the template. */
  cutMarks: boolean | null;
  /** The user's own size ("Eigene Größe"); kept when another paper is chosen. */
  custom?: CustomTemplateParams;
  /** Extra "Sticker-Rückseite": what goes on the back of each sticker (see backside.ts). Missing: none. */
  back?: BackMode;
  /**
   * "Weißer Rand" in mm by paper (template id; see core/stickers/margin.ts):
   * the printer that sets some stickers off on one sheet may print another
   * paper, or a photo service, just right. Missing for a paper: what it
   * gets from the start (autoMarginMm: 1 mm on sheets without a gap).
   */
  margins?: Record<string, number>;
}

interface Stored {
  design: StickerDesign;
  print: PrintSetup;
}

const KEY = 'tonuino-studio:stickers';
const CAL_KEY = 'tonuino-studio:calibration';
const LOGO_KEY = 'sticker-logo';

export const DEFAULT_DESIGN: StickerDesign = {
  // Like a cassette of a Hörspiel, quer (Frank, 13.10.2026: „Standard ist Hörspiel quer“); the shelf shows the same.
  style: 'tape',
  orientation: 'landscape',
  // The album's whole cover, nothing cut off (Frank, 17.10.2026: „sollte nicht auch der Standard sein, dass er das gesamte Bild vom Album zeigt?“).
  wholePicture: true,
  font: 'round',
  // The title fills the flap next to the cover of "Kassette" (Frank, 17.10.2026: „Titel rein“).
  showTitle: true,
  darken: false,
  showNumber: true,
  logo: 'tonuino',
  logoText: 'TonUINO',
  logoTint: true,
};

const DEFAULT_PRINT: PrintSetup = { templateId: 'herma-5028', cutMarks: null };

function load(): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Stored> | null;
    if (raw) {
      const print: PrintSetup = { ...DEFAULT_PRINT, ...raw.print, custom: cleanCustomParams(raw.print?.custom) };
      // An own size saved before its id said the kind of paper: still the one chosen.
      const own = ownTemplateOf(print.custom);
      if (own && print.templateId === legacyCustomTemplateId(own)) print.templateId = own.id;
      if (!resolveTemplate(print)) print.templateId = DEFAULT_PRINT.templateId;
      const design = { ...DEFAULT_DESIGN, ...raw.design };
      delete (design as { ground?: unknown }).ground;
      if (design.cardGround !== undefined && design.cardGround !== 'paper' && design.cardGround !== 'cover') delete design.cardGround;
      for (const k of ['blurAmount', 'blurLight'] as const) if (design[k] !== undefined && !(typeof design[k] === 'number' && design[k]! >= 0 && design[k]! <= 1)) delete design[k];
      // Saved before the format was kept per style, when every style started across: Vollbild upright now,
      // as a newly chosen one (Frank 26.11.2026); the other styles keep the format they had.
      const formatsNew = !design.orientationByStyle;
      if (formatsNew) {
        const o = design.orientation;
        design.orientationByStyle = { blur: o, tape: o, bild: o, full: o === 'landscape' ? 'portrait' : o };
        design.orientation = design.orientationByStyle[design.style] ?? o;
      }
      // A style that is gone ("Farbig" until 0.5 becomes "Kassette", "Hell" until 0.4 "Klassisch"), and is saved so.
      const style = knownStyle(design.style);
      // The wordmark "TonUINO" stood in for the official logo until 0.5: now the logo itself.
      const logo = design.logo === 'text' && design.logoText.trim() === 'TonUINO' ? 'tonuino' : design.logo;
      if (style !== design.style || logo !== design.logo) {
        design.style = style;
        design.logo = logo;
        save({ design, print });
      }
      return { design, print };
    }
  } catch {
    // Blocked storage: defaults.
  }
  return { design: { ...DEFAULT_DESIGN }, print: { ...DEFAULT_PRINT } };
}

/** The chosen paper: a built-in template or the user's own size. */
function resolveTemplate(print: PrintSetup): LabelTemplate | undefined {
  const own = ownTemplateOf(print.custom);
  return own && own.id === print.templateId ? own : getTemplate(print.templateId);
}

const initial = load();
export const design = signal<StickerDesign>(initial.design);
export const printSetup = signal<PrintSetup>(initial.print);

function save(stored: Stored) {
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // Not saved; the settings still apply for this visit.
  }
}

function persist() {
  save({ design: design.value, print: printSetup.value });
}

export function updateDesign(patch: Partial<StickerDesign>) {
  design.value = changedDesign(design.value, patch);
  persist();
}

/**
 * The labels gone on the started sheet of each paper (template id) other
 * than the one chosen now: a look at another paper and back keeps them
 * (audit R3 Sticker 3). Kept on this computer by sheetStore.ts.
 */
export const usedByPaper = new Map<string, number[]>();

const paperSwitch: ((from: string, to: string) => void)[] = [];

/** Runs `fn` when another paper is chosen, before the page shows it (placement.ts keeps the moved stickers per paper). */
export function onPaperSwitch(fn: (from: string, to: string) => void): void {
  paperSwitch.push(fn);
}

export function updatePrint(patch: Partial<PrintSetup>) {
  const from = printSetup.value.templateId;
  const changedTemplate = patch.templateId !== undefined && patch.templateId !== from;
  batch(() => {
    if (changedTemplate) {
      const to = patch.templateId!;
      if (usedSlots.value.length) usedByPaper.set(from, usedSlots.value);
      else usedByPaper.delete(from);
      usedSlots.value = usedByPaper.get(to) ?? [];
      usedByPaper.delete(to);
      for (const fn of paperSwitch) fn(from, to);
    }
    printSetup.value = { ...printSetup.value, ...patch, ...(changedTemplate ? { cutMarks: null } : {}) };
  });
  persist();
}

/** "Weißer Rand" for the paper `templateId`. */
export function setMargin(templateId: string, marginMm: number) {
  updatePrint({ margins: { ...printSetup.value.margins, [templateId]: marginMm } });
}

export const template = computed<LabelTemplate>(() => resolveTemplate(printSetup.value) ?? BUILTIN_TEMPLATES[0]);

/** The user's own size as a template, chosen or not. */
export const ownTemplate = computed<LabelTemplate | undefined>(() => ownTemplateOf(printSetup.value.custom));

export const printOptions = computed(() => {
  const t = template.value;
  const d = defaultPrintOptions(t);
  const marks = printSetup.value.cutMarks ?? (d.cutMarks || d.cutLines);
  const marginMm = chosenMargin(printSetup.value.margins, t);
  // With a white margin nothing is printed past the motif: no bleed.
  return { bleedMm: marginMm > 0 ? 0 : d.bleedMm, marginMm, cutMarks: t.label.shape === 'rect' && marks, cutLines: t.label.shape === 'round' && marks, marksDefault: d.cutMarks || d.cutLines };
});

/** Labels on the first sheet of the chosen paper that are gone already (0-based); kept by sheetStore.ts. */
export const usedSlots = signal<number[]>([]);

export function toggleUsedSlot(slot: number) {
  const s = new Set(usedSlots.value);
  if (s.has(slot)) s.delete(slot);
  else s.add(slot);
  usedSlots.value = [...s].sort((a, b) => a - b);
}

/* ------------------------------------------------------------------ calibration */

function loadCalibrations(): CalibrationStore {
  let store: CalibrationStore;
  try {
    store = (JSON.parse(localStorage.getItem(CAL_KEY) ?? '{}') as CalibrationStore) ?? {};
  } catch {
    return {};
  }
  // The correction for an own size saved under its old id (see legacyCustomTemplateId) moves along.
  const own = ownTemplateOf(initial.print.custom);
  const legacy = own && legacyCustomTemplateId(own);
  if (own && legacy) {
    const from = calibrationKey(ANY_PRINTER, legacy);
    const to = calibrationKey(ANY_PRINTER, own.id);
    if (store[from] && !store[to]) store = { ...store, [to]: store[from] };
  }
  return store;
}

export const calibrations = signal<CalibrationStore>(loadCalibrations());

/**
 * The correction of a printer for a paper (TODO #128: kept per printer): its own, else the one saved
 * without a printer (all corrections before 0.6, and every print where the app cannot name the printer).
 */
export function calibrationOf(store: Readonly<CalibrationStore>, printer: string, templateId: string): Calibration {
  const own = store[calibrationKey(printer, templateId)] ?? store[calibrationKey(printer, ANY_TEMPLATE)];
  return own ? { ...own } : getCalibration(store, ANY_PRINTER, templateId);
}

/**
 * The store with a printer's correction for a paper. "No correction" for a printer with a name stays as
 * an entry of zeros while one without a printer exists, which would else take its place again.
 */
export function storeCalibration(store: Readonly<CalibrationStore>, printer: string, templateId: string, cal: Calibration): CalibrationStore {
  const next = setCalibration(store, printer, templateId, cal);
  if (printer === ANY_PRINTER || next[calibrationKey(printer, templateId)]) return next;
  return isIdentityCalibration(calibrationOf(next, printer, templateId)) ? next : { ...next, [calibrationKey(printer, templateId)]: { offsetXMm: 0, offsetYMm: 0 } };
}

export const calibration = computed<Calibration>(() => calibrationOf(calibrations.value, activePrinter.value, template.value.id));

/** The printer correction for a paper other than the chosen one (Werkstatt › Tasten-Sticker prints round stickers). */
export function calibrationFor(templateId: string): Calibration {
  return calibrationOf(calibrations.value, activePrinter.value, templateId);
}

/** Saves the correction for the printer the stickers go to now (activePrinter). */
export function saveCalibration(templateId: string, cal: Calibration) {
  calibrations.value = storeCalibration(calibrations.value, activePrinter.value, templateId, cal);
  try {
    localStorage.setItem(CAL_KEY, JSON.stringify(calibrations.value));
  } catch {
    // Kept for this visit.
  }
}

/* ------------------------------------------------------------------ logo picture */

export interface LogoImage {
  data: Uint8Array;
  type: string;
  name: string;
}

export const logoImage = signal<LogoImage | null>(null);
let logoLoaded = false;

export async function loadLogoImage(): Promise<void> {
  if (logoLoaded) return;
  logoLoaded = true;
  const stored = await kv.get<LogoImage>(LOGO_KEY);
  if (stored?.data) logoImage.value = stored;
}

export async function setLogoImage(img: LogoImage | null): Promise<void> {
  logoImage.value = img;
  if (img) await kv.set(LOGO_KEY, img);
  else await kv.delete(LOGO_KEY);
}
