import { computed, effect, signal, untracked } from '@preact/signals';
import type { FirmwareProfile } from '../core/tonuino/card';
import { afterBoxReport, decideProfile, decideRelease, firmwareKnown, profileFromBox, tngReleaseOf, type ProfileDecision } from '../core/tonuino/firmwaredetect';
import type { AdminAccess, TngRelease } from '../core/tonuino/boxguide';
import { modeByCode } from '../core/tonuino/modes';
import {
  applyPlanToCatalog,
  dropPictureTweaks,
  loadCatalog,
  matchLibraryCatalog,
  newCatalog,
  newId,
  parseCatalog,
  saveCatalog,
  serializeCatalog,
  emptyEntry,
  salvageCatalog,
  touchFolder,
  type Catalog,
  type StickerTweaks,
} from '../core/tonuino/catalog';
import { coverFolder, coverMimeType, coverMoves, coversInUse, freeCoverName, loadCovers, saveCovers, type CoverMap } from '../core/tonuino/covers';
import { setAsideUnreadable, unreadableFiles } from '../core/tonuino/unreadable';
import type { FormatSystem, HealthContext, HealthReport } from '../core/tonuino/health';
import type { ExecuteProgress, ExecuteResult, PlanStep, RepairPlan } from '../core/tonuino/repair';
import { cardsAfterOrder, cardsAfterRenames, type CardChange } from '../core/tonuino/movetracks';
import { CATALOG_FILE, COVERS_FILE, folderName, helperFolders, isJunk, parseFolderNumber, parseTempDir, scanSd, type ScanProgress, type SdScan } from '../core/tonuino/sd';
import { macTidyText, tidyMacJunk } from '../core/tonuino/macjunk';
import type { BoxMemory } from '../core/tonuino/remember';
import { SNAPSHOT_LISTING_IS_FAT_ORDER } from '../platform/snapshot';
import type { Dir, Platform, Volume, VolumeInfo } from '../platform/types';
import { kv } from '../platform/web/idb';
import { isAccessLost, isWriteDenied } from '../features/box/writeDenied';
import { CardChangedError, guardDir, isCard, isCardGone, keyOf, memoryKey, OtherCardError, readingAgain, type CardKey } from './cardkey';
import { closeHostFor, writeGuard, type WriteKind } from './writeguard';
import { keepAwakeWhileWriting } from './wakelock';
import { STIL } from '../ui/stil';

/* ------------------------------------------------------------------ settings */

export interface Settings {
  theme: 'auto' | 'light' | 'dark';
  /** Firmware of new boxes. Existing cards keep theirs in the catalog. */
  profile: FirmwareProfile;
  /** File names without text after the number ("001.mp3"). */
  pureNumbers: boolean;
  /** Bring tracks to the same loudness when adding them. */
  normalizeLoudness: boolean;
  /** Convert the MP3s of a quiet album that lossless steps would leave too quiet. */
  boostQuietMp3: boolean;
  /** Bitrate when converting to MP3. */
  bitrateKbps: 96 | 128 | 160 | 192;
  /** Approximate track length when cutting long files at pauses. */
  splitMinutes: number;
  /** Remove tags and embedded pictures from MP3 files on the card. */
  stripTags: boolean;
  /** Show modes for tinkerers (quiz, memory, …). */
  advancedModes: boolean;
  /** How the admin menu of the box opens, for the step-by-step guide. */
  adminAccess: AdminAccess;
  /** Whether the TNG box is from 17.09.2026 or later, for the step-by-step guide. */
  tngRelease: TngRelease;
  /** How cards were written last time. */
  cardMethod: CardMethod;
  /** Address of an ESP32 box in the home network. */
  boxAddress: string;
  /** A short "Pling" when the SD card is finished (src/ui/sound.ts). */
  doneSound: boolean;
  /** The shelf looks up missing covers at iTunes/MusicBrainz by itself. */
  findCovers: boolean;
  /** Extra: "Zusammenfügen" for several tracks on the folder page (src/features/box). */
  joinTracks: boolean;
  /** Extra: Hörspiele and Hörbücher that are converted become mono at half the bitrate (add/process.ts). */
  monoSpeech: boolean;
  /** Extra: several episodes in one folder, one von-bis card each (src/core/tonuino/episodes.ts, box). */
  episodePlanner: boolean;
  /** Extra: a back side per sticker with the track list or a QR code, for duplex printing (stickers/backside.ts). */
  stickerBacks: boolean;
  /** Extra: spoken titles in front of tracks, by the computer's voice (src/features/box, add/process.ts). */
  announceTitles: boolean;
  /** Extra: "Aufnehmen" from the microphone on the folder page and under "Hinzufügen" (src/features/add). */
  recordAudio: boolean;
  /** Keep what is on each opened box on this device, for "Meine Box" without the card (src/app/remembered.ts). */
  rememberBoxes: boolean;
}

/** 'usb': the box writes the card itself (WRITECARD, features/cards); only offered for a box that can. */
export type CardMethod = 'box' | 'qr' | 'reader' | 'wifi' | 'usb';

/** index.html reads this key too, to apply the theme before the first paint. */
export const SETTINGS_KEY = 'tonuino-studio:settings';

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  theme: 'auto',
  profile: 'tng',
  pureNumbers: true,
  normalizeLoudness: true,
  boostQuietMp3: true,
  bitrateKbps: 128,
  splitMinutes: 5,
  stripTags: true,
  advancedModes: false,
  adminAccess: 'buttons',
  tngRelease: 'unknown',
  cardMethod: 'box',
  boxAddress: '',
  doneSound: true,
  findCovers: true,
  joinTracks: false,
  monoSpeech: false,
  episodePlanner: false,
  stickerBacks: false,
  announceTitles: false,
  recordAudio: false,
  rememberBoxes: false,
};

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const stored = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } as Settings & { style?: unknown };
      // Up to 0.1 the app had three looks to pick from; since 0.2 it has one (src/ui/stil.ts).
      delete stored.style;
      return stored;
    }
  } catch {
    // Private mode or blocked storage: defaults it is.
  }
  return { ...DEFAULT_SETTINGS };
}

export const settings = signal<Settings>(loadSettings());

export function updateSettings(patch: Partial<Settings>) {
  settings.value = { ...settings.value, ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings.value));
  } catch {
    // Not persisted; still applies for this session.
  }
}

/** Back to the defaults. Forgets the stored values, so changed defaults of later versions apply too. */
export function resetSettings() {
  try {
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(CARD_METHOD_CHOSEN_KEY);
  } catch {
    // Storage blocked: the defaults still apply for this session.
  }
  settings.value = { ...DEFAULT_SETTINGS, ...phoneDefaults(platform.value) };
}

/** Set once the user picked a way to write cards, so a default of the platform no longer applies. */
const CARD_METHOD_CHOSEN_KEY = 'tonuino-studio:card-method-chosen';

/** The way to write cards, picked by the user (cards page, settings). */
export function chooseCardMethod(cardMethod: CardMethod) {
  updateSettings({ cardMethod });
  try {
    localStorage.setItem(CARD_METHOD_CHOSEN_KEY, '1');
  } catch {
    // Not remembered: the next start offers the platform's default again.
  }
}

function cardMethodChosen(): boolean {
  try {
    return localStorage.getItem(CARD_METHOD_CHOSEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** The Android app writes cards with the phone itself, unless the user picked another way. */
function phoneDefaults(p: Platform | null): Partial<Settings> {
  return p?.mobile && !cardMethodChosen() ? { cardMethod: 'reader' } : {};
}

/* ------------------------------------------------------------------ platform */

export const platform = signal<Platform | null>(null);

/**
 * Whether "Selbst aufnehmen" is offered: switched on in the settings, or
 * always on a phone or tablet, which has its microphone built in.
 */
export function recordingOffered(): boolean {
  return settings.value.recordAudio || !!platform.value?.capabilities.builtInMic;
}

export function plat(): Platform {
  const p = platform.value;
  if (!p) throw new Error('Platform not ready');
  return p;
}

/* ------------------------------------------------------------------ SD card */

/** The addresses (blob:) of the pictures by their entry; a plain Map will do. */
export type CoverUrls = Pick<ReadonlyMap<string, string>, 'get' | 'has' | 'values'>;

export interface CardState {
  volume: Volume;
  status: 'scanning' | 'ready' | 'error';
  progress?: ScanProgress;
  scan?: SdScan;
  report?: HealthReport;
  catalog?: Catalog;
  /** False while the catalog exists only in memory (fresh card, not yet written). */
  catalogOnCard: boolean;
  covers: CoverMap;
  coverUrls: CoverUrls;
  info: VolumeInfo;
  error?: string;
  /** A write on the card failed because the app lacks the rights there (desktop). */
  writeDenied?: boolean;
  /** App files that are on the card but failed to read (unreadable.ts): the app changes nothing in them. */
  unreadable?: string[];
}

export const volumes = signal<Volume[]>([]);
export const needsPermission = signal(false);
/** Web with starten.sh: no card because its server is off or does not let this page in (VolumeWatcher.trouble). */
export const cardTrouble = signal<Platform['volumes']['trouble']>(undefined);
export const card = signal<CardState | null>(null);
/** Hinzufügen put something on a card in this session: "Meine Box" may now ask once to remember the box (remembered.ts). */
export const transferredToCard = signal(false);
/** Hinzufügen holds a recording ("Selbst aufnehmen"): the phone's tabs keep „Aufnehmen“ lit on that page (session.ts). */
export const recordingInImport = signal(false);
/** Folders picked for printing or card writing, kept across pages. */
export const selection = signal<Set<number>>(new Set());
/**
 * Set by the ways that open „Viele Karten auf einmal“ with cards picked for it (a folder, after adding, renumbering):
 * the page then brings the first of them into view, once. Picks left from another page (stickers) do not
 * scroll it: it opens at its top.
 */
export const revealPicked = signal(false);
/** „Modifikationskarten“ from „Mehr“: the cards page opens with the dialog for such a card (Lautstärke, Schlummer, Sperre …). */
export const askSpecialCard = signal(false);
/** The folder open in the Fach of Meine Box (null: „Noch zu tun“). */
export const shelfOpen = signal<number | null>(null);
/** "Sticker anpassen" from a folder: the sticker page opens this folder's sticker for editing. */
export const stickerToEdit = signal<number | null>(null);

/**
 * Right after the start, while the app still looks for the card (the system
 * asked for its drives, a remembered card checked): "Meine Box" and the card
 * box in the sidebar stay calm and empty instead of saying "no card" for a
 * moment and then jumping to the card.
 */
const lookingForCard = signal(true);
export const startingUp = computed(() => lookingForCard.value && !card.value);
/** At most this long; a card that takes longer shows the start page meanwhile. */
const START_LOOK_MS = 3000;

/**
 * A box remembered on this device, shown read only while no card is open
 * („Box merken“, src/app/remembered.ts): its folders as last seen, its
 * catalog and small covers. Never written to.
 */
export interface RememberedView {
  memory: BoxMemory;
  scan: SdScan;
  catalog: Catalog;
  /** Thumbnails by cover entry, as in CardState.coverUrls. */
  coverUrls: Map<string, string>;
  /** The bytes behind them, for the colours of the shelf's stripes (src/bs/streifen.ts). */
  covers?: Map<string, Uint8Array>;
}

export const remembered = signal<RememberedView | null>(null);
/** The remembered box while it stands in for the card: only while no card is open. */
export const shownMemory = computed(() => (card.value ? null : remembered.value));

/** The open card's own catalog: what changes are written to. */
export const cardCatalog = computed(() => card.value?.catalog ?? null);
/** The catalog to show: the open card's, or the remembered box's while no card is open. */
export const catalog = computed(() => cardCatalog.value ?? shownMemory.value?.catalog ?? null);
/** The folders to show, as read from the open card or as remembered. */
export const boxScan = computed<SdScan | undefined>(() => card.value?.scan ?? shownMemory.value?.scan);

/** Said wherever the remembered box cannot do what the card could. */
export const NEEDS_CARD = 'SD-Karte nicht eingesteckt. Zu sehen ist der gemerkte Stand der Box.';
/** The firmware family the last box connected over USB named in this session (Box-Logbuch, „Box erkennen“, a firmware just put on). */
export const boxProfile = signal<FirmwareProfile | null>(null);
/** The version it named with that. */
const boxVersion = signal<{ version?: string; date?: string } | undefined>(undefined);

/**
 * Which firmware the open card is for, and how the app knows: chosen by
 * hand, said by the box over USB, guessed from the announcements on the card,
 * or the default. See src/core/tonuino/firmwaredetect.ts.
 */
export const profileDecision = computed<ProfileDecision>(() => {
  const c = card.value;
  const stored = c?.catalog ? { profile: c.catalog.profile, from: c.catalog.profileFrom } : undefined;
  const box = boxProfile.value;
  if (box && stored?.from !== 'manual' && stored?.from !== 'box') return { profile: box, source: 'box' };
  // A remembered box knows its firmware as the card did: chosen, said by the box, or what its announcements said.
  const r = shownMemory.value;
  if (!c && r) {
    const d = decideProfile({ profile: r.catalog.profile, from: r.catalog.profileFrom }, undefined, settings.value.profile);
    return d.source === 'default' && r.memory.sounds ? { profile: r.memory.sounds.profile, source: 'sounds', files: r.memory.sounds.files } : d;
  }
  if (!c) return { profile: settings.value.profile, source: 'default' };
  return decideProfile(stored, c.scan, settings.value.profile);
});
export const profile = computed<FirmwareProfile>(() => profileDecision.value.profile);
/** Whether a card read from the reader can be told by that firmware, or may mean something else (firmwareKnown). */
export const firmwareIsKnown = computed<boolean>(() => firmwareKnown(profileDecision.value));

/**
 * Whether the box of the open card runs TNG of 17.09.2026 or newer: what the
 * box named at its start (kept in the card's catalog or said in this session,
 * „automatisch erkannt“), else the setting.
 */
export const releaseDecision = computed<{ release: TngRelease; detected: boolean }>(() => {
  return decideRelease(catalog.value?.firmware, boxVersion.value, settings.value.tngRelease);
});

let unsubscribe: (() => void) | null = null;
let stopDenied: (() => void) | null = null;
let stopAwake: (() => void) | null = null;
let stopChanged: (() => void) | null = null;
let openSeq = 0;

type CardWork = typeof import('./cardwork');
let work: Promise<CardWork> | undefined;
/** The part for an open SD card (cardwork.ts), loaded once; openVolume waits for it before the card is ready. */
function cardWork(): Promise<CardWork> {
  return (work ??= import('./cardwork')
    // A browser never asks again for a script that failed once: the second try goes to a new address (as nochEinmal() in src/bs/fenster.tsx).
    .catch((e) => {
      const url = /(https?:\/\/[^\s'"]+?\.js)\b/.exec(String(e?.message ?? ''))?.[1];
      return url ? (import(/* @vite-ignore */ `${url}?n=${Date.now()}`) as Promise<CardWork>) : Promise.reject(e);
    })
    .catch(() => {
      work = undefined;
      throw new Error('Ein Teil der App ließ sich nicht laden.');
    }));
}

export function boot(p: Platform) {
  platform.value = p;
  const phone = phoneDefaults(p);
  if (phone.cardMethod && settings.value.cardMethod !== phone.cardMethod) settings.value = { ...settings.value, ...phone };
  // Closing the app in the middle of a long write asks first.
  writeGuard.connect(closeHostFor(p));
  // ...and keeps the screen on, so the computer or phone does not fall asleep in the middle.
  stopAwake?.();
  stopAwake = keepAwakeWhileWriting(writeGuard.running);
  unsubscribe?.();
  lookingForCard.value = true;
  let selecting: Promise<void> | undefined;
  unsubscribe = p.volumes.subscribe((list) => {
    volumes.value = list;
    // A drive that went away may come back as another card (Windows gives it the same letter): look at it anew.
    for (const id of setAside) if (!list.some((v) => v.id === id)) setAside.delete(id);
    needsPermission.value = !!p.volumes.needsPermission;
    cardTrouble.value = p.volumes.trouble;
    const current = card.value?.volume;
    // A card read as a snapshot (Firefox, Safari) is never in the list, and it stays open without the card; so is the example box.
    if (current && current.access !== 'snapshot' && !current.example && !list.some((v) => v.id === current.id)) {
      closeCard();
    }
    if (!card.value && list.length) selecting = autoSelect(list).catch(() => undefined);
  });
  // The first list is known and a card in it looked at (or it takes too long): from now on "no card" is true.
  const looked = (async () => {
    await p.volumes.settled?.().catch(() => undefined);
    await selecting;
  })();
  void Promise.race([looked, new Promise((r) => setTimeout(r, START_LOOK_MS))]).then(() => (lookingForCard.value = false));
  stopDenied?.();
  stopDenied = p.volumes.onWriteDenied?.((id) => void noteWriteDenied(id)) ?? null;
  p.volumes.holdWhile?.(writesOnCard);
  stopChanged?.();
  stopChanged = p.volumes.onChanged?.((id) => void readChanged(id)) ?? null;
}

/** A job runs that changes the card (downloads and a selection only wait in the app). */
const writesOnCard = () => writeGuard.running.peek().some((k) => k !== 'firmware' && k !== 'downloads' && k !== 'selection');

/** Another tab wrote on the open card: what it did shows here, too. A tab in the background waits until it is looked at (autoRefresh.ts). */
async function readChanged(volumeId: string): Promise<void> {
  if (writesOnCard() || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
  if (card.peek()?.status === 'ready' && card.peek()?.volume.id === volumeId) await rescan().catch(() => undefined);
}

/**
 * Writing on the open card failed for lack of rights: "Meine Box" says so
 * from now on, with what the platform now knows about the card.
 */
export async function noteWriteDenied(volumeId: string): Promise<void> {
  const s = card.value;
  if (!s || s.volume.id !== volumeId || s.volume.access === 'snapshot') return;
  card.value = { ...s, writeDenied: true };
  const info = await volumeInfo(s.volume, s.info);
  const now = card.value;
  if (now?.volume.id === volumeId) card.value = { ...now, info };
}

/**
 * "Schreibrechte holen" (desktop, Linux): mounts the card again for this
 * user and opens it from where it is mounted now.
 */
export async function fixCardAccess(): Promise<void> {
  const s = card.value;
  const v = plat().volumes;
  if (!s || !v.fixAccess) return;
  const hadCatalog = s.catalogOnCard;
  const fresh = await v.fixAccess(s.volume);
  // The system needs a moment after mounting again: the volume list settles (the watcher polls
  // every 1.5 s) and the card is read in full only then. Read too early, the card looked empty:
  // folders without names, covers and tags.
  await new Promise((r) => setTimeout(r, FIX_SETTLE_MS));
  await openVolume(fresh);
  // A catalog that was there before and is not found now was not read: read once more.
  for (let i = 0; i < 3 && hadCatalog && card.value?.volume.id === fresh.id && card.value.status === 'ready' && !card.value.catalogOnCard; i++) {
    await new Promise((r) => setTimeout(r, FIX_SETTLE_MS));
    await openVolume(card.value.volume);
  }
}

/** How long "Schreibrechte holen" waits for the card to be mounted for good. */
export const FIX_SETTLE_MS = 2000;

/** A drive the system reports as built in, e.g. a second partition mounted under /media. */
export function isBuiltInDrive(v: Volume): boolean {
  return v.info.removable === false;
}

/** Drives the user closed with "Andere Karte wählen": not opened by themselves again. */
const setAside = new Set<string>();

/**
 * "Andere Karte wählen": closes the open card without ejecting it, so the
 * start page offers the drives to pick from. In the browser the app also
 * forgets a drive that is no box (other files on it, or nothing): a wrongly
 * picked folder would open by itself again after a reload. A real box stays
 * remembered for next time; the card picked now is the newer one and wins
 * after a reload.
 */
export async function chooseOtherCard(): Promise<void> {
  const s = card.value;
  const volume = s?.volume;
  const foreign = !!s && !s.catalogOnCard && s.scan?.kind !== 'tonuino';
  if (volume) setAside.add(volume.id);
  closeCard();
  const p = platform.peek();
  if (volume && foreign && p && !p.capabilities?.sdAutoDetect) await p.volumes.forget?.(volume).catch(() => undefined);
}

/** Bigger than any SD card a TonUINO box takes. */
const MAX_CARD_BYTES = 512 * 1024 ** 3;

/**
 * Whether a plugged-in drive could be the box's SD card: a FAT file system
 * (or one the system does not name, e.g. "fuseblk") and not bigger than a card.
 * A USB hard disk with ext4 or NTFS, or one with 900 GB, is not.
 */
export function looksLikeCard(v: Volume): boolean {
  return fileSystemOfACard(v) && (v.info.totalBytes ?? 0) <= MAX_CARD_BYTES;
}

/** FAT or exFAT (or not known): the box's player reads no other file system. */
function fileSystemOfACard(v: Volume): boolean {
  const fs = v.info.fsType?.toLowerCase();
  return !fs || fs === 'fuseblk' || /fat|msdos/.test(fs);
}

/**
 * Prefers a card that already holds TonUINO content when several drives are
 * plugged in. Built-in drives, and drives that do not look like a card, are
 * never opened by themselves: the user picks them on the start page if they
 * really are the card.
 */
async function autoSelect(all: Volume[]) {
  const v = await cardAmong(all);
  if (v && !card.value) return openVolume(v);
}

/**
 * The drive autoSelect opens, if any. `overFolder`: a folder of the computer is open in place of the card
 * (the working copy). Then a single drive with other files on it, a USB stick, is no reason to leave it;
 * an empty one may be a new card.
 */
export async function cardAmong(all: readonly Volume[], overFolder = false): Promise<Volume | undefined> {
  // Only drives the box could read: a Linux disk named "SD" that once got a tonuino-studio.json
  // (a big disk with games and system backups) was opened by itself and read for minutes.
  const list = all.filter((v) => !isBuiltInDrive(v) && !setAside.has(v.id) && fileSystemOfACard(v));
  const others = new Set<Volume>();
  for (const v of list) {
    try {
      const names = (await v.root.list()).map((e) => e.name.toLowerCase());
      const box = names.some((n) => n === 'mp3' || n === 'advert' || n === 'tonuino-studio.json');
      // On a disk bigger than any card, folders 01–12 are more likely photos sorted by month.
      if (box || (looksLikeCard(v) && names.some((n) => /^\d\d$/.test(n)))) return v;
      if (overFolder && names.some((n) => !isJunk(n))) others.add(v);
    } catch {
      // Unreadable drive: skip.
      if (overFolder) others.add(v);
    }
  }
  const left = list.filter((v) => !others.has(v));
  return left.length === 1 && looksLikeCard(left[0]) ? left[0] : undefined;
}

/** The address of each picture of the open card, by its bytes. */
const coverAddresses = new Map<Uint8Array, string>();

/** Before other covers are shown: frees the addresses of the pictures that are not among them. */
function revokeCovers(next?: CoverMap) {
  const stay = new Set(next?.values());
  for (const [bytes, url] of coverAddresses) {
    if (stay.has(bytes)) continue;
    URL.revokeObjectURL(url);
    coverAddresses.delete(bytes);
  }
}

/**
 * The addresses of these covers, each made when it is first asked for: 90 at once held the start up for 130 ms. A
 * picture that stays keeps its address, so a new cover does not load all the others again.
 */
function coverUrls(covers: CoverMap): CoverUrls {
  const get = (name: string) => {
    const bytes = covers.get(name);
    if (!bytes) return undefined;
    let url = coverAddresses.get(bytes);
    if (!url) coverAddresses.set(bytes, (url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: coverMimeType(name) }))));
    return url;
  };
  return { get, has: (name) => covers.has(name), values: () => [...covers.keys()].map((name) => get(name)!).values() };
}

export function closeCard() {
  // A reading under way is of a card that is gone: it must not open it again at its end.
  openSeq++;
  lastRead = undefined;
  revokeCovers();
  card.value = null;
  selection.value = new Set();
}

/** Flushes and unmounts the card so it can be pulled out safely. Says what the tidying before found (see ejectVolume). */
export async function ejectCard(): Promise<string | undefined> {
  const s = card.value;
  if (!s) return undefined;
  const note = await ejectVolume(s.volume);
  closeCard();
  return note;
}

/**
 * Removes the hidden files macOS left right before ejecting,
 * when the app may write to the card, then ejects it. Returns what the
 * tidying found in words for the message, or undefined.
 */
export async function ejectVolume(volume: Volume): Promise<string | undefined> {
  const writable = volume.access !== 'snapshot' && volume.info.writable !== false && !volume.info.readOnly;
  const tidy = writable ? await tidyMacJunk(volume.root).catch(() => undefined) : undefined;
  await plat().volumes.eject(volume);
  return macTidyText(tidy);
}

export function healthContext(state: Pick<CardState, 'catalog' | 'info'> & { volume?: Volume }): HealthContext {
  const c = state.catalog;
  const ranged = new Set<number>();
  for (const [key, f] of Object.entries(c?.folders ?? {})) {
    const params = f.card ? modeByCode(f.card.mode)?.params : undefined;
    if (params === 'track' || params === 'range') ranged.add(Number(key));
  }
  for (const x of c?.extraCards ?? []) if (x.folder > 0) ranged.add(x.folder);
  const snapshot = state.volume?.access === 'snapshot';
  return {
    profile: c?.profile ?? settings.value.profile,
    tngRelease: tngReleaseOf(c?.firmware) ?? settings.value.tngRelease,
    volume: state.info,
    formatChecked: !!c?.formatChecked,
    // A card the browser only read (Firefox, Safari) cannot be rebuilt from here.
    pieces: snapshot ? undefined : c?.pieces,
    trustsDirectoryOrder: snapshot ? SNAPSHOT_LISTING_IS_FAT_ORDER : true,
    foldersWithRangeCards: ranged,
    keepRootJunk: snapshot,
    canUnlock: !!state.volume?.root.makeWritable,
    system: formatSystem(),
    pureNumbers: settings.value.pureNumbers,
  };
}

/** The system whose way to look at the card's format the hints name (health.ts checkFormat). */
function formatSystem(): FormatSystem | undefined {
  const p = platform.value;
  if (!p) return undefined;
  if (p.mobile || p.handheld) return 'phone';
  // A Chromebook counts as Linux for the platform (detectOs), but has no „Laufwerke“ to look in.
  if (typeof navigator !== 'undefined' && /CrOS/.test(navigator.userAgent)) return 'chromeos';
  return p.os;
}

/**
 * What the platform knows about the card. A card read as a snapshot keeps
 * its own info: its copy makes up the times of staged files (Date.now()),
 * and the health check must not judge the format by them (fileTimesFromCard).
 */
export async function volumeInfo(volume: Volume, fallback: VolumeInfo = volume.info): Promise<VolumeInfo> {
  if (volume.access === 'snapshot' || volume.example) return volume.info;
  return plat().volumes.info(volume).catch(() => fallback);
}

/** The open card as it was before "Neu einlesen", until it is closed or another drive is opened: what is changed meanwhile is meant for it. */
let lastRead: { key: CardKey; catalogOnCard: boolean; scan?: SdScan } | undefined;

/** The open card, also while it is being read again (then as it was known before). */
function keyNow(): CardKey | undefined {
  const s = card.peek();
  return keyOf(s) ?? (s?.status === 'scanning' ? lastRead?.key : undefined);
}

/** The key for a change made without one. While a card is read for the first time there is none: say so, a change never goes without a word. */
function keyForChange(): CardKey | undefined {
  const key = keyNow();
  if (!key && card.peek()?.status === 'scanning') throw new Error('Die SD-Karte wird gerade eingelesen.');
  return key;
}

/** Both empty, or one file in common: a card without tonuino-studio.json that was read again, not the next one in the same reader. */
function sameFiles(a: SdScan, b: SdScan): boolean {
  const names = (s: SdScan) => s.folders.flatMap((f) => f.tracks.map((t) => `${f.name}/${t.name}/${t.size}`));
  const old = new Set(names(a));
  const now = names(b);
  return old.size ? now.some((x) => old.has(x)) : !now.length;
}

export async function openVolume(volume: Volume) {
  // Another card found in its place (cardgate.ts): the watcher has a new entry for it, the old one opens nothing any more.
  volume = volumes.peek().find((v) => v.id === volume.id && !!v.claim) ?? volume;
  const seq = ++openSeq;
  const before = card.value;
  const beforeKey = keyOf(before);
  if (before && beforeKey) lastRead = { key: beforeKey, catalogOnCard: before.catalogOnCard, scan: before.scan };
  if (lastRead?.key.volumeId !== volume.id) lastRead = undefined;
  revokeCovers();
  card.value = { volume, status: 'scanning', catalogOnCard: false, covers: new Map(), coverUrls: new Map(), info: volume.info };
  const loading = cardWork();
  loading.catch(() => undefined); // told below, once the card is read
  try {
    const known = lists.get(volume.root), writes = ownWrites;
    const info = await volumeInfo(volume);
    const scan = await scanSd(volume.root, {
      onProgress: (progress) => {
        if (seq === openSeq && card.value) card.value = { ...card.value, progress };
      },
    });
    const { checkHealth, tidyFolder } = await loading;
    const listed = await listText(volume.root).catch(() => undefined);
    let catalog = await loadCatalog(volume.root).catch(() => null);
    const catalogOnCard = !!catalog;
    // Web addresses in titles go without a word; the card gets the clean names with the next change.
    if (catalog) catalog = tidyCatalog(catalog, tidyFolder);
    if (!catalog) catalog = (await restoreFromLibrary(scan)) ?? newCatalog('Meine TonUINO-Box', settings.value.profile);
    // Without the file on the card the catalog gets a new id each time: the same card keeps the one it had, so nothing takes it for another.
    if (!catalogOnCard && seq === openSeq && lastRead && !lastRead.catalogOnCard && lastRead.scan && sameFiles(lastRead.scan, scan)) catalog = { ...catalog, id: lastRead.key.catalogId };
    const covers = volume.exampleCovers && !(await volume.root.exists(COVERS_FILE)) ? new Map(volume.exampleCovers) : await loadCovers(volume.root).catch(() => new Map() as CoverMap);
    if (seq !== openSeq) return;
    // A change begun before wrote the list after it was read here: once more, what was read is older.
    const stored = lists.get(volume.root);
    if (stored !== known && stored !== listed) return openVolume(volume);
    if (listed === undefined) lists.delete(volume.root);
    else lists.set(volume.root, listed);
    if (writes === ownWrites) readings.set(volume.root, scan);
    const state: CardState = { volume, status: 'ready', scan, catalog, catalogOnCard, covers, coverUrls: coverUrls(covers), info };
    const unreadable = unreadableFiles(volume.root);
    if (unreadable.length) state.unreadable = unreadable;
    state.report = checkHealth(scan, healthContext(state));
    card.value = state;
  } catch (e) {
    if (seq !== openSeq) return;
    card.value = { volume, status: 'error', catalogOnCard: false, covers: new Map(), coverUrls: new Map(), info: volume.info, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * The list of the box (tonuino-studio.json) as the app last read or wrote it, by the root of its card; null: the card
 * had none. What is on the card says before every change whether it is still that card and whether another tab
 * or program changed the names meanwhile.
 */
const lists = new WeakMap<Dir, string | null>();
/**
 * A card without a list is known by its files (daten 2): how it was read last, as long as the app has not written on it
 * since. What it changed itself must not make it another card.
 */
const readings = new WeakMap<Dir, SdScan>();
let ownWrites = 0;
function noteOwnWrite(root: Dir): void {
  ownWrites++;
  readings.delete(root);
}

const listText = async (root: Dir): Promise<string | null> => ((await root.exists(CATALOG_FILE)) ? new TextDecoder().decode(await root.read(CATALOG_FILE)) : null);

/** Writes the catalog of the open card and remembers it as the one there. */
async function storeCatalog(root: Dir, c: Catalog): Promise<void> {
  lists.set(root, await saveCatalog(root, c));
}

/**
 * Before a change of the open card, once per job, not per file: reads its
 * list on the card. Another card: it is opened, and this throws
 * (OtherCardError). The same one, changed meanwhile by another tab: its names
 * and covers count from now on, so the change goes on top of them. Runs in
 * `inOrder`. True when something had changed.
 */
async function freshCard(key: CardKey, change = true): Promise<boolean> {
  const s = card.peek();
  if (!isCard(s, key) || s.status !== 'ready') return false;
  const root = s.volume.root;
  const known = lists.get(root);
  if (known === undefined) return false;
  if (change) await s.volume.claim?.();
  const now = await listText(root).catch(async (e: unknown) => {
    throw await cardError(root, { lost: () => undefined }, e);
  });
  // "Neu einlesen" began meanwhile: wait for it like any change, then compare with what it found.
  if (readingAgain(card.peek(), key)) return freshAfter(key, change);
  if (!isCard(card.peek(), key)) throw new OtherCardError(card.peek());
  if (now === known) return false;
  const c = now === null ? null : parseCatalog(now);
  if (!c || known === null || c.id !== key.catalogId) {
    exchanged(s.volume);
    // Another card was seen, not an empty reader (that is what no open card would say).
    throw new OtherCardError(card.peek() ?? s);
  }
  const { checkHealth, tidyFolder } = await cardWork();
  const covers = await loadCovers(root).catch(() => null);
  const s2 = card.peek();
  if (readingAgain(s2, key)) return freshAfter(key, change);
  if (!isCard(s2, key)) throw new OtherCardError(s2);
  lists.set(root, now!);
  const next: CardState = { ...s2, catalog: tidyCatalog(c, tidyFolder), catalogOnCard: true };
  if (covers) {
    next.covers = covers;
    next.coverUrls = coverUrls(covers);
    revokeCovers(covers);
  }
  next.report = next.scan ? checkHealth(next.scan, healthContext(next)) : next.report;
  card.value = next;
  return true;
}

/**
 * Before names or covers are written: a card without a list is told by its titles. Else the first name noted would put
 * the list of the card before on it, and from then on it would pass for that card in every job.
 */
async function freshForWrite(key: CardKey): Promise<void> {
  if (!(await freshCard(key))) await unlistedChanged(key);
}

/** freshCard once more when the reading that began meanwhile is done. */
async function freshAfter(key: CardKey, change: boolean): Promise<boolean> {
  await readAgain(key);
  if (!isCard(card.peek(), key)) throw new OtherCardError(card.peek());
  return freshCard(key, change);
}

/** Another card is where `volume` was, and nobody saw the first one go: it goes now, the other one is opened. */
function exchanged(volume: Volume): void {
  const v = platform.peek()?.volumes;
  if (v?.exchanged) return v.exchanged(volume);
  closeCard();
  void openVolume(volume);
}

/**
 * A card without a list has no id: whether its first and last titles are still those that were read (two looks per
 * folder, no new reading of the card). True when some are not; with none of them left it is another card (OtherCardError).
 */
async function unlistedChanged(key: CardKey): Promise<boolean> {
  const s = card.peek();
  const root = s?.volume.root;
  const read = root && lists.get(root) === null ? readings.get(root) : undefined, writes = ownWrites;
  if (!root || !read || !isCard(s, key)) return false;
  const list = await root.list().catch(async (e: unknown) => {
    throw await cardError(root, { lost: () => undefined }, e);
  });
  const same = await Promise.all(read.folders.map(async (f) => {
    const dir = await root.dir(f.name).catch(() => null);
    const ends = [...new Set([f.tracks[0], f.tracks.at(-1)])].filter((t) => !!t);
    return !!dir && (await Promise.all(ends.map(async (t) => (await dir.source(t.name).catch(() => null))?.size === t.size))).every(Boolean);
  }));
  // "Neu einlesen" began meanwhile: wait for it as freshCard does, then compare with what it found.
  const again = readingAgain(card.peek(), key);
  if (again) await readAgain(key);
  if (!isCard(card.peek(), key)) throw new OtherCardError(card.peek());
  // The app itself changed something meanwhile: this look says nothing.
  if (again || writes !== ownWrites) return true;
  const known = same.filter((_, i) => read.folders[i].tracks.length);
  if (known.length && !known.some(Boolean)) {
    exchanged(s.volume);
    throw new OtherCardError(card.peek() ?? s);
  }
  return !same.every(Boolean) || list.filter((e) => e.kind === 'directory' && parseFolderNumber(e.name) !== null).length !== same.length;
}

/** Whether the titles in these folders are others than those that were read: another program changed them, the list of the card says nothing about it. */
async function foldersChanged(key: CardKey, folders: readonly number[]): Promise<boolean> {
  const s = card.peek();
  if (!isCard(s, key) || !s.scan) return false;
  for (const n of folders) {
    const f = s.scan.folders.find((x) => x.number === n);
    if (!f) continue;
    const dir = await s.volume.root.dir(f.name).catch(() => null);
    const now = new Map((await dir?.list().catch(() => null))?.map((e) => [e.name, e.size ?? 0]) ?? []);
    if (f.tracks.some((t) => now.get(t.name) !== t.size)) return true;
  }
  return false;
}

/**
 * Before a job that moves, renames or deletes files: they must still be as
 * they were read, else the plan was made for something else. Throws
 * CardChangedError when they are not; they are read again then.
 */
async function sureOfFiles(key: CardKey | undefined, folders: readonly number[] = []): Promise<void> {
  const s = card.peek();
  if (!key || !isCard(s, key)) return;
  if (!(await inOrder(() => freshCard(key))) && !(await unlistedChanged(key)) && !(await foldersChanged(key, folders))) return;
  const before = s.scan;
  const scan = await rescan(key);
  if (before && scan && JSON.stringify([before.folders, before.tempDirs]) !== JSON.stringify([scan.folders, scan.tempDirs])) throw new CardChangedError();
}

/** Before a job that adds files: the open card is still the one on the reader, no other tab writes on it, and the app knows what is there now. */
export async function upToDate(key: CardKey | undefined): Promise<void> {
  if (key && ((await inOrder(() => freshCard(key))) || (await unlistedChanged(key)))) await rescan(key);
}

/** The catalog with its folders' names tidied (tidyFolder); the same object when nothing changes. */
function tidyCatalog(c: Catalog, tidyFolder: CardWork['tidyFolder']): Catalog {
  let folders: Catalog['folders'] | undefined;
  for (const [key, f] of Object.entries(c.folders)) {
    const t = tidyFolder(f);
    if (t === f) continue;
    folders ??= { ...c.folders };
    folders[key] = t;
  }
  return folders ? { ...c, folders } : c;
}

/** Two readings of a card that found the same (only the time of reading differs). */
export function sameScan(a: SdScan, b: SdScan): boolean {
  return JSON.stringify({ ...a, scannedAt: 0 }) === JSON.stringify({ ...b, scannedAt: 0 });
}

/** The card open now (or the remembered box shown in its place), for a job or a dialog that writes later (cardkey.ts). */
export function openCardKey(): CardKey | undefined {
  return keyNow() ?? (card.peek() ? undefined : memoryKey(shownMemory.peek()));
}

/** Throws unless the card of the key is the open one: nothing may be written onto another. */
export function needCard(key: CardKey): void {
  const s = card.peek();
  if (isCard(s, key)) return;
  throw readingAgain(s, key) ? new Error('Die SD-Karte wird gerade neu eingelesen.') : new OtherCardError(s);
}

/** Like needCard, for a change that is kept for later while the remembered box is shown without its card. */
export function needBox(key: CardKey): void {
  if (key.volumeId || card.peek()) needCard(key);
}

/**
 * Follows the card of a running job: `signal` is aborted as soon as the card
 * is pulled or another one is open, and `lost()` says so in words; it stays
 * lost, also when a card comes back. `check` throws then. `stop` ends it. Without a key (a card without catalog) nothing is followed.
 */
export function watchCard(key: CardKey | undefined): { signal: AbortSignal; lost: () => OtherCardError | undefined; check: () => void; stop: () => void } {
  const ctrl = new AbortController();
  let lost: OtherCardError | undefined;
  const stop = effect(() => {
    const s = card.value;
    if (!key || lost || isCard(s, key) || readingAgain(s, key)) return;
    lost = new OtherCardError(s);
    untracked(() => ctrl.abort(lost));
  });
  const check = () => {
    if (lost) throw lost;
  };
  return { signal: ctrl.signal, lost: () => lost, check, stop };
}

/**
 * Why a job on a card failed: a pulled card makes the first write fail before
 * the platform says it is gone, with words of its own ("Auf diesen Ort darf …").
 */
export async function cardError(root: Dir, watch: { lost: () => OtherCardError | undefined }, e: unknown): Promise<unknown> {
  // The gate (cardgate.ts) saw another card: it says so better than "no card open" while that one is not read yet.
  if (isCardGone(e)) return e;
  if (isAccessLost(e) || isWriteDenied(e)) return watch.lost() ?? e;
  const there = await root.list().then(
    () => true,
    () => false,
  );
  return watch.lost() ?? (there ? e : new OtherCardError(null));
}

/**
 * Runs `work`, which writes file after file, on the card of `key`. Once that
 * card is gone nothing goes through `root` any more, also not onto the next
 * card under the same path, and the job fails with the reason.
 */
export async function workOnCard<T>(key: CardKey | undefined, work: (root: Dir, signal: AbortSignal) => Promise<T>): Promise<T> {
  if (key) needCard(key);
  const s = card.peek();
  if (!s) throw new OtherCardError(null);
  await sureOfFiles(key);
  const watch = watchCard(key);
  try {
    const r = await work(guardDir(s.volume.root, (writes) => { watch.check(); if (writes) noteOwnWrite(s.volume.root); }), watch.signal);
    watch.check();
    return r;
  } catch (e) {
    throw await cardError(s.volume.root, watch, e);
  } finally {
    watch.stop();
  }
}

/**
 * Reads the card again after changes. Keeps the catalog in memory. With
 * `key`, only that card. While "Neu einlesen" runs it waits: the card is not
 * ready before its catalog is there, and what that reading saw may be older
 * than the changes.
 */
export async function rescan(key = keyNow()): Promise<SdScan | undefined> {
  while (key && readingAgain(card.peek(), key)) await readAgain(key);
  const s = card.value;
  if (s?.status !== 'ready' || (key && !isCard(s, key))) return;
  const seq = openSeq;
  const own = keyOf(s);
  // The names and covers with it, when another tab changed them.
  if (own) await inOrder(() => freshCard(own, false));
  const writes = ownWrites;
  const scan = await scanSd(s.volume.root);
  if (writes === ownWrites) readings.set(s.volume.root, scan);
  const info = await volumeInfo(s.volume, s.info);
  const { checkHealth } = await cardWork();
  if (key && seq !== openSeq) return rescan(key);
  if (seq !== openSeq || !card.value || (key && !isCard(card.value, key))) return;
  // Nothing changed on the card (the usual case when the window gets the focus again): the state stays
  // as it is, so the shelf, the open folder and the sidebar are not all drawn again for nothing.
  const prev = card.value;
  if (prev.status === 'ready' && prev.scan && sameScan(prev.scan, scan) && JSON.stringify(prev.info) === JSON.stringify(info)) return prev.scan;
  const next: CardState = { ...card.value, scan, info, status: 'ready' };
  next.report = checkHealth(scan, healthContext(next));
  card.value = next;
  return scan;
}

/* ------------------------------------------------------------------ catalog */

const LIBRARY_PREFIX = 'library:';

/** A catalog this computer has seen for a card whose own catalog is gone. */
async function restoreFromLibrary(scan: SdScan): Promise<Catalog | null> {
  if (scan.kind !== 'tonuino' || !scan.folders.length) return null;
  const copies: Catalog[] = [];
  for (const key of await kv.keys(LIBRARY_PREFIX)) {
    const text = await kv.get<string>(key);
    const c = text ? parseCatalog(text) : null;
    if (c) copies.push(c);
  }
  // Only when every folder matches exactly (see matchLibraryCatalog).
  const match = matchLibraryCatalog(scan, copies);
  // Under a new id: should the card be a copy of another box, that box's backup stays as it is.
  // The format seen on that card says nothing about this one, and neither does what was deleted there.
  return match ? { ...match, id: newId(), formatChecked: undefined, pieces: undefined } : null;
}

/**
 * Changes the catalog, writes it to the card and keeps a copy on this
 * computer. `key`: the card the change is meant for, taken when the job or
 * the dialog began; with another card open by now nothing is written and it
 * throws (OtherCardError). Without it, the card open at the call counts.
 * `gone`: folders just deleted from the card. They leave the last reading of
 * the card in the same step; else each shows as an unnamed folder
 * („Ordner 01“) until the card is read again, which takes seconds.
 */
export async function updateCatalog(mutate: (c: Catalog) => void, opts: { touchFolders?: number[]; gone?: number[]; key?: CardKey } = {}) {
  // The remembered box is never changed: say so instead of doing nothing.
  if (!card.value && shownMemory.value) throw new Error(NEEDS_CARD);
  const key = opts.key ?? keyForChange();
  if (!key) return;
  // Made while the card was read again: that it did not reach the card has to be said as well.
  const say = opts.key || card.value?.status === 'scanning';
  await inOrder(async () => {
    await readAgain(key);
    if (!(await changeCatalog(key, mutate, opts)) && say) throw new OtherCardError(card.value);
  });
}

/** Waits while the card of the key is being read again: its catalog is not there meanwhile. */
function readAgain(key: CardKey): Promise<void> {
  if (!readingAgain(card.peek(), key)) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = effect(() => {
      if (readingAgain(card.value, key)) return;
      queueMicrotask(() => stop());
      resolve();
    });
  });
}

/**
 * Catalog and cover changes reach the card one after the other, each on top
 * of what the one before left. Two quick edits (typing a title, then a click
 * on "Hörbuch") both end up on the card instead of the second undoing the first.
 */
let queue: Promise<unknown> = Promise.resolve();

function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

/** One catalog change, made to the catalog as it is now. Runs in `inOrder`. False when another card is open by now: the change was meant for the one before. */
async function changeCatalog(key: CardKey, mutate: (c: Catalog) => void, opts: { touchFolders?: number[]; gone?: number[] } = {}): Promise<boolean> {
  if (isCard(card.value, key)) await freshForWrite(key);
  const s = card.value;
  if (!isCard(s, key)) return false;
  const c: Catalog = structuredClone(s.catalog);
  mutate(c);
  // Files of an interrupted change still wait in a helper folder: noting such a folder now would drop their titles.
  const waiting = new Set(s.scan?.tempDirs.flatMap(helperFolders) ?? []);
  for (const n of opts.touchFolders ?? []) {
    const f = s.scan?.folders.find((x) => x.number === n);
    if (f && !waiting.has(n)) touchFolder(c, f);
  }
  await storeCatalog(s.volume.root, c);
  void kv.set(LIBRARY_PREFIX + c.id, serializeCatalog(c)).catch(() => undefined);
  const { checkHealth } = await cardWork();
  if (!isCard(card.value, key)) return true;
  const next: CardState = { ...card.value, catalog: c, catalogOnCard: true };
  if (opts.gone?.length && next.scan) next.scan = { ...next.scan, folders: next.scan.folders.filter((f) => !opts.gone!.includes(f.number)) };
  next.report = next.scan ? checkHealth(next.scan, healthContext(next)) : next.report;
  card.value = next;
  return true;
}

/**
 * Way out when the names or covers on the open card stay unreadable after a
 * new reading: the broken files stay on the card under a
 * new name ("tonuino-studio-kaputt-2026-11-13.json", unreadable.ts), and the
 * app starts them over: the names from the copy on this computer when it fits
 * the card exactly, else plain folder names; the covers with no picture.
 * Ask before, the names and covers in the broken files no longer show.
 * Returns the names the broken files are kept under (empty: nothing to do).
 */
export async function startOverUnreadable(): Promise<string[]> {
  const key = keyForChange();
  if (!key) return [];
  return inOrder(async () => {
    await readAgain(key);
    const s = card.value;
    if (!isCard(s, key) || !s.unreadable?.length) return [];
    return writeGuard.during('repair', async () => {
      // What the broken list still holds, read before it is set aside.
      const listBroken = !!s.unreadable?.includes(CATALOG_FILE);
      const broken = listBroken ? await s.volume.root.read(CATALOG_FILE).then((b) => new TextDecoder().decode(b), () => '') : '';
      const fresh = listBroken ? await rebuiltCatalog(s, broken) : s.catalog;
      const kept = await setAsideUnreadable(s.volume.root);
      const files = new Set(kept.map((k) => k.file));
      // The catalog shown meanwhile, filled up from the card (rebuiltCatalog), is what the card gets now.
      if (files.has(CATALOG_FILE)) {
        await storeCatalog(s.volume.root, fresh);
        void kv.set(LIBRARY_PREFIX + fresh.id, serializeCatalog(fresh)).catch(() => undefined);
      }
      const { checkHealth } = await cardWork();
      const now = card.value;
      if (isCard(now, key)) {
        const left = unreadableFiles(now.volume.root);
        const catalog = files.has(CATALOG_FILE) ? fresh : now.catalog;
        const next: CardState = { ...now, catalog, unreadable: left.length ? left : undefined, catalogOnCard: now.catalogOnCard || files.has(CATALOG_FILE) };
        next.report = next.scan ? checkHealth(next.scan, healthContext(next)) : next.report;
        card.value = next;
      }
      return kept.map((k) => k.keptAs);
    });
  });
}

/**
 * The catalog a card gets when its broken tonuino-studio.json is started
 * over: every folder on the card gets an entry, so none
 * shows as copied by another program. In this order: the entry already
 * shown (a fitting copy from this computer), what is left whole in the
 * broken file, the last copy of this card on this computer (same id), and
 * last the folder's own tags (name, artist, titles, lengths). Entries from
 * the broken file or the copy keep their fingerprint: a folder changed since
 * still says so. Covers in the (whole) cover file are noted by number.
 * Box name and id come from the broken file or the copy, so the card stays
 * the same box (sticker sheet, copy on this computer).
 */
async function rebuiltCatalog(s: CardState & { catalog: Catalog }, broken: string): Promise<Catalog> {
  const c: Catalog = structuredClone(s.catalog);
  const { discoverFolder } = await cardWork();
  const left = salvageCatalog(broken);
  const copyText = left.id ? await kv.get<string>(LIBRARY_PREFIX + left.id).catch(() => undefined) : undefined;
  const copy = copyText ? parseCatalog(copyText) : null;
  if (left.id) c.id = left.id;
  const name = copy?.name ?? left.name;
  if (name) c.name = name;
  if (copy) {
    c.extraCards = c.extraCards?.length ? c.extraCards : copy.extraCards;
    if (c.profileFrom !== 'manual') {
      c.profile = copy.profile;
      c.profileFrom = copy.profileFrom;
    }
  } else if (left.profile && c.profileFrom !== 'manual') c.profile = left.profile;
  for (const f of s.scan?.folders ?? []) {
    if (c.folders[f.name]) continue;
    const old = left.folders[f.name] ?? copy?.folders[f.name];
    if (old) {
      c.folders[f.name] = structuredClone(old);
    } else {
      const d = await discoverFolder(s.volume.root, s.scan!, f.number).catch(() => null);
      c.folders[f.name] = d?.entry ?? emptyEntry(f.number);
      touchFolder(c, f);
    }
    const e = c.folders[f.name];
    if (!(e.cover && s.covers.has(e.cover))) {
      const pic = [...s.covers.keys()].find((k) => k.slice(0, k.lastIndexOf('.')) === f.name) ?? [...s.covers.keys()].find((k) => coverFolder(k) === f.name);
      if (pic) e.cover = pic;
      else delete e.cover;
    }
  }
  return c;
}

/** Firmware of the box, chosen by hand: kept with the card's catalog and as the default for new boxes. */
export async function setProfile(p: FirmwareProfile) {
  updateSettings({ profile: p });
  // The remembered box follows a choice by hand while it shows; it is never written.
  const r = shownMemory.peek();
  if (r && (r.catalog.profile !== p || r.catalog.profileFrom !== 'manual')) remembered.value = { ...r, catalog: { ...r.catalog, profile: p, profileFrom: 'manual' } };
  // While the card is read again its catalog is not there: the choice waits for it.
  const key = keyNow();
  if (key) await readAgain(key);
  const c = key && isCard(card.value, key) ? card.value.catalog : undefined;
  if (c && (c.profile !== p || c.profileFrom !== 'manual')) {
    await updateCatalog((cat) => {
      cat.profile = p;
      cat.profileFrom = 'manual';
    });
  }
}

/** A firmware that names no version went on the box: what it said before does not count any more. */
export function forgetBoxFirmware(): void {
  boxProfile.value = null;
  boxVersion.value = undefined;
}

/**
 * A box named its firmware at its start (over USB). Kept for this session,
 * and in the open card's catalog unless a choice by hand is there; a card
 * read as a snapshot (Firefox, Safari) is not written for this.
 */
export async function noteBoxFirmware(info: { firmware?: FirmwareProfile; version?: string; versionDate?: string; board?: string }): Promise<void> {
  const p = profileFromBox(info);
  if (!p) return;
  boxProfile.value = p;
  boxVersion.value = { version: info.version, date: info.versionDate };
  const s = card.value;
  const c = s?.catalog;
  if (!c || s.status !== 'ready' || s.volume.access === 'snapshot') return;
  const next = afterBoxReport({ profile: c.profile, from: c.profileFrom }, p);
  const fw = { board: info.board, version: info.version, date: info.versionDate };
  const fwChanged = c.firmware?.board !== fw.board || c.firmware?.version !== fw.version || c.firmware?.date !== fw.date;
  if (!next && !fwChanged) return;
  await updateCatalog((cat) => {
    if (next) {
      cat.profile = next.profile;
      cat.profileFrom = next.from;
    }
    if (fwChanged) cat.firmware = { ...fw, updatedAt: Date.now() };
  });
}

/**
 * Keeps titles with their files after a repair ran; `done` are the steps that
 * went through. `prepare` can record more as it was before the files moved.
 * Runs in turn with the other catalog changes, so a title saved meanwhile
 * is neither lost nor replayed onto the wrong file. `key`: the card the
 * repair ran on; throws when another one is open by now.
 */
export async function catalogAfterRepair(plan: RepairPlan, done: PlanStep[], prepare?: (c: Catalog) => void, key = keyForChange()): Promise<void> {
  if (!key) return;
  await inOrder(async () => {
    await readAgain(key);
    // Names changed elsewhere since come first, then the plan on top, and at once onto the card: a list read there
    // later (freshCard) would bring the old numbers back. The files have moved already, so when the card cannot
    // be read or written now, the names wait here for saveAfterRepair.
    const read = await freshCard(key).then(() => true, (e: unknown) => {
      if (e instanceof OtherCardError) throw e;
      return false;
    });
    const s = card.value;
    if (!isCard(s, key)) throw new OtherCardError(s);
    const c = structuredClone(s.catalog);
    prepare?.(c);
    applyPlanToCatalog(c, plan, done);
    const stored = read && (await storeCatalog(s.volume.root, c).then(() => true, () => false));
    const now = card.value;
    if (isCard(now, key)) card.value = { ...now, catalog: c, catalogOnCard: now.catalogOnCard || stored };
  });
}

/**
 * Writes the catalog as it is once the files of a plan have their new
 * names, before the plan gets to the point after which an interrupted run
 * comes back with them (RepairPlan.commitAt). Then the titles fit the
 * tracks whenever the run stops: closed app, pulled card, power cut.
 * Throws when the catalog cannot be written; the plan stops then.
 */
async function commitRepairCatalog(plan: RepairPlan, done: PlanStep[], key: CardKey | undefined, prepare?: (c: Catalog) => void): Promise<void> {
  if (!key || plan.commitAt === undefined) return;
  await inOrder(async () => {
    await readAgain(key);
    await freshCard(key);
    const s = card.value;
    if (!isCard(s, key)) throw new OtherCardError(s);
    const c = structuredClone(s.catalog);
    prepare?.(c);
    const step = plan.steps[plan.commitAt!];
    applyPlanToCatalog(c, plan, [...done, step]);
    // The folder whose tracks get new numbers: the helper folder the step marks belongs to it.
    const n = step.op === 'mkdir' && !plan.swap ? parseTempDir(step.path[0]) : undefined;
    const entry = n ? c.folders[folderName(n)] : undefined;
    if (entry) entry.renumbered = true;
    try {
      await storeCatalog(s.volume.root, c);
    } catch (e) {
      // The cause in its own sentence, without the file name the web platform puts in front ("tonuino-studio.json schreiben: …").
      const cause = (e instanceof Error ? e.message : String(e)).replace(/^[^:]*tonuino-studio\.json[^:]*:\s*/i, '').trim();
      const what = plan.swap ? 'Die neuen Nummern ließen' : 'Die neue Reihenfolge ließ';
      throw new Error(`${what} sich nicht auf der SD-Karte speichern. Abgebrochen.${cause ? ` ${/[.!?]$/.test(cause) ? cause : `${cause}.`}` : ''}`);
    }
    void kv.set(LIBRARY_PREFIX + c.id, serializeCatalog(c)).catch(() => undefined);
    const now = card.value;
    if (isCard(now, key)) card.value = { ...now, catalog: c, catalogOnCard: true };
  });
}

/** What runRepair did: the result, the steps that went through and the card as read afterwards. */
export interface RepairRun {
  result: ExecuteResult;
  done: PlanStep[];
  /** Undefined when the card could not be read again. */
  scan?: SdScan;
  /** Why the covers of moved folders could not get their new names (they show all the same), in words. */
  coverError?: string;
  /** Cards for single tracks or a part of a folder whose tracks have other numbers now; the list follows, the cards need writing anew. */
  cards: CardChange[];
}

/**
 * Runs a repair plan on the open card and keeps the catalog with the files
 * (see catalogAfterRepair and commitRepairCatalog), then reads the card
 * again and notes the touched folders. Closing the app asks first until
 * the catalog is written too. `key`: the card the plan was made for
 * (openCardKey when the dialog opened); once another card is open, the run
 * stops, also in the middle: the other card may lie under the same path.
 */
export async function runRepair(
  plan: RepairPlan,
  opts: {
    kind: Extract<WriteKind, 'repair' | 'order'>;
    /** Records more in the catalog as it was before the files moved; gets the steps that went through. */
    prepare?: (c: Catalog, done: PlanStep[]) => void;
    /** Goes into the catalog together with the new numbers, and only then (RepairPlan.commitAt). */
    commit?: (c: Catalog) => void;
    /** Folders to note afterwards; by default those the steps touched. */
    folders?: (done: PlanStep[]) => number[];
    onProgress?: (p: ExecuteProgress) => void;
    key?: CardKey;
    /** A new order of a folder (planReorder): its cards follow the tracks (see cardsAfterOrder). */
    order?: { folder: number; list: readonly string[]; merged?: string; added?: readonly string[]; cards?: readonly string[] };
  },
): Promise<RepairRun> {
  if (opts.key) needCard(opts.key);
  const s = card.value;
  if (!s) throw new Error('Es ist keine SD-Karte geöffnet.');
  const key = opts.key ?? keyOf(s);
  return writeGuard.during(opts.kind, async () => {
    try {
      // After a merge the first title is a new file of this app.
      await sureOfFiles(key, opts.order?.merged ? [] : (await cardWork()).touchedFolders(plan.steps));
    } catch (e) {
      // Said like a step that failed: nothing is done yet.
      return { result: { completed: 0, skipped: [], error: { step: plan.steps[0], message: e instanceof Error ? e.message : String(e) } }, done: [], cards: [] };
    }
    let committed = false;
    let cards: CardChange[] = [];
    const { doneSteps, executePlan, touchedFolders } = await cardWork();
    const watch = watchCard(key);
    noteOwnWrite(s.volume.root);
    const result = await executePlan(s.volume.root, plan, {
      onProgress: opts.onProgress,
      check: watch.check,
      beforeCommit: async (sofar) => {
        let followed: CardChange[] = [];
        await commitRepairCatalog(plan, sofar, key, (c) => {
          opts.prepare?.(c, sofar);
          opts.commit?.(c);
          if (opts.order) followed = cardsAfterOrder(c, opts.order.folder, opts.order.list, opts.order);
        });
        committed = true;
        cards = followed;
      },
    }).finally(() => { watch.stop(); noteOwnWrite(s.volume.root); });
    if (result.error) result.error.message = await cardError(s.volume.root, watch, new Error(result.error.message)).then((e) => (e as Error).message);
    const done = doneSteps(plan, result);
    // After the commit the catalog has the new names already: only the steps after it still count.
    const after = async () => {
      if (committed) await catalogAfterRepair(plan, done.slice(plan.commitAt), undefined, key);
      // Nothing done (write protected card): the catalog stays as it is, the files kept their names too.
      else if (done.length) {
        let followed: CardChange[] = [];
        await catalogAfterRepair(plan, done, (c) => { opts.prepare?.(c, done); followed = cardsAfterRenames(c, done, done.length === plan.steps.length); }, key);
        cards = followed;
      }
    };
    try {
      await after();
    } catch (e) {
      // The card went meanwhile: said like a step that failed, what is on the card has its helper folder.
      if (!(e instanceof OtherCardError)) throw e;
      result.error ??= { step: done.at(-1) ?? plan.steps[0], message: e.message };
      return { result, done, cards };
    }
    const scan = await rescan(key).catch(() => undefined);
    let coverError: string | undefined;
    await saveAfterRepair(opts.folders?.(done) ?? touchedFolders(done), scan, key).catch((e: unknown) => {
      if (e instanceof CoverNamesError) coverError = e.message;
    });
    return { result, done, scan, cards, ...(coverError ? { coverError } : {}) };
  });
}

/** Everything else of a repair is done, only the covers of moved folders kept their old names in the cover file. */
export class CoverNamesError extends Error {}

/**
 * Writes the catalog after a repair and notes how the touched folders look
 * now. `scan` is what rescan() returned after the repair: without a fresh
 * look at the card no folder is noted, because the scan from before the
 * repair would drop the titles of renamed tracks. A folder whose files still
 * wait in a helper folder is left alone too (see updateCatalog), so its
 * titles are still there when the files come back. Covers of folders that
 * have another number now get the name of that number, also after a swap
 * that was interrupted and finished later (CoverNamesError when that fails).
 */
export async function saveAfterRepair(folders: number[], scan: SdScan | undefined, key?: CardKey): Promise<void> {
  // With no helper folder of a swap left on the card, its note in the catalog has done its job (Catalog.swap).
  const swapDone = !!scan && !scan.tempDirs.some((t) => t.swap);
  await updateCatalog(
    (c) => {
      if (swapDone) delete c.swap;
    },
    { touchFolders: scan ? folders : [], key },
  );
  if (!swapDone) return;
  await nameCovers(key).catch((e: unknown) => {
    throw new CoverNamesError(e instanceof Error ? e.message : String(e));
  });
}

/** Stores a cover for a folder on the card (zip) and in the catalog. */
/** Whether the folder's cover is now noted on the card (false: another card was opened meanwhile, or the folder is neither noted nor on the card). */
export async function setCover(folder: number, data: Uint8Array | null, mimeType = 'image/jpeg', source?: string, orientation?: StickerTweaks['orientation'], key?: CardKey): Promise<boolean> {
  return (await setCovers([{ folder, data, mimeType, source, orientation }], { key })).includes(folder);
}

/** One cover for setCovers; `data` null removes the folder's cover. */
export interface CoverChange {
  folder: number;
  data: Uint8Array | null;
  mimeType?: string;
  /** For the credit line: "iTunes", "MusicBrainz" or "Datei". */
  source?: string;
  /** The sticker turned this way for the new picture, e.g. upright for a cassette cover. */
  orientation?: StickerTweaks['orientation'];
}

/**
 * Stores covers for one or more folders: one write of the cover zip, then
 * one catalog update. A new picture also drops the sticker colour and
 * picture section chosen for the old one, since they do not fit it.
 * `onlyMissing` leaves out folders that have a cover by now, so a cover set
 * elsewhere in the meantime is never replaced. A folder on the card that the
 * catalog does not know yet (card without tonuino-studio.json, folder copied
 * by hand) gets an entry first, so the cover is noted and shows.
 * Returns the folders whose cover is noted in the catalog now: none for a
 * folder that is neither in the catalog nor on the card, and none at all
 * when another card was opened meanwhile. With `key` (the card the covers
 * were chosen for) that is an error (OtherCardError), as in updateCatalog.
 */
export async function setCovers(changes: readonly CoverChange[], opts: { onlyMissing?: boolean; key?: CardKey } = {}): Promise<number[]> {
  if (!changes.length) return [];
  const key = opts.key ?? keyForChange();
  if (!key) return [];
  const say = opts.key || card.value?.status === 'scanning';
  return inOrder(async () => {
    await readAgain(key);
    if (isCard(card.value, key)) await freshForWrite(key);
    // Taken only now, so changes saved while this waited stay.
    const s = card.value;
    if (!isCard(s, key)) {
      if (say) throw new OtherCardError(s);
      return [];
    }
    const todo = opts.onlyMissing
      ? changes.filter((ch) => {
          const f = s.catalog.folders[folderName(ch.folder)];
          if (!f) return onCard(s, ch.folder);
          return !(f.cover && s.covers.has(f.cover));
        })
      : // A picture for a folder neither noted nor on the card would sit unused in the zip.
        changes.filter((ch) => !ch.data || !!s.catalog.folders[folderName(ch.folder)] || onCard(s, ch.folder));
    if (!todo.length) return [];
    const covers: CoverMap = new Map(s.covers);
    const entries = new Map<number, string | undefined>();
    // Pictures another folder or card shows stay, whatever their name says (after an interrupted swap "05.png" may be the one of 12).
    const mine = new Set(todo.map((ch) => folderName(ch.folder)));
    const used = coversInUse(s.catalog, mine);
    for (const name of [...covers.keys()]) if (mine.has(coverFolder(name) ?? '') && !used.has(name)) covers.delete(name);
    for (const folder of mine) {
      const old = s.catalog.folders[folder]?.cover;
      if (old && !used.has(old)) covers.delete(old);
    }
    for (const ch of todo) {
      const entry = ch.data ? freeCoverName(folderName(ch.folder), ch.mimeType, used) : undefined;
      if (entry && ch.data) covers.set(entry, ch.data);
      entries.set(ch.folder, entry);
    }
    const noted = new Set<number>();
    await writeGuard.during('covers', async () => {
      await saveCovers(s.volume.root, covers);
      // A reading that began meanwhile may have seen the old pictures; without its end the cover would not be noted.
      await readAgain(key);
      const now = card.value;
      if (!isCard(now, key)) return;
      revokeCovers(covers);
      card.value = { ...now, covers, coverUrls: coverUrls(covers) };
      // Entries made here get the folder's files noted, as any new entry (see changeCatalog).
      const added: number[] = [];
      await changeCatalog(key, (c) => {
        const at = Date.now();
        noted.clear();
        added.length = 0;
        for (const ch of todo) {
          const name = folderName(ch.folder);
          if (!c.folders[name] && ch.data && onCard(now, ch.folder)) {
            c.folders[name] = emptyEntry(ch.folder);
            added.push(ch.folder);
          }
          const f = c.folders[name];
          if (!f) continue;
          noted.add(ch.folder);
          // A new picture or none at all: what was set for the old one does not fit.
          if (ch.data || f.cover) dropPictureTweaks(f);
          if (ch.data && ch.orientation) f.sticker = { ...f.sticker, orientation: ch.orientation };
          f.cover = entries.get(ch.folder);
          f.coverSource = ch.data ? ch.source : undefined;
          f.updatedAt = at;
        }
      }, { touchFolders: added });
    });
    // changeCatalog gives up when another card is open by now: then nothing was noted.
    return todo.filter((ch) => noted.has(ch.folder)).map((ch) => ch.folder);
  });
}

/** The folder is on the card as last read. */
function onCard(s: CardState, folder: number): boolean {
  return !!s.scan?.folders.some((f) => f.number === folder);
}

/**
 * Gives covers whose folder has another number now the name of that number, in the cover zip and in the catalog, so a later folder
 * under the old number neither shows the picture nor removes it with its
 * own. The pictures are in the zip under both names while the catalog is
 * written and the old ones go last: wherever it stops, every folder shows
 * its own picture. Does nothing when all names fit.
 */
async function nameCovers(key = keyForChange()): Promise<void> {
  if (!key) return;
  await inOrder(async () => {
    await readAgain(key);
    if (isCard(card.value, key)) await freshForWrite(key);
    const s = card.value;
    if (!isCard(s, key)) throw new OtherCardError(s);
    const moves = coverMoves(s.catalog, s.covers);
    if (!moves.length) return;
    const store = async (covers: CoverMap): Promise<void> => {
      await saveCovers(s.volume.root, covers);
      await readAgain(key);
      const now = card.value;
      if (!isCard(now, key)) throw new OtherCardError(now);
      revokeCovers(covers);
      card.value = { ...now, covers, coverUrls: coverUrls(covers) };
    };
    await writeGuard.during('covers', async () => {
      const both: CoverMap = new Map(s.covers);
      for (const m of moves) both.set(m.to, s.covers.get(m.from)!);
      await store(both);
      await changeCatalog(key, (c) => {
        for (const m of moves) {
          const f = c.folders[m.folder];
          if (f?.cover === m.from) f.cover = m.to;
        }
      });
      const now = card.value;
      if (!isCard(now, key)) throw new OtherCardError(now);
      const used = coversInUse(now.catalog);
      const left: CoverMap = new Map(both);
      const moved = new Set(moves.map((m) => m.folder));
      // Pictures left under the new number from a folder that is gone, too.
      for (const name of both.keys()) if (!used.has(name) && (moves.some((m) => m.from === name) || moved.has(coverFolder(name) ?? ''))) left.delete(name);
      await store(left);
    });
  });
}

/** The cover of a folder that has a new number (nameCovers); runRepair does this already, this is for trying again. */
export function renumberCover(_from: number, _to: number, key?: CardKey): Promise<void> {
  return nameCovers(key);
}

/**
 * Changes the cover zip as a whole, in one write, without touching the
 * catalog ("Reihe in einen Ordner packen", pack.ts: the episodes' covers
 * under names of their own first, the old folders' ones go at the end).
 * False when the card changed meanwhile and nothing was written.
 */
export async function changeCovers(change: (covers: CoverMap) => void, key = keyForChange()): Promise<boolean> {
  if (!key) return false;
  return inOrder(async () => {
    await readAgain(key);
    if (isCard(card.value, key)) await freshForWrite(key);
    const s = card.value;
    if (!isCard(s, key)) return false;
    const covers: CoverMap = new Map(s.covers);
    change(covers);
    if (covers.size === s.covers.size && [...covers].every(([name, data]) => s.covers.get(name) === data)) return true;
    let written = false;
    await writeGuard.during('covers', async () => {
      await saveCovers(s.volume.root, covers);
      await readAgain(key);
      const now = card.value;
      if (!isCard(now, key)) return;
      revokeCovers(covers);
      card.value = { ...now, covers, coverUrls: coverUrls(covers) };
      written = true;
    });
    return written;
  });
}

/** The covers of two folders that swapped their numbers (nameCovers), like renumberCover. */
export function swapCover(_a: number, _b: number, key?: CardKey): Promise<void> {
  return nameCovers(key);
}

export function coverUrlFor(folder: number): string | undefined {
  const s = card.value ?? shownMemory.value;
  const entry = s?.catalog?.folders[String(folder).padStart(2, '0')]?.cover;
  return entry ? s?.coverUrls.get(entry) : undefined;
}

/** Whether a folder has a cover that can be shown, without making its address. */
export function hasCover(folder: number): boolean {
  const s = card.value ?? shownMemory.value;
  const entry = s?.catalog?.folders[String(folder).padStart(2, '0')]?.cover;
  return !!entry && !!s?.coverUrls.has(entry);
}

/** The picture of a further card with a cover of its own (ExtraCard.cover), else the one of its folder. */
export function coverUrlForCard(x: { folder: number; cover?: string }): string | undefined {
  const s = card.value ?? shownMemory.value;
  return (x.cover ? s?.coverUrls.get(x.cover) : undefined) ?? coverUrlFor(x.folder);
}

/* ------------------------------------------------------------------ theme */

if (typeof window !== 'undefined') {
  // index.html sets it before the first paint already; this is for a page without that script.
  document.documentElement.dataset.stil = STIL;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = () => {
    const t = settings.value.theme;
    document.documentElement.dataset.theme = t === 'auto' ? (media.matches ? 'dark' : 'light') : t;
  };
  media.addEventListener('change', apply);
  effect(apply);

  // The desktop window's frame and title bar follow too; "auto" leaves them to the system.
  const theme = computed(() => settings.value.theme);
  effect(() => {
    const t = theme.value;
    platform.value?.setWindowTheme?.(t === 'auto' ? null : t).catch(() => {
      // Only the frame keeps the system's colours then; nothing the user could do about it.
    });
  });
}
