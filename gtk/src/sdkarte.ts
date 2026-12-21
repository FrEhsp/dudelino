// SD-Karte finden, lesen und ändern. Die Logik kommt unverändert aus TonUINO Studio 0.7.4 (src/core).
// @ts-nocheck
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { GioDir } from './giodir';
import { scanSd, type SdScan, CATALOG_FILE } from '../../src/core/tonuino/sd';
import { buildShelf, loadCatalog, saveCatalog, newCatalog, forgetFolder, type Catalog, type ShelfItem } from '../../src/core/tonuino/catalog';
import { loadCovers, saveCovers, type CoverMap } from '../../src/core/tonuino/covers';

export interface Karte {
  root: GioDir;
  pfad: string;
  name: string;
  scan: SdScan;
  katalog: Catalog | null;
  cover: CoverMap;
  regal: ShelfItem[];
}

const CFG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'tonuino-studio-gtk']);
const CFG = GLib.build_filenamev([CFG_DIR, 'einstellungen.json']);

export function einstellungen(): Record<string, any> {
  try {
    const [, b] = GLib.file_get_contents(CFG);
    return JSON.parse(new TextDecoder().decode(b));
  } catch {
    return {};
  }
}

export function merke(k: string, v: any) {
  const e = einstellungen();
  e[k] = v;
  GLib.mkdir_with_parents(CFG_DIR, 0o755);
  GLib.file_set_contents(CFG, JSON.stringify(e, null, 1));
}

/** Liest eine Karte (oder einen Ordner) ganz ein. */
export async function lies(pfad: string): Promise<Karte> {
  const root = new GioDir(Gio.File.new_for_path(pfad));
  const scan = await scanSd(root);
  const katalog = await loadCatalog(root).catch(() => null);
  const cover = await loadCovers(root).catch(() => new Map());
  const name = katalog?.name || mountName(pfad) || root.name;
  return { root, pfad, name, scan, katalog, cover, regal: buildShelf(scan, katalog) };
}

function mountName(pfad: string): string | null {
  try {
    const m = Gio.File.new_for_path(pfad).find_enclosing_mount(null);
    return m?.get_name() ?? null;
  } catch {
    return null;
  }
}

/** Alle eingehängten Wechseldatenträger, auf denen eine TonUINO-Karte liegt (erst die mit Katalog). */
export async function sucheKarten(): Promise<string[]> {
  const mon = Gio.VolumeMonitor.get();
  const pfade: string[] = [];
  for (const m of mon.get_mounts()) {
    const p = m.get_root()?.get_path();
    if (!p || m.is_shadowed()) continue;
    const r = new GioDir(Gio.File.new_for_path(p));
    try {
      if (await r.exists(CATALOG_FILE)) { pfade.unshift(p); continue; }
      const s = await scanSd(r);
      if (s.kind === 'tonuino') pfade.push(p);
    } catch { /* nicht lesbar */ }
  }
  return pfade;
}

export function beobachte(cb: () => void): void {
  const mon = Gio.VolumeMonitor.get();
  mon.connect('mount-added', cb);
  mon.connect('mount-removed', cb);
  (globalThis as any).__mon = mon; // sonst räumt GJS den Monitor weg
}

async function aendereKatalog(k: Karte, f: (c: Catalog) => void) {
  const c = k.katalog ?? newCatalog(k.name);
  f(c);
  await saveCatalog(k.root, c);
  k.katalog = c;
}

export async function boxUmbenennen(k: Karte, name: string) {
  await aendereKatalog(k, (c) => { c.name = name; });
  k.name = name;
}

export async function fachAendern(k: Karte, nr: number, titel: string, wer: string) {
  const name = String(nr).padStart(2, '0');
  await aendereKatalog(k, (c) => {
    const f = c.folders[name] ?? (c.folders[name] = { title: titel, tracks: [], addedAt: Date.now(), updatedAt: Date.now() });
    f.title = titel;
    f.artist = wer || undefined;
    f.updatedAt = Date.now();
  });
}

/** Wie FolderPage.tsx › DeleteFolder in 0.7.4. */
export async function fachLoeschen(k: Karte, nr: number) {
  const name = String(nr).padStart(2, '0');
  await k.root.remove(name, { recursive: true });
  let bilder: string[] = [];
  if (k.katalog) {
    await aendereKatalog(k, (c) => { bilder = forgetFolder(c, nr, k.cover.keys()); });
  }
  if (bilder.length) {
    for (const e of bilder) k.cover.delete(e);
    await saveCovers(k.root, k.cover).catch(() => undefined);
  }
}

export async function auswerfen(k: Karte): Promise<void> {
  const m = Gio.File.new_for_path(k.pfad).find_enclosing_mount(null);
  const op = new Gio.MountOperation();
  await new Promise<void>((ok, nein) => {
    const fertig = (_o, r) => { try { (m.can_eject() ? m.eject_with_operation_finish(r) : m.unmount_with_operation_finish(r)); ok(); } catch (e) { nein(e); } };
    if (m.can_eject()) m.eject_with_operation(Gio.MountUnmountFlags.NONE, op, null, fertig);
    else m.unmount_with_operation(Gio.MountUnmountFlags.NONE, op, null, fertig);
  });
}
