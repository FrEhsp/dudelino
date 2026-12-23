import { writeGuard } from '../../app/writeguard';
import { loadCatalog, parseCatalog, saveCatalog, type Catalog } from '../../core/tonuino/catalog';
import { checkHealth, type HealthContext, type HealthReport } from '../../core/tonuino/health';
import {
  backupFolderName,
  backupBlocker,
  copyEntries,
  CopyError,
  entryPath,
  findBackups,
  finishBackup,
  holdsAll,
  judgeTarget,
  planBackup,
  planRestore,
  totalBytes,
  type BackupEntry,
  type BackupManifest,
  type BackupRun,
  type CopyProgress,
  type RestorePlan,
  type TargetJudgement,
} from '../../core/tonuino/rebuild';
import { executePlan, planFix } from '../../core/tonuino/repair';
import { CATALOG_FILE, isJunk, scanSd, type SdScan } from '../../core/tonuino/sd';
import { crc32 } from '../../core/zip/crc32';
import type { Dir, DirEntry, Platform, Volume, VolumeInfo } from '../../platform/types';

/**
 * The steps of "Karte neu aufbauen" that talk to the platform, without the
 * dialog: where the backup goes, which card it goes back onto, and the
 * tidying up afterwards. Kept apart so the checks can be tested with stubs.
 */

/** Where the backup lives: the folder the user chose and the backup folder in it. */
export interface BackupPlace {
  parent: Dir;
  dir: Dir;
  /** Name of the backup folder in `parent`; '' when the user chose the backup folder itself. */
  name: string;
  /** An earlier backup of this card that stopped half-way: the copy goes on from it. */
  resumed: boolean;
}

/** Where to make a backup folder: Chrome does not share „Dokumente“ itself, only folders inside it. */
export const DOCUMENTS_HINT = 'zum Beispiel einen neuen Ordner in „Dokumente“';

/** Why a folder cannot take the backup, in words for the user. */
export class PlaceError extends Error {}

/**
 * Picks the backup folder inside `parent`: an unfinished backup of the
 * same card (to go on with it), else a new "TonUINO-Sicherung <Box>
 * <Datum>". A backup that is or was whole is never written over, also not
 * the one of today: the next one gets " (2)". Refuses a folder on the card itself (the whole
 * drive of a real SD card, only the opened folder when the "card" is one on
 * the computer) and, where the platform knows the free space, a drive
 * without room for `bytes`.
 */
export async function prepareBackupPlace(
  p: DrivePlatform,
  parent: Dir,
  card: Dir,
  o: { boxName: string; catalogId: string; bytes: number; now?: Date },
): Promise<BackupPlace> {
  if (await onCard(p, parent, card)) throw new PlaceError(`Dieser Ordner liegt auf der SD-Karte. Geht sie kaputt, ist auch die Sicherung weg. Einen Ordner auf dem Computer wählen, ${DOCUMENTS_HINT}.`);
  const all = await findBackups(parent);
  // The chosen folder is a backup itself: only an unfinished one of this card goes on in place.
  const own = all.find((b) => b.name === '');
  const ownWhole = !!own && (await holdsAll(parent, own.manifest));
  if (own && (ownWhole || own.manifest.catalogId !== o.catalogId)) {
    const what = ownWhole ? 'schon eine fertige Sicherung' : 'schon die Sicherung einer anderen Karte';
    throw new PlaceError(`Dieser Ordner ist ${what}. Den Ordner darüber oder einen anderen Ordner wählen. Darin entsteht ein neuer Ordner für die Sicherung.`);
  }
  let unfinished: { name: string; dir: Dir; manifest: BackupManifest } | undefined;
  for (const b of all) {
    if (b.manifest.complete || b.manifest.catalogId !== o.catalogId) continue;
    const dir = b.name ? await parent.dir(b.name) : parent;
    if (await holdsAll(dir, b.manifest)) continue;
    unfinished = { ...b, dir };
    break;
  }
  const info = await p.folderInfo?.(parent).catch(() => undefined);
  const done = unfinished ? totalBytes(unfinished.manifest.files) : 0;
  const need = Math.max(0, o.bytes - done);
  if (info?.freeBytes !== undefined && info.freeBytes < need) {
    throw new PlaceError(`Auf diesem Laufwerk ist zu wenig Platz. Die Sicherung braucht ${gb(need)}, frei sind ${gb(info.freeBytes)}. Einen Ordner auf einem anderen Laufwerk wählen oder dort Platz schaffen.`);
  }
  if (unfinished) return { parent, name: unfinished.name, dir: unfinished.dir, resumed: true };
  const base = backupFolderName(o.boxName, o.now ?? new Date());
  let name = base;
  for (let i = 2; await parent.exists(name); i++) name = `${base} (${i})`;
  return { parent, name, dir: await parent.dir(name, { create: true }), resumed: false };
}

const gb = (n: number) => `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(n / 1024 ** 3)} GB`;

type DrivePlatform = Pick<Platform, 'isWithin' | 'folderInfo'>;

const normPath = (s: string) => s.replace(/[\\/]+$/, '').toLowerCase();

/** The folder is lost with the card: it lies in the opened folder or anywhere on the drive of a real SD card. */
async function onCard(p: DrivePlatform, folder: Dir, card: Dir): Promise<boolean> {
  if ((await p.isWithin(folder, card)) === true) return true;
  return (await sameDrive(p, folder, card)) && !(await isFolderCard(p, card));
}

/** Desktop: the folder lives on the card's drive (also when the card was opened as one of its folders). */
async function sameDrive(p: DrivePlatform, a: Dir, b: Dir): Promise<boolean> {
  if (!p.folderInfo) return false;
  const [x, y] = await Promise.all([p.folderInfo(a).catch(() => undefined), p.folderInfo(b).catch(() => undefined)]);
  return !!x?.mountPath && !!y?.mountPath && normPath(x.mountPath) === normPath(y.mountPath);
}

/**
 * Desktop: the opened "card" is only a folder on a built-in drive of the
 * computer. Not when the platform cannot tell, when the drive is removable or
 * when a whole drive was opened: then it counts as a real SD card.
 */
export async function isFolderCard(p: Pick<Platform, 'folderInfo'>, card: Dir): Promise<boolean> {
  const info = await p.folderInfo?.(card).catch(() => undefined);
  return info?.removable === false && !!info.mountPath && !!card.path && normPath(card.path) !== normPath(info.mountPath);
}

/** "Karte neu aufbauen" formats the card. With a folder on the computer that would hit the whole drive, the backup included. */
export const FOLDER_NOT_FORMATTED = 'Geöffnet ist ein Ordner auf dem Computer, keine SD-Karte. Formatieren würde das ganze Laufwerk löschen.';

/**
 * Why a target must not be formatted to make it ready: the backup lies on it,
 * or it is a folder on the computer. Said instead of "muss zuerst formatiert
 * werden"; undefined when nothing speaks against formatting.
 */
export async function neverFormat(p: DrivePlatform, target: Dir, backup: Dir): Promise<string | undefined> {
  if (await onCard(p, backup, target)) return 'Hier liegt die Sicherung. Beim Formatieren wäre sie weg.';
  if (await isFolderCard(p, target)) return 'Das ist ein Ordner auf dem Computer, keine SD-Karte.';
  return undefined;
}

/** What the card holds for the backup right now. */
export async function readCardForBackup(root: Dir): Promise<{ scan: SdScan; entries: BackupEntry[] }> {
  const times = new Map<string, number>();
  const seen = noteTimes(root, times);
  const scan = await scanSd(seen);
  const entries = planBackup(scan, await seen.list()).map((e) => {
    const modified = times.get(entryPath(e).toLowerCase());
    return modified === undefined ? e : { ...e, modified };
  });
  return { scan, entries };
}

/** `d` as it is, noting the time of every file that is listed. */
function noteTimes(d: Dir, times: Map<string, number>, prefix = ''): Dir {
  return new Proxy(d, {
    get(target, prop) {
      if (prop === 'list') {
        return async () => {
          const l = await target.list();
          for (const e of l) if (e.kind === 'file' && e.modified) times.set(`${prefix}${e.name}`.toLowerCase(), e.modified);
          return l;
        };
      }
      if (prop === 'dir') return async (name: string, o?: { create?: boolean }) => noteTimes(await target.dir(name, o), times, `${prefix}${name}/`);
      const v: unknown = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/** The backup does not match the card and cannot be brought to: in words for the user. */
export class CardChanged extends Error {}

/** How often a backup goes over what changed on the card meanwhile before it gives up. */
const MAX_ROUNDS = 20;

/** Something in the app writes to the card right now (a selection or a download that waits does not). */
export const cardBusy = () => writeGuard.running.peek().some((k) => k !== 'selection' && k !== 'downloads' && k !== 'firmware');

/**
 * Backs the card up while the app goes on being used. At the end the card is
 * read again: what changed since it was copied is copied anew, until backup
 * and card agree. Only then the backup counts as finished. With
 * `skipUnreadable` a file the card cannot read is left out and named in the
 * manifest (`missing`, `unreadable`); the caller has to say so.
 */
export async function runBackup(
  card: Dir,
  place: BackupPlace,
  entries: readonly BackupEntry[],
  o: { boxName: string; catalogId: string; signal?: AbortSignal; onProgress?: (p: CopyProgress) => void; busy?: () => boolean; pause?: number; skipUnreadable?: boolean },
): Promise<BackupManifest> {
  const busy = o.busy ?? cardBusy;
  const again = new Set<string>();
  const run: BackupRun = { checked: new Map(), again, unread: new Set() };
  let list = entries;
  let names = await catalogOf(card);
  let last: CopyProgress = { files: 0, totalFiles: entries.length, done: 0, total: totalBytes(entries) };
  const onProgress = (p: CopyProgress) => {
    last = p;
    o.onProgress?.(p);
  };
  for (let round = 1; ; round++) {
    let manifest: BackupManifest | undefined;
    let failed: unknown;
    try {
      const r = await copyEntries(card, place.dir, list, { backup: { boxName: o.boxName, catalogId: o.catalogId, run }, skipUnreadable: o.skipUnreadable, signal: o.signal, onProgress });
      manifest = r.manifest!;
    } catch (e) {
      // A file that was renamed or removed under the copy is no error: the card has another list by now.
      if (!(e instanceof CopyError)) throw e;
      failed = e;
    }
    while (busy()) {
      o.signal?.throwIfAborted();
      onProgress({ ...last, current: undefined, waiting: true });
      await new Promise((r) => setTimeout(r, o.pause ?? 500));
    }
    const now = await readCardForBackup(card).catch((e) => {
      throw new CardChanged('Die SD-Karte lässt sich nicht mehr lesen. Neu einstecken und noch einmal sichern.', { cause: failed ?? e });
    });
    const nowNames = await catalogOf(card);
    const before = names?.catalog, after = nowNames?.catalog;
    if (list.length && !now.entries.length) throw new CardChanged('Die SD-Karte ist nicht mehr da.');
    if (before && after && before.id !== after.id) throw new CardChanged('Jetzt steckt eine andere SD-Karte.');
    if (backupBlocker(now.scan)) throw new CardChanged('Auf der SD-Karte ist eine Änderung unterbrochen. Erst „SD-Karte prüfen“ und reparieren, dann noch einmal sichern.');
    const changed = changedFiles(list, now.entries, before, after);
    const cat = run.checked.get(CATALOG_FILE);
    if (cat && nowNames && cat.crc32 !== nowNames.crc32) changed.add(CATALOG_FILE);
    if (!changed.size) {
      if (failed) throw failed;
      return finishBackup(place.dir, manifest!);
    }
    if (round >= MAX_ROUNDS) throw new CardChanged('Die SD-Karte ändert sich beim Sichern immer wieder.');
    for (const p of changed) {
      run.checked.delete(p);
      again.add(p);
    }
    list = now.entries;
    names = nowNames;
  }
}

/** The box's list as it is on the card; null when there is none or it cannot be read (then copying it says so). */
async function catalogOf(root: Dir): Promise<{ catalog: Catalog | null; crc32: number } | null> {
  const bytes = await root.read(CATALOG_FILE).catch(() => null);
  return bytes && { catalog: parseCatalog(new TextDecoder().decode(bytes)), crc32: crc32(bytes) };
}

/** Lower-case paths that are new, gone or another file than before, by size, time and the title the box's list gives them. */
function changedFiles(before: readonly BackupEntry[], now: readonly BackupEntry[], was: Catalog | null | undefined, is: Catalog | null | undefined): Set<string> {
  const path = (e: BackupEntry) => entryPath(e).toLowerCase();
  const old = new Map(before.map((e) => [path(e), e]));
  const out = new Set<string>();
  for (const e of now) {
    const o = old.get(path(e));
    old.delete(path(e));
    if (!o || o.size !== e.size || o.modified !== e.modified || titleOf(was, e) !== titleOf(is, e)) out.add(path(e));
  }
  for (const gone of old.keys()) out.add(gone);
  return out;
}

/** What the list notes for a file: files of the same size and time that swapped names differ in it. */
function titleOf(c: Catalog | null | undefined, e: BackupEntry): string {
  const t = c?.folders[e.dir]?.tracks.find((x) => x.file.toLowerCase() === e.name.toLowerCase());
  return `${t?.size ?? ''}:${t?.title ?? ''}`;
}

/** A card the backup could go back onto, as checked. */
export interface TargetCheck {
  volume: Volume;
  info: VolumeInfo;
  judgement: TargetJudgement;
  plan?: Extract<RestorePlan, { ok: true }>;
  /** A card that is not ready holds the catalog of the backed-up box: the old card. */
  sameBox?: boolean;
}

/**
 * Looks at a card for the restore: its format and free space (as far as
 * the platform knows them) and what is on it. A card with folders the
 * backup does not have is turned down from its root listing, without
 * reading all of it.
 */
export async function checkTarget(volume: Volume, manifest: BackupManifest, info: VolumeInfo, listed?: DirEntry[]): Promise<TargetCheck> {
  const top = (listed ?? (await volume.root.list())).filter((e) => !isJunk(e.name));
  const known = new Set(manifest.files.map((f) => f.path.split('/')[0].toLowerCase()));
  const foreign = top.filter((e) => !known.has(e.name.toLowerCase()));
  const plan: RestorePlan = foreign.length
    ? { ok: false, reason: 'not-empty', items: foreign.map((e) => (e.kind === 'directory' ? `${e.name}/` : e.name)) }
    : planRestore(manifest, await scanSd(volume.root), top);
  let judgement = judgeTarget(info, plan);
  // Part of the backup on a card while writing back never began: the old card, not formatted yet.
  // All of it on a card: the old card too (or one that needs nothing); writing back would change nothing.
  if (judgement.verdict === 'resume' && plan.ok && (!manifest.restoreStartedAt || plan.present >= plan.entries.length)) {
    judgement = { ...judgement, verdict: 'not-formatted', ...(plan.present < plan.entries.length ? { part: true } : {}) };
  }
  let sameBox: boolean | undefined;
  if (judgement.verdict === 'not-formatted' || judgement.verdict === 'not-empty') {
    const catalog = await loadCatalog(volume.root).catch(() => null);
    sameBox = !!catalog && !!manifest.catalogId && catalog.id === manifest.catalogId;
  }
  return { volume, info, judgement, plan: plan.ok ? plan : undefined, ...(sameBox === undefined ? {} : { sameBox }) };
}


/** The last full look at one drive, see checkTargetAgain. */
export interface TargetMemo {
  print: string;
  manifest: BackupManifest;
  at: number;
  check: TargetCheck;
}

/** What changes on a drive when it is formatted, written to or swapped: its root listing and its file system. */
export function targetPrint(top: readonly DirEntry[], info: VolumeInfo): string {
  const entries = top.map((e) => `${e.kind === 'directory' ? 'd' : 'f'}:${e.name}:${e.size ?? ''}:${e.modified ?? ''}`).sort();
  return [info.fsType ?? '', info.totalBytes ?? '', info.freeBytes ?? '', ...entries].join('|');
}

/** How long a look at an unchanged drive counts before the next full one. */
export const TARGET_RECHECK_MS = 60_000;

/**
 * checkTarget for the drives the target step watches every few seconds.
 * Only the root is listed each time; the whole card is read again only
 * when its root or file system changed, after TARGET_RECHECK_MS, or when
 * `force` says so (the window came back to the front). The old card, not
 * formatted yet, is read once rather than every few seconds.
 */
export async function checkTargetAgain(
  volume: Volume,
  manifest: BackupManifest,
  info: VolumeInfo,
  memo: Map<string, TargetMemo>,
  opts: { force?: boolean; now?: number } = {},
): Promise<TargetCheck> {
  const now = opts.now ?? Date.now();
  const top = await volume.root.list();
  const print = targetPrint(top, info);
  const last = memo.get(volume.id);
  if (!opts.force && last && last.print === print && last.manifest === manifest && now - last.at < TARGET_RECHECK_MS) {
    return { ...last.check, volume, info };
  }
  const check = await checkTarget(volume, manifest, info, top);
  memo.set(volume.id, { print, manifest, at: now, check });
  return check;
}

/** Drives the restore may go to by itself: no built-in drives (those only when the user picks them). */
export function targetCandidates(list: readonly Volume[]): Volume[] {
  return list.filter((v) => v.info.removable !== false && v.access !== 'snapshot');
}

/**
 * After writing back: forgets that someone saw FAT32 on the old card (the
 * catalog came along from it; this card was not looked at, see
 * Catalog.formatChecked), removes the hidden files a computer may have put
 * on the card meanwhile (the health check's "Aufräumen"), then returns the
 * card's health as the app sees it now.
 */
export async function tidyAfterRestore(volume: Volume, context: (catalog: Catalog | undefined) => HealthContext, pureNumbers: boolean): Promise<HealthReport> {
  const catalog = (await loadCatalog(volume.root).catch(() => null)) ?? undefined;
  if (catalog?.formatChecked !== undefined) {
    delete catalog.formatChecked;
    await saveCatalog(volume.root, catalog).catch(() => undefined);
  }
  const ctx = context(catalog);
  let scan = await scanSd(volume.root);
  let report = checkHealth(scan, ctx);
  const junk = report.issues.find((i) => i.fix?.kind === 'clean-junk');
  if (junk?.fix) {
    await executePlan(volume.root, planFix(scan, junk.fix, { pureNumbers, catalog }));
    scan = await scanSd(volume.root);
    report = checkHealth(scan, ctx);
  }
  return report;
}
