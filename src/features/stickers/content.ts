import { computed, signal } from '@preact/signals';
import type { LucideIcon } from 'lucide-preact';
import { CircleHelp, KeyRound, RotateCcw } from 'lucide-preact';
import { ADMIN_MODE, type CardData } from '../../core/tonuino/card';
import { modeByCode, modifiersFor, type ModifierSymbol } from '../../core/tonuino/modes';
import type { Orientation } from '../../core/stickers/layout';
import { BLACK, contrast, extractPalette, fromHex, mix, panelColor, toCss, WHITE, type Palette, type RGB } from '../../core/stickers/color';
import { LeaseCache, type Lease } from '../../core/stickers/cache';
import { createCanvas, drawContain, fitWithin, get2d, imageSize, loadImageBitmap, MAX_PICTURE_EDGE, readPictureSize, resizeImage, sniffImageType, usedPictureSize, type DrawableImage } from '../../core/stickers/image';
import type { ByteSource } from '../../platform/types';
import { COVER_COLORS, inkOn, KIND_ICONS } from '../../ui/components/Cover';
import { nextTask } from '../../ui/quiet';
import { boxScan, catalog, coverUrlFor, coverUrlForCard, profile } from '../../app/state';
import type { CatalogFolder, StickerLook } from '../../core/tonuino/catalog';
import { cardItems, isSelected, setSelected, type CardItem } from '../cards/items';
import { MODIFIER_ICONS } from '../cards/SpecialCardDialog';
import { iconImage } from './icons';
import { fontCss, loadStickerFont, type FontId } from './fonts';
import { fitText, type Measure } from '../../core/stickers/text';
import { NO_RECIPE, SHIPPED_RECIPES, shelfChoice, shippedRecipeById } from '../../core/covers/shelf';
import type { Recipe } from '../../core/covers/recipe';
import { workColors, workColorsByTitle, type WorkColors } from '../../core/stickers/works';
import { spineFor, spineFromTitle, spineName, tidyWording } from '../../core/stickers/wording';

/** Everything one sticker shows. */
/** The kind as a real tape prints it on its inlay. */
const KIND_WORDS: Record<string, string> = { hoerspiel: 'Hörspiel', hoerbuch: 'Hörbuch', musik: 'Musik', lieder: 'Lieder' };

export interface StickerItem {
  key: string;
  /** A further copy of the same sticker on the sheet (placement.ts sheetItems): the key of the sticker itself. */
  copyOf?: string;
  title: string;
  /** Style "Kassette": own text on the spine in place of series or artist (StickerTweaks.spine). */
  spine?: string;
  /** Style "Kassette": the name for the spine found in the files' title and artist, the work or figure as on a real tape. */
  spineAuto?: string;
  /** Who wrote or sings it, in full, for the flap when the spine already says the title. */
  byline?: string;
  subtitle?: string;
  /** Series and episode, or the artist, for the head band of the style "Kassette" (portrait); else the subtitle goes there. */
  series?: string;
  /**
   * "Folge 38", "Teil 5" from the folder's title, taken off it for the sticker, when no series says it: the style
   * "Kassette" writes it beside the running time.
   */
  episode?: string;
  /** Folder number, "05". */
  number?: string;
  /**
   * One of several cards of a folder: the tracks it plays ("13–15", "7") or
   * its mode. These stickers show their title also with "Titel zeigen" off,
   * and round ones this in place of the number, so each can be told apart.
   */
  part?: string;
  /** What kind of recording, printed small on the flap of "Kassette" as on real tapes ("Hörspiel", "Musik"). */
  kindWord?: string;
  /** Short detail that is always shown, e.g. "15 Min." on a sleep card. */
  detail?: string;
  /** What the folder holds: tracks, their running time and kind, for the flap of "Kassette" ("14 Titel · 52 Min."). */
  length?: FolderLength;
  folder?: number;
  picture?: { kind: 'url'; url: string } | { kind: 'blob'; id: string; blob: Blob };
  /** Symbol for the generated picture when there is no image. */
  icon: LucideIcon;
  /** Chosen background colour (hex), else the work's (`work`), else taken from the picture. */
  color?: string;
  /** The band of "Kassette" chosen on the sheet (balanceSheets): another colour of the cover than the neighbours'. */
  bandColor?: string;
  /**
   * The colours of a well-known work this sticker belongs to, recognised by
   * its title, series and artist (src/core/stickers/works.ts): the band of
   * "Kassette" and every colour panel, and the number plate.
   */
  work?: WorkColors;
  /** Flat colour of the generated picture when no colour is chosen. */
  flatColor: string;
  focusX?: number;
  focusY?: number;
  /** 0 = whole picture, 1 = filled, more = zoomed in; undefined follows the design. */
  zoom?: number;
  /** This sticker turned differently from the design. */
  orientation?: Orientation;
  /** This sticker's own look over the design for all: style, font, title, "Dauer" … ("Sticker anpassen"; design.ts designFor). */
  design?: StickerLook;
  /** Pictures dropped onto the page: not from the SD card. */
  loose?: boolean;
  /**
   * The folder's cover recipe (src/core/covers), the same as the shelf's
   * card: a square cover on a portrait Vollbild is built with it instead of
   * just running its edge on. `recipe` null: the safe form, no recipe.
   */
  recipe?: { id: string; recipe: Recipe | null; episode?: number };
  /**
   * Style "Bildkarte" without a picture: this ARASAAC pictogram in place of the own motif (StickerTweaks.pictogram).
   * On a sticker from an own picture (loose) it takes the picture's place: without an SD card that is the only way to one.
   */
  pictogram?: number;
  /** Its picture is an ARASAAC pictogram (cover search or word card): the printed sheet names the source. */
  pictogramCover?: boolean;
}

/**
 * Colours of special cards, so a sleep card always looks like a sleep card:
 * flat colours of the forum and of the arcade buttons, the same as the
 * folder colours (COVER_COLORS) plus the red of the box's button.
 */
const SPECIAL_COLORS: Record<ModifierSymbol | 'admin' | 'again', string> = {
  moon: '#0e76bd',
  'music-pause': '#f7941d',
  'flame-water-wind': '#e5483b',
  baby: '#ef2f84',
  school: '#9eb83b',
  'repeat-1': '#12a89d',
  bluetooth: '#0e76bd',
  'list-music': '#fdd459',
  pause: '#8c6238',
  power: '#e5483b',
  infinity: '#12a89d',
  lock: '#e5483b',
  shield: '#9eb83b',
  admin: '#8c6238',
  again: '#f7941d',
};

const pad2 = (n: number) => String(n).padStart(2, '0');

function colorFor(seed: number): string {
  return COVER_COLORS[Math.abs(seed) % COVER_COLORS.length].bg;
}

/**
 * The sticker of a folder as it will be printed, e.g. for the card on the
 * shelf. `fallbackTitle` is used when the folder has no sticker title. The
 * key is the one of its card in the cards list (buildCardItems), so the shelf
 * and the print speak of the same sticker.
 */
export function folderSticker(folder: number, fallbackTitle: string, key = `f${folder}`): StickerItem {
  const f = catalog.value?.folders[pad2(folder)];
  const url = coverUrlFor(folder);
  // Title and artist from the files, tidied like a real cassette's inlay; own sticker text stays.
  const w = f ? tidyWording(f.title, f.artist) : undefined;
  const fromFiles = !!f && fallbackTitle.trim() === f.title.trim();
  const tidy = f && w ? { title: fromFiles ? w.title : f.title, artist: (w.work ?? w.artist) ? spineName((w.work ?? w.artist)!) : fromFiles ? spineFromTitle(w.title) : undefined, series: f.series, episode: f.episode ?? w.episode } : f;
  return {
    key,
    title: f?.sticker?.title?.trim() || (fromFiles && w ? w.title : fallbackTitle),
    spine: f?.sticker?.spine?.trim() || undefined,
    byline: f && w && fromFiles && w.artist ? w.artist : undefined,
    kindWord: f ? KIND_WORDS[f.kind ?? ''] : undefined,
    spineAuto: f && w && fromFiles && !f.series ? spineFor(w, f.kind === 'musik' || f.kind === 'lieder', /\s\/\s/.test(f.title) ? undefined : workColors(f)?.name) : undefined,
    subtitle: folderSubtitle(tidy),
    series: folderSeries(tidy),
    episode: f && w && fromFiles && !f.series && !f.sticker?.title?.trim() ? (w.episodeText ?? (f.episode ? `Folge ${f.episode}` : undefined)) : undefined,
    number: pad2(folder),
    folder,
    picture: url ? { kind: 'url', url } : undefined,
    icon: KIND_ICONS[f?.kind ?? 'hoerspiel'],
    color: f?.color,
    work: workColors(f),
    flatColor: colorFor(folder),
    focusX: f?.sticker?.focusX,
    focusY: f?.sticker?.focusY,
    zoom: f?.sticker?.zoom,
    orientation: f?.sticker?.orientation,
    design: f?.sticker?.design,
    recipe: folderRecipe(f),
    length: folderLength(folder, f),
    pictogram: f?.sticker?.pictogram,
    pictogramCover: f?.coverSource === 'ARASAAC' || undefined,
  };
}

export interface FolderLength {
  tracks: number;
  /** Missing when the length of a track is not known. */
  durationSec?: number;
  /** A story (Hörspiel, Hörbuch): its tracks are parts, not songs worth counting. */
  story: boolean;
}

/** Tracks and running time of a folder: the tracks on the card when it was read, their lengths from the catalog. */
export function folderLength(folder: number, f: Pick<CatalogFolder, 'tracks' | 'kind'> | undefined): FolderLength | undefined {
  const scanned = boxScan.value?.folders.find((x) => x.number === folder);
  const files = scanned ? [...new Map(scanned.tracks.map((t) => [t.number, t.name])).values()] : (f?.tracks.map((t) => t.file) ?? []);
  if (!files.length) return undefined;
  const byFile = new Map((f?.tracks ?? []).map((t) => [t.file.toLowerCase(), t.durationSec]));
  let sum = 0;
  for (const name of files) {
    const d = byFile.get(name.toLowerCase());
    if (d === undefined || !Number.isFinite(d)) {
      sum = NaN;
      break;
    }
    sum += d;
  }
  return { tracks: files.length, durationSec: Number.isFinite(sum) && sum > 0 ? sum : undefined, story: f?.kind === 'hoerspiel' || f?.kind === 'hoerbuch' };
}

/** Sticker contents for one card of the cards list. */
export function stickerFromCard(item: CardItem): StickerItem {
  const cat = catalog.value;
  const d = item.data;
  if (item.folder !== undefined) return folderSticker(item.folder, item.title, item.key);
  // Special cards: text and colour stay, so they are known at a glance; a Bildkarte may show a pictogram for the drawn motif.
  const pictogram = item.extra?.sticker?.pictogram;
  // A special card may have a look of its own too.
  const ownLook = item.extra?.sticker?.design;
  const special = (s: Omit<StickerItem, 'pictogram' | 'design'>): StickerItem => ({ ...s, ...(pictogram ? { pictogram } : {}), ...(ownLook ? { design: ownLook } : {}) });
  if (d.folder === 0 && d.mode === ADMIN_MODE) {
    return special({ key: item.key, title: 'Admin-Karte', subtitle: 'Öffnet das Admin-Menü', icon: KeyRound, flatColor: SPECIAL_COLORS.admin });
  }
  if (d.folder === 0) {
    // A TNG card on a 2.1 box keeps its own symbol, as in the cards list; the key is the Admin-Karte's.
    const mod = modifiersFor(profile.value).find((m) => m.code === d.mode) ?? modifiersFor('tng').find((m) => m.code === d.mode);
    if (!mod) return special({ key: item.key, title: item.title, icon: CircleHelp, flatColor: '#8a7866' });
    const minutes = d.special & 0x7f;
    return special({
      key: item.key,
      title: mod.params === 'sleep' ? 'Schlummerkarte' : mod.name,
      subtitle: mod.params === 'sleep' ? `${minutes} Minuten${d.special & 0x80 ? ', bis zum Titelende' : ''}` : undefined,
      detail: mod.params === 'sleep' ? `${minutes} Min.` : undefined,
      icon: MODIFIER_ICONS[mod.symbol],
      flatColor: SPECIAL_COLORS[mod.symbol],
    });
  }
  if (d.folder === 0xff) {
    return special({ key: item.key, title: 'Nochmal', subtitle: 'Spielt, was zuletzt lief', icon: RotateCcw, flatColor: SPECIAL_COLORS.again });
  }
  // A second card for a folder, e.g. one part of an audiobook.
  const f = cat?.folders[pad2(d.folder)];
  // An episode of a packed series keeps the picture it had as a folder (ExtraCard.cover).
  const url = item.extra ? coverUrlForCard(item.extra) : coverUrlFor(d.folder);
  // Adjusted on its own ("Sticker anpassen"), else as the folder's sticker; the section of the folder's picture does not fit a picture of its own.
  const own = item.extra?.sticker;
  const look = { ...(item.extra?.cover ? {} : f?.sticker), ...definedOf(own) };
  return {
    key: item.key,
    // The card's own name big ("Das Hexenfest"), the folder under it: the list's title has both.
    title: own?.title?.trim() || (item.extra?.label ?? item.title),
    spine: own?.spine?.trim() || f?.sticker?.spine?.trim() || undefined,
    subtitle: f?.title,
    number: pad2(d.folder),
    part: folderPart(d),
    folder: d.folder,
    picture: url ? { kind: 'url', url } : undefined,
    icon: KIND_ICONS[f?.kind ?? 'hoerspiel'],
    color: item.extra?.color ?? f?.color,
    work: workColors(f),
    flatColor: colorFor(d.folder),
    focusX: look.focusX,
    focusY: look.focusY,
    zoom: look.zoom,
    orientation: look.orientation,
    design: look.design,
    recipe: folderRecipe(f),
    pictogram: look.pictogram,
  };
}

function definedOf<T extends object>(o: T | undefined): Partial<T> {
  return Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** What sets a further card of a folder apart: its tracks ("13–15", "7"), else its mode. */
export function folderPart(d: Pick<CardData, 'mode' | 'special' | 'special2'>): string {
  const mode = modeByCode(d.mode);
  if (mode?.params === 'track') return String(d.special);
  if (mode?.params === 'range') return d.special === d.special2 ? String(d.special) : `${d.special}–${d.special2}`;
  return mode?.name ?? `Modus ${d.mode}`;
}

function folderRecipe(f: Parameters<typeof shelfChoice>[0]): StickerItem['recipe'] {
  const c = shelfChoice(f, SHIPPED_RECIPES, shippedRecipeById);
  return c.kind === 'karte' ? { id: c.recipe?.id ?? NO_RECIPE, recipe: c.recipe, episode: c.episode ?? f?.episode } : undefined;
}

/** Line under the title: series and episode, or the artist; nothing the title already says. */
export function folderSubtitle(f: { title: string; artist?: string; series?: string; episode?: number } | undefined): string | undefined {
  if (!f) return undefined;
  const has = (s: string) => f.title.toLowerCase().includes(s.toLowerCase());
  if (f.series) {
    const episode = f.episode && !has(`Folge ${f.episode}`) ? `Folge ${f.episode}` : undefined;
    // "Bibi & Tina – Das Pferd im Schnee" names the series already: then only "Folge 5".
    if (has(f.series)) return episode;
    return episode ? `${f.series}, ${episode}` : f.series;
  }
  return f.artist && !has(f.artist) ? f.artist : undefined;
}

/** Series and episode in full ("Bibi & Tina, Folge 5"), or the artist: what the head band of a cassette sticker names. */
export function folderSeries(f: { artist?: string; series?: string; episode?: number } | undefined): string | undefined {
  if (!f) return undefined;
  if (f.series) return f.episode ? `${f.series}, Folge ${f.episode}` : f.series;
  return f.artist || undefined;
}

/* ------------------------------------------------------------------ pictures without SD card */

export interface LooseSticker {
  id: string;
  title: string;
  /** Style "Kassette": own text on the spine in place of series or artist (StickerTweaks.spine). */
  spine?: string;
  /** Artist line, e.g. from a cover search hit. */
  artist?: string;
  /** Tracks and running time, e.g. from a cover search hit, for the flap of "Kassette". */
  length?: FolderLength;
  number?: number;
  /** Name of the file it came from, to notice the same picture added twice. */
  file?: string;
  blob: Blob;
  url: string;
  /** Counts the pictures this sticker had ("Anderes Bild"), so each one is cached and measured on its own. */
  rev?: number;
  color?: string;
  focusX?: number;
  focusY?: number;
  zoom?: number;
  orientation?: Orientation;
  /** Its own look (StickerItem.design); missing: as the others. */
  design?: StickerLook;
  /** Its picture is an ARASAAC pictogram on its white plate (cover search): printed without the white around it. */
  pictoBild?: boolean;
  /** An ARASAAC pictogram (pictograms.ts) a Bildkarte shows in place of the picture. */
  pictogram?: number;
  /** Not chosen for printing: it stays in the list, but not on the sheet. */
  off?: boolean;
}

export const looseStickers = signal<LooseSticker[]>([]);

/** "05_Bibi Blocksberg.jpg" → number 5, title "Bibi Blocksberg". A bare "3 Haselnüsse" belongs to the title; "05 Bibi" does not. */
export function titleFromFileName(name: string): { title: string; number?: number } {
  const bare = name.replace(/\.[a-z0-9]{2,5}$/i, '');
  const base = bare.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(\d{1,2})(?:\s*[-.)–]\s*|\s+)(.+)$/.exec(base);
  if (m && (/^\s*(?:0\d|\d{1,2}\s*[-_.)–])/.test(bare))) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 99) return { title: m[2].trim(), number: n };
  }
  return { title: base || 'Bild' };
}

/** Adds pictures as stickers; a picture that is there already (same file name and size) is left out. Returns how many were left out. */
export function addLooseStickers(files: { name: string; blob: Blob; title?: string; artist?: string; length?: FolderLength; pictogram?: boolean }[]): number {
  const sameFile = (name: string, size: number) => `${name}\n${size}`;
  const there = new Set(looseStickers.value.filter((l) => l.file).map((l) => sameFile(l.file!, l.blob.size)));
  const added: LooseSticker[] = [];
  files.forEach((f, i) => {
    const key = sameFile(f.name, f.blob.size);
    if (there.has(key)) return;
    there.add(key);
    added.push({ id: `l${Date.now().toString(36)}${i}`, ...titleFromFileName(f.name), ...(f.title ? { title: f.title } : {}), ...(f.pictogram ? { pictoBild: true } : {}), artist: f.artist, length: f.length, file: f.name, blob: f.blob, url: URL.createObjectURL(f.blob) });
  });
  if (added.length) looseStickers.value = [...looseStickers.value, ...added];
  return files.length - added.length;
}

/**
 * A word card: the word and an ARASAAC pictogram, without an SD card and without a
 * picture file. `cover` is the pictogram on its white plate (pictogramCover.ts), so the sticker
 * shows it in every style; a Bildkarte draws the pictogram itself (StickerItem.pictogram).
 * False when the same word with the same pictogram is on the sheet already.
 */
export function addWordSticker(word: string, pictogram: number, cover: Blob): boolean {
  const title = word.trim().replace(/\s+/g, ' ');
  if (!title) return false;
  const same = looseStickers.value.find((l) => l.pictogram === pictogram && l.title.toLowerCase() === title.toLowerCase());
  if (same) {
    // Left out earlier: back onto the sheet.
    if (same.off) setLooseSelected(true, same.id);
    return false;
  }
  const sticker: LooseSticker = { id: `w${Date.now().toString(36)}${looseStickers.value.length}`, title, blob: cover, url: URL.createObjectURL(cover), pictogram };
  looseStickers.value = [...looseStickers.value, sticker];
  return true;
}

/** Made with „Wort + Piktogramm“ (addWordSticker), not from a picture file or a cover; not any more once it got a cover. */
export function isWordSticker(l: Pick<LooseSticker, 'id' | 'pictoBild'>): boolean {
  return l.id.startsWith('w') && l.pictoBild !== false;
}

/** Chooses own pictures for printing or leaves them out: one by its id, or all of them. */
export function setLooseSelected(on: boolean, id?: string) {
  looseStickers.value = looseStickers.value.map((x) => (id === undefined || x.id === id ? { ...x, off: on ? undefined : true } : x));
}

/** Removes all own pictures, e.g. before stickers for another box. */
export function removeAllLooseStickers() {
  for (const l of looseStickers.value) removeLooseSticker(l.id);
}

export function removeLooseSticker(id: string) {
  const s = looseStickers.value.find((x) => x.id === id);
  if (s) {
    URL.revokeObjectURL(s.url);
    pictures.drop(`b:${loosePictureId(s)}`);
  }
  looseStickers.value = looseStickers.value.filter((x) => x.id !== id);
}

/**
 * "Anderes Bild" for a sticker from an own picture: the new picture takes
 * its place, title, artist, length and number stay. Colour, section and orientation were
 * chosen for the old picture and go, as for a new cover (see setCovers).
 */
/**
 * `word`: the pictogram of a word card that stays one. Without it the old pictogram goes: a Bildkarte shows the
 * pictogram before the picture, so the new one would never appear.
 */
export function replaceLoosePicture(id: string, blob: Blob, pictogram = false, word?: number) {
  const s = looseStickers.value.find((x) => x.id === id);
  if (!s) return;
  URL.revokeObjectURL(s.url);
  forgetPicture(stickerFromLoose(s, 0));
  // Artist and length belong to the album, not to the picture.
  const next: LooseSticker = { id: s.id, title: s.title, artist: s.artist, length: s.length, number: s.number, blob, url: URL.createObjectURL(blob), rev: (s.rev ?? 0) + 1, pictogram: word, design: s.design, off: s.off, spine: s.spine, pictoBild: pictogram };
  looseStickers.value = looseStickers.value.map((x) => (x.id === id ? next : x));
}

/** Id of the picture a sticker from an own picture shows now; a new one after every "Anderes Bild". */
export function loosePictureId(l: Pick<LooseSticker, 'id' | 'rev'>): string {
  return l.rev ? `${l.id}~${l.rev}` : l.id;
}

/** The LooseSticker id of a sticker from an own picture, else undefined. */
export function looseIdOf(item: Pick<StickerItem, 'key' | 'loose' | 'copyOf'>): string | undefined {
  const key = baseKey(item);
  return item.loose && key.startsWith('l:') ? key.slice(2) : undefined;
}

/** The key of the sticker itself, also for a further copy of it on the sheet. */
export function baseKey(item: Pick<StickerItem, 'key' | 'copyOf'>): string {
  return item.copyOf ?? item.key;
}

export function updateLooseSticker(id: string, patch: Partial<Pick<LooseSticker, 'title' | 'spine' | 'color' | 'focusX' | 'focusY' | 'zoom' | 'orientation' | 'design' | 'pictogram'>>) {
  looseStickers.value = looseStickers.value.map((x) => (x.id === id ? { ...x, ...patch } : x));
}

function stickerFromLoose(l: LooseSticker, index: number): StickerItem {
  return {
    key: `l:${l.id}`,
    title: l.title,
    spine: l.spine?.trim() || undefined,
    subtitle: l.artist && l.artist !== l.title ? l.artist : undefined,
    length: l.length,
    number: l.number ? pad2(l.number) : undefined,
    picture: { kind: 'blob', id: loosePictureId(l), blob: l.blob },
    icon: KIND_ICONS.sonstiges,
    color: l.color,
    work: workColorsByTitle(l.title),
    flatColor: colorFor(index),
    focusX: l.focusX,
    focusY: l.focusY,
    zoom: l.zoom,
    orientation: l.orientation,
    design: l.design,
    pictogram: l.pictogram,
    pictogramCover: isWordSticker(l) || l.pictoBild || undefined,
    loose: true,
  };
}

/**
 * Takes a sticker off the sheet ("Vom Bogen nehmen"): the card is no longer
 * chosen for printing, an own picture stays in the list but unticked.
 * Nothing on the SD card changes.
 */
export function removeFromSheet(item: Pick<StickerItem, 'key' | 'loose' | 'copyOf'>) {
  const loose = looseIdOf(item);
  if (loose) {
    setLooseSelected(false, loose);
    return;
  }
  const card = cardItems.value.find((c) => c.key === baseKey(item));
  if (card) setSelected(card, false);
}

/** The stickers to print, each once: the cards chosen on the cards page, then the own pictures chosen. With their copies: placement.ts sheetItems. */
export const stickerItems = computed<StickerItem[]>(() => [
  ...cardItems.value.filter(isSelected).map(stickerFromCard),
  // The colour by place in the whole list, so it stays when others are left out.
  ...looseStickers.value.flatMap((l, i) => (l.off ? [] : [stickerFromLoose(l, i)])),
]);

/* ------------------------------------------------------------------ prepared pictures */

export interface PreparedPicture {
  image: DrawableImage;
  /** Background for the blurred styles; generated pictures use their plain colour, without the symbol. */
  backdrop?: DrawableImage;
  palette: Palette;
  /** Background colour for panels (chosen or from the palette). */
  base: RGB;
  /** True when the picture was drawn here, for a sticker without one of its own. */
  generated: boolean;
  /** The cover of a special card (loadSpecialCover): the colour its symbol and name are written in. */
  coverInk?: RGB;
}

interface LoadedPicture {
  coverInk?: RGB;
  image: DrawableImage;
  backdrop?: DrawableImage;
  palette: Palette;
  generated: boolean;
}

/**
 * Decoded pictures kept for reuse, in pixels (about 190 MB, a quarter of it on a device with up to 4 GB of memory, where
 * the browser says so); the least recently used go first.
 */
const PICTURE_BUDGET_PX = ((globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory ?? 8) <= 4 ? 12_000_000 : 48_000_000;
/** Pictures decoded at the same time; each one briefly needs its full size in memory. */
const PARALLEL_DECODES = 3;

const pictures = new LeaseCache<LoadedPicture>(PICTURE_BUDGET_PX, pictureCost, freePicture);

/** The colours of each picture, kept when it goes: finding them takes as long as unpacking it. */
const palettes = new Map<string, Palette>();

/** Frees the decoded pictures, e.g. when „Sticker drucken“ closes; the drawn previews stay (pipeline.ts). */
export function freePictures(): void {
  pictures.clear();
}

/**
 * How the picture of a sticker without one is drawn. `strip` writes the title
 * on a strip of paper, as on the shelf (the sticker does so when it shows no
 * title of its own); `number` writes the folder number in marker (off when the
 * design hides numbers); `edge` is its size in pixels, small for previews.
 */
export interface GeneratedLook {
  strip: boolean;
  number: boolean;
  edge: number;
  /** A pictogram keeps its whole white plate (style "Vollbild": the plate is made for it, pictogramCover.ts). */
  plate?: boolean;
  /** The font a special card's name is written in on its cover. */
  font?: FontId;
  /** A round label: symbol and name of a special card stay inside the circle. */
  round?: boolean;
}

/** Size of a generated picture: sharp at 300 dpi for printing, a quarter of the pixels for previews and the shelf. */
export const GENERATED_EDGE = { print: 1024, preview: 512 } as const;

const DEFAULT_LOOK: GeneratedLook = { strip: false, number: true, edge: GENERATED_EDGE.print };

function pictureKey(item: StickerItem, look: GeneratedLook = DEFAULT_LOOK): string {
  const p = look.plate ? '|plate' : '';
  if (item.picture?.kind === 'url') return `u:${item.picture.url}${p}`;
  if (item.picture?.kind === 'blob') return `b:${item.picture.id}${p}`;
  return generatedKey(item, look);
}

/** Cache key of a generated picture: everything that is drawn on it, nothing else, so equal stickers share one. */
export function generatedKey(item: StickerItem, look: GeneratedLook): string {
  const number = look.number && item.number ? item.number : '';
  // Only special cards (no number) carry their symbol; a folder never gets a made-up picture.
  const symbol = item.number ? '' : (item.icon.displayName ?? item.icon.name);
  const title = look.strip && item.title.trim() ? item.title.trim() : '';
  return `g:${look.edge}:${placeholderColor(item)}:${number}:${symbol}:${title}:${title && !item.number ? `${look.font ?? ''}${look.round ? 'o' : ''}` : ''}`;
}

/**
 * The flat colour of a sticker without a picture: the colour chosen for it
 * when there is one, else its colour by number. The shelf shows the same
 * (Cover with `color`), and picture and the area around it share it.
 */
export function placeholderColor(item: StickerItem): string {
  return item.color && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color.toLowerCase() : item.flatColor;
}

export interface PictureLease {
  picture: PreparedPicture;
  /** Call when done drawing: the picture may be freed afterwards. */
  release(): void;
}

/**
 * Loads the picture (or draws the placeholder, see GeneratedLook) and its
 * colours, cached per picture. The picture stays valid until `release` is
 * called.
 */
export async function leasePicture(item: StickerItem, look: Partial<GeneratedLook> = {}): Promise<PictureLease> {
  const full = { ...DEFAULT_LOOK, ...look };
  let lease: Lease<LoadedPicture>;
  try {
    lease = await pictures.lease(pictureKey(item, full), () => loadPicture(item, full));
  } catch {
    // A broken picture must not stop the sheet: fall back to the placeholder.
    lease = await pictures.lease(generatedKey(item, full), () => loadGenerated(item, full));
  }
  const pic = lease.value;
  // A colour chosen for the sticker, else the work's, else the picture's own.
  const chosen = item.color ? safeHex(item.color) : undefined;
  const known = item.work?.band ? safeHex(item.work.band) : undefined;
  const base = pic.generated || isSpecialCard(item) ? fromHex(placeholderColor(item)) : (chosen ?? known ?? panelColor(pic.palette));
  return { picture: { ...pic, base }, release: lease.release };
}

/** The colours of the picture, e.g. for colour swatches. */
export async function picturePalette(item: StickerItem): Promise<Palette> {
  const lease = await leasePicture(item);
  lease.release();
  return lease.picture.palette;
}

function safeHex(hex: string): RGB | undefined {
  try {
    return fromHex(hex);
  } catch {
    return undefined;
  }
}

async function loadPicture(item: StickerItem, look: GeneratedLook): Promise<LoadedPicture> {
  if (!item.picture) return loadGenerated(item, look);
  const source = item.picture.kind === 'url' ? item.picture.url : item.picture.blob;
  let image: DrawableImage = await withDecodeSlot(async () => shrink(await loadImageBitmap(source)));
  const paper = onPaper(image);
  if (paper !== image && 'close' in image) image.close();
  image = paper;
  // A pictogram sits small in the middle of its white plate (pictogramCover.ts): the sticker shows only
  // the pictogram with a little white around it, so it fills the picture field.
  // Own stickers from the cover search before 0.4.53 carry no mark: a plate has its own size (pictogramCover.ts PLATE_W × PLATE_H).
  const plate = item.loose && imageSize(image).width === 1600 && imageSize(image).height === 1000;
  if (item.pictogramCover || plate) {
    const cut = trimWhite(image, !!look.plate);
    if (cut !== image && 'close' in image) image.close();
    image = cut;
  } else if (!item.loose) {
    // A cover scanned or saved with white bars beside it: real tapes fill the window to the edge.
    const cut = cutFrame(image);
    if (cut !== image && 'close' in image) image.close();
    image = cut;
  }
  const key = pictureKey(item, look);
  let palette = palettes.get(key);
  if (!palette) {
    // Its colours in a task of their own (see renderItem).
    await nextTask();
    palettes.set(key, (palette = paletteOf(image)));
  }
  return { image, palette, generated: false };
}

/**
 * The picture cut to what is not white or transparent, with a white margin of 8 % around it and at
 * least as wide as high (a pictogram plate keeps its shape for "Vollbild"). Unchanged when nothing is found.
 */
export function trimWhite(image: DrawableImage, plate = false): DrawableImage {
  const { width: w, height: h } = imageSize(image);
  if (w < 4 || h < 4) return image;
  const scan = createCanvas(w, h);
  const sc = get2d(scan);
  sc.drawImage(image, 0, 0, w, h);
  const d = sc.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] > 24 && (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235)) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) { scan.width = scan.height = 0; return image; }
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const pad = Math.round(Math.max(cw, ch) * 0.08);
  let ow = cw + 2 * pad, oh = ch + 2 * pad, top = Math.round((oh - ch) / 2);
  if (ow < oh) ow = oh;
  if (plate) {
    // "Vollbild": the shape of the plate (1.6 : 1), the pictogram 52 % high near the top, the band below free;
    // an upright sticker shows the middle 38 % of the width, the pictogram fits in there.
    oh = Math.round(Math.max(cw, ch) / 0.52);
    ow = Math.round(oh * 1.6);
    top = Math.round(oh * 0.1 + (Math.max(cw, ch) - ch) / 2);
  }
  if (ow >= w * 0.95 && oh >= h * 0.95) { scan.width = scan.height = 0; return image; }
  const out = createCanvas(ow, oh);
  const oc = get2d(out);
  oc.fillStyle = '#ffffff';
  oc.fillRect(0, 0, ow, oh);
  oc.drawImage(scan as unknown as DrawableImage, x0, y0, cw, ch, Math.round((ow - cw) / 2), top, cw, ch);
  scan.width = 0;
  scan.height = 0;
  return out as unknown as DrawableImage;
}

/**
 * A picture with a see-through ground on white paper: a cut-out drawing otherwise vanished on "Klassisch", whose ground
 * takes the picture's own colour, and "Kassette" ran the see-through edge on as black bars. Opaque pictures unchanged.
 */
export function onPaper(image: DrawableImage): DrawableImage {
  const { width: w, height: h } = imageSize(image);
  const s = Math.min(1, 64 / Math.max(w, h, 1));
  const [cw, ch] = [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
  const look = createCanvas(cw, ch);
  const lc = get2d(look);
  lc.drawImage(image, 0, 0, cw, ch);
  const d = lc.getImageData(0, 0, cw, ch).data;
  let see = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) see++;
  look.width = look.height = 0;
  if (see < cw * ch * 0.005) return image;
  const out = createCanvas(w, h);
  const c = get2d(out);
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, w, h);
  c.drawImage(image, 0, 0, w, h);
  return out as unknown as DrawableImage;
}

/**
 * Whether an edge of the picture may be a white bar, seen on a copy of 64 pixels: most covers have none and need no
 * second look at every pixel. Generous on purpose: cutFrame decides.
 */
function whiteEdge(image: DrawableImage): boolean {
  const n = 64;
  const c = createCanvas(n, n);
  const x = get2d(c, { willReadFrequently: true });
  x.drawImage(image, 0, 0, n, n);
  const d = x.getImageData(0, 0, n, n).data;
  // The line 1 is inside a bar of 5 % (3.2 lines) in full; 97 % white there is still far more than half light here.
  const light = (at: (i: number) => number) => {
    let k = 0;
    for (let i = 0; i < n; i++) {
      const p = at(i) * 4;
      if (d[p + 3]! < 128 || (d[p]! > 190 && d[p + 1]! > 190 && d[p + 2]! > 190)) k++;
    }
    return k >= n * 0.6;
  };
  return light((i) => n + i) || light((i) => (n - 2) * n + i) || light((i) => i * n + 1) || light((i) => i * n + n - 2);
}

/**
 * The cover without plain white bars along its edges (a portrait cover saved on a square white ground):
 * a bar counts from 5 % of the width or height, a row or column 97 % white; what stays must be half the picture.
 */
export function cutFrame(image: DrawableImage): DrawableImage {
  const { width: w, height: h } = imageSize(image);
  if (w < 20 || h < 20 || !whiteEdge(image)) return image;
  const scan = createCanvas(w, h);
  const sc = get2d(scan);
  sc.drawImage(image, 0, 0, w, h);
  const d = sc.getImageData(0, 0, w, h).data;
  const white = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return d[i + 3] < 24 || (d[i] > 232 && d[i + 1] > 232 && d[i + 2] > 232);
  };
  const row = (y: number) => { let n = 0; for (let x = 0; x < w; x++) if (white(x, y)) n++; return n >= w * 0.97; };
  const col = (x: number) => { let n = 0; for (let y = 0; y < h; y++) if (white(x, y)) n++; return n >= h * 0.97; };
  let t = 0, b = h - 1, l = 0, r = w - 1;
  while (t < h / 2 && row(t)) t++;
  while (b > h / 2 && row(b)) b--;
  while (l < w / 2 && col(l)) l++;
  while (r > w / 2 && col(r)) r--;
  const minX = w * 0.05, minY = h * 0.05;
  if (l < minX) l = 0;
  if (w - 1 - r < minX) r = w - 1;
  if (t < minY) t = 0;
  if (h - 1 - b < minY) b = h - 1;
  const cw = r - l + 1, ch = b - t + 1;
  if ((cw === w && ch === h) || cw < w / 2 || ch < h / 2) { scan.width = scan.height = 0; return image; }
  const out = createCanvas(cw, ch);
  get2d(out).drawImage(scan as unknown as DrawableImage, l, t, cw, ch, 0, 0, cw, ch);
  scan.width = 0;
  scan.height = 0;
  return out as unknown as DrawableImage;
}

/** The picture at most MAX_PICTURE_EDGE pixels long; the full-size decode is freed right away. */
async function shrink(bitmap: ImageBitmap): Promise<ImageBitmap> {
  const size = fitWithin(bitmap.width, bitmap.height, MAX_PICTURE_EDGE);
  if (size.width === bitmap.width && size.height === bitmap.height) return bitmap;
  try {
    const small = resizeImage(bitmap, size.width, size.height);
    return 'transferToImageBitmap' in small ? small.transferToImageBitmap() : await createImageBitmap(small);
  } finally {
    bitmap.close();
  }
}

let decoding = 0;
const decodeQueue: (() => void)[] = [];

async function withDecodeSlot<T>(work: () => Promise<T>): Promise<T> {
  while (decoding >= PARALLEL_DECODES) await new Promise<void>((resolve) => decodeQueue.push(resolve));
  decoding++;
  try {
    return await work();
  } finally {
    decoding--;
    decodeQueue.shift()?.();
  }
}

function pictureCost(p: LoadedPicture): number {
  const area = (img: DrawableImage | undefined) => (img ? imageSize(img).width * imageSize(img).height : 0);
  return area(p.image) + area(p.backdrop);
}

/** Gives the memory of a picture back at once instead of waiting for the garbage collector. */
function freePicture(p: LoadedPicture): void {
  for (const img of [p.image, p.backdrop]) {
    if (!img) continue;
    if ('close' in img) img.close();
    else if (!('naturalWidth' in img)) {
      img.width = 0;
      img.height = 0;
    }
  }
}

/**
 * The picture of a folder's sticker without one, drawn like the hand-made sticker on
 * the shelf in the Holz style (Cover). The printed sticker looks the
 * same whichever style the app shows: one flat colour, the folder number in
 * marker (unless the design hides numbers) and the title on a strip of paper
 * (with `strip`). With the strip the number sits at the top left, without it
 * big in the middle, so no corner stays empty. No picture is made up for a
 * folder; a special card has a cover with its symbol (loadSpecialCover).
 */
async function loadGenerated(item: StickerItem, look: GeneratedLook): Promise<LoadedPicture> {
  if (isSpecialCard(item)) return loadSpecialCover(item, look);
  const size = look.edge;
  const bg = placeholderColor(item);
  const ink = inkOn(bg);
  const canvas = createCanvas(size, size);
  const ctx = get2d(canvas);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  // Klassisch puts the picture on a blurred copy of itself: here that is just the same colour.
  const backdrop = createCanvas(64, 64);
  const b = get2d(backdrop);
  b.fillStyle = bg;
  b.fillRect(0, 0, 64, 64);
  const title = item.title.trim();
  const strip = look.strip && !!title;
  if (strip || (item.number && look.number)) await handFontsReady();
  if (item.number && look.number) {
    // Not too big: the number is a hint, the card is still about the folder.
    const font = size * (strip ? 0.22 : 0.32);
    ctx.save();
    ctx.fillStyle = ink;
    ctx.font = `${Math.round(font)}px 'Permanent Marker', 'Gochi Hand', sans-serif`;
    ctx.textBaseline = 'alphabetic';
    if (strip) {
      ctx.translate(size * 0.08, size * 0.4);
    } else {
      ctx.textAlign = 'center';
      // Digits are about 0.7 of the font size high: their middle in the middle of the picture.
      ctx.translate(size * 0.5, size * 0.5 + font * 0.35);
    }
    ctx.rotate((-3 * Math.PI) / 180);
    ctx.fillText(item.number, 0, 0);
    ctx.restore();
  }
  // Measured in the size of print, so the preview breaks the title as the PDF does.
  const titleStrip = strip ? scaledStrip(measureTitleStrip(ctx, title, GENERATED_EDGE.print), size / GENERATED_EDGE.print) : undefined;
  if (!item.number) {
    // The symbol a little smaller and higher when the title strip goes below it.
    const icon = await iconImage(item.icon, ink, 2.2);
    const box = symbolBox(size, titleStrip);
    ctx.globalAlpha = 0.95;
    drawContain(ctx, icon, box.x, box.y, box.side, box.side);
    ctx.globalAlpha = 1;
  }
  if (titleStrip) drawTitleStrip(ctx, titleStrip, size);
  return { image: canvas as DrawableImage, backdrop: backdrop as DrawableImage, palette: paletteOf(canvas), generated: true };
}

/** A special card (Schlummerkarte, Stopptanz, Admin-Karte …): no folder, no number, no picture of its own. */
export function isSpecialCard(item: Pick<StickerItem, 'number' | 'folder' | 'picture' | 'loose'>): boolean {
  return !item.number && item.folder === undefined && !item.picture && !item.loose;
}

/**
 * The cover of a special card: its symbol on its colour, a square like an album's cover, so every style handles the
 * card like one with a cover. Where
 * the style writes no title, the name stands on the cover, in the font chosen for the stickers.
 */
async function loadSpecialCover(item: StickerItem, look: GeneratedLook): Promise<LoadedPicture> {
  const size = look.edge;
  const ground = fromHex(placeholderColor(item));
  const ink = coverInk(ground);
  const canvas = createCanvas(size, size);
  const ctx = get2d(canvas);
  ctx.fillStyle = toCss(ground);
  ctx.fillRect(0, 0, size, size);
  // Klassisch washes this out around the cover: the same colour, from a little lighter to a little darker.
  const backdrop = createCanvas(64, 64);
  const b = get2d(backdrop);
  const shade = b.createLinearGradient(0, 0, 64, 64);
  shade.addColorStop(0, toCss(mix(ground, WHITE, 0.35)));
  shade.addColorStop(1, toCss(mix(ground, BLACK, 0.35)));
  b.fillStyle = shade;
  b.fillRect(0, 0, 64, 64);
  const title = look.strip ? item.title.trim() : '';
  let room = { top: size * 0.2, side: size * 0.6 };
  if (title) {
    const font = await loadStickerFont(look.font ?? 'round');
    const px = (n: number) => fontCss(font.title, n);
    const measure: Measure = (text, n) => { ctx.font = px(1000); return (ctx.measureText(text).width * n) / 1000; };
    const fitted = fitText(title, measure, { maxWidth: size * (look.round ? 0.64 : 0.82), maxHeight: size * (look.round ? 0.28 : 0.32), maxLines: 3, maxSize: size * 0.13, minSize: size * 0.05, lineHeight: 1.08 });
    const gap = size * (look.round ? 0.03 : 0.05);
    const side = size * (look.round ? 0.34 : 0.42);
    room = { top: (size - side - gap - fitted.height) / 2, side };
    ctx.font = px(fitted.size);
    ctx.fillStyle = toCss(ink);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    fitted.lines.forEach((l, i) => ctx.fillText(l, size / 2, room.top + side + gap + fitted.size * (0.82 + i * 1.08)));
  }
  drawContain(ctx, await iconImage(item.icon, toCss(ink), 2), (size - room.side) / 2, room.top, room.side, room.side);
  return { image: canvas as DrawableImage, backdrop: backdrop as DrawableImage, palette: paletteOf(canvas), generated: false, coverInk: ink };
}

/** White on the cover of a special card wherever it reads, else dark ink. */
const coverInk = (ground: RGB): RGB => (contrast(WHITE, ground) >= 2.8 ? WHITE : fromHex('#2b2118'));

/** The marker and the handwriting of the app, loaded before they are drawn on a canvas (else the canvas falls back quietly). */
export async function handFontsReady(): Promise<void> {
  try {
    if (typeof document !== 'undefined' && document.fonts) await Promise.all([document.fonts.load("120px 'Permanent Marker'"), document.fonts.load("60px 'Gochi Hand'")]);
  } catch {
    // Without them the text is written in the fallback font; the sticker still works.
  }
}

/** The title strip of a generated picture, measured: lines, font size and the strip's size, in pixels. */
export interface TitleStrip {
  lines: string[];
  font: number;
  w: number;
  h: number;
}

type MeasureCtx = { font: string; measureText(text: string): { width: number } };

/** The title on a strip of paper at the bottom left, at most two lines: how big it gets. */
export function measureTitleStrip(ctx: MeasureCtx, title: string, size: number): TitleStrip {
  const maxW = size * 0.86;
  const pad = size * 0.035;
  let font = size * 0.13;
  let lines: string[] = [];
  for (; font >= size * 0.06; font *= 0.92) {
    ctx.font = stripFont(font);
    lines = wrapLines(ctx, title, maxW - 2 * pad);
    if (lines.length <= 2) break;
  }
  if (lines.length > 2) lines = [lines[0], `${lines[1]} …`];
  const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 2 * pad);
  return { lines, font, w, h: lines.length * font * 1.12 + pad * 1.3 };
}

const scaledStrip = (s: TitleStrip, f: number): TitleStrip => ({ lines: s.lines, font: s.font * f, w: s.w * f, h: s.h * f });

const STRIP_TILT = (-2 * Math.PI) / 180;

/**
 * Where the symbol of a special card goes: in the middle, or with a title
 * strip above it, clear of the strip also where its slant lifts it (a
 * two-line name moves the symbol up and makes it a little smaller).
 */
export function symbolBox(size: number, strip?: Pick<TitleStrip, 'w' | 'h'>): { x: number; y: number; side: number } {
  if (!strip) return { x: size * 0.24, y: size * 0.24, side: size * 0.52 };
  const stripTop = size * 0.91 - strip.h + strip.w * Math.sin(STRIP_TILT);
  const bottom = stripTop - size * 0.04;
  const side = Math.max(size * 0.2, Math.min(size * 0.44, bottom - size * 0.08));
  const y = Math.max(size * 0.04, Math.min(size * 0.16, bottom - side));
  return { x: (size - side) / 2, y, side };
}

function stripFont(px: number): string {
  return `${Math.round(px)}px 'Gochi Hand', 'Comic Sans MS', sans-serif`;
}

/** The title on its strip of paper at the bottom left, slightly askew. */
function drawTitleStrip(ctx: ReturnType<typeof get2d>, strip: TitleStrip, size: number): void {
  const { lines, font, w, h } = strip;
  const pad = size * 0.035;
  const lineH = font * 1.12;
  ctx.font = stripFont(font);
  ctx.save();
  ctx.translate(size * 0.08, size * 0.91 - h);
  ctx.rotate(STRIP_TILT);
  ctx.fillStyle = 'rgb(42 31 22 / 0.25)';
  ctx.fillRect(size * 0.006, size * 0.01, w, h);
  ctx.fillStyle = '#fffcf5';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#2a1f16';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((l, i) => ctx.fillText(l, pad, pad * 0.5 + (i + 1) * lineH - font * 0.22, w - 2 * pad));
  ctx.restore();
}

function wrapLines(ctx: MeasureCtx, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function paletteOf(img: DrawableImage): Palette {
  const n = 64;
  const c = createCanvas(n, n);
  const ctx = get2d(c, { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, n, n);
  return extractPalette(ctx.getImageData(0, 0, n, n).data, n, n);
}

/* ------------------------------------------------------------------ picture sizes */

export interface PixelSize {
  width: number;
  height: number;
}

/** Pixel size of each picture measured so far (as shown), for the hint about pictures too small to print. */
export const pictureSizes = signal<ReadonlyMap<string, PixelSize>>(new Map());
const measuring = new Set<string>();

/**
 * Pixel size a sticker's own picture is drawn with, once it is measured: a
 * bigger picture is shrunk to MAX_PICTURE_EDGE on loading, so the print
 * gets no more than that. Nothing for generated pictures.
 */
export function pictureSizeOf(item: StickerItem): PixelSize | undefined {
  const size = item.picture ? pictureSizes.value.get(pictureKey(item)) : undefined;
  return size && usedPictureSize(size);
}

/**
 * Measures the pictures of these stickers that are not measured yet. Reads
 * only the file headers, so it stays quick for hundreds of photos.
 */
export async function measurePictures(items: readonly StickerItem[]): Promise<void> {
  const todo = new Map<string, Blob | string>();
  for (const item of items) {
    const key = pictureKey(item);
    if (!item.picture || pictureSizes.value.has(key) || measuring.has(key)) continue;
    todo.set(key, item.picture.kind === 'url' ? item.picture.url : item.picture.blob);
  }
  if (!todo.size) return;
  for (const key of todo.keys()) measuring.add(key);
  const found = new Map<string, PixelSize>();
  try {
    for (const [key, source] of todo) {
      try {
        found.set(key, await readPictureSize(source));
      } catch {
        // Not readable: the sheet shows the placeholder for it anyway.
      }
    }
  } finally {
    for (const key of todo.keys()) measuring.delete(key);
  }
  if (found.size) pictureSizes.value = new Map([...pictureSizes.value, ...found]);
}

/** Forgets a cached picture that no sticker shows any more, e.g. the old one after "Anderes Bild". */
function forgetPicture(item: StickerItem) {
  pictures.drop(pictureKey(item));
  pictures.drop(pictureKey(item, { ...DEFAULT_LOOK, plate: true }));
}

/** Pictures that can become stickers. */
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];

/** A picture file as a Blob with its type, also when the system gives none. */
export async function imageBlobOf(s: ByteSource): Promise<Blob> {
  const blob = s.blob ?? new Blob([(await s.read(0, s.size)) as BlobPart]);
  if (blob.type) return blob;
  const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  return new Blob([blob], { type: sniffImageType(head) ?? 'image/jpeg' });
}
