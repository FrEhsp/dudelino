import { describe, expect, it } from 'vitest';
import { loadCatalog, newCatalog, saveCatalog, serializeCatalog, type Catalog } from '../../src/core/tonuino/catalog';
import { BACKUP_MANIFEST, checkUnfinished, copyEntries, findBackups, planRestore, readBackupManifest, restoreOrder, serializeBackupManifest, type BackupManifest } from '../../src/core/tonuino/rebuild';
import { CATALOG_FILE, scanSd } from '../../src/core/tonuino/sd';
import { prepareBackupPlace, readCardForBackup, runBackup, type BackupPlace } from '../../src/features/box/rebuildFlow';
import { memDir, type MemTree } from '../../src/platform/memory';
import type { Dir, FolderInfo } from '../../src/platform/types';
import { WrapDir } from './dirwrap';

const DAY = new Date(2026, 9, 6);
const NAME = 'TonUINO-Sicherung Box 06.10.2026';
const p = { isWithin: async (a: Dir, b: Dir) => a === b, folderInfo: async (d: Dir): Promise<FolderInfo> => ({ mountPath: `/drive/${d.name}`, freeBytes: 100e9 }) };
const enc = (s: string) => new TextEncoder().encode(s);

/** Two folders; the titles say what is in the files, so a wrong pairing shows. */
function catalogOf(folders: Record<string, string[]>): Catalog {
  const c = { ...newCatalog('Box'), id: 'karte-1' };
  for (const [n, titles] of Object.entries(folders)) {
    c.folders[n] = { title: `Ordner ${n}`, addedAt: 1, updatedAt: 1, tracks: titles.map((title, i) => ({ file: `00${i + 1}.mp3`, title })) };
  }
  return c;
}
const tree = (folders: Record<string, string[]>): MemTree => ({
  ...Object.fromEntries(Object.entries(folders).map(([n, titles]) => [n, Object.fromEntries(titles.map((t, i) => [`00${i + 1}.mp3`, t]))])),
  [CATALOG_FILE]: serializeCatalog(catalogOf(folders)),
});
const CARD = { '01': ['AAA', 'BBB', 'CCC'], '02': ['DDD', 'EEE'] };

const place = (parent: Dir, card: Dir) => prepareBackupPlace(p, parent, card, { boxName: 'Box', catalogId: 'karte-1', bytes: 100, now: DAY });
async function run(card: Dir, to: BackupPlace, o: { signal?: AbortSignal; busy?: () => boolean; onProgress?: (x: { files: number; waiting?: boolean }) => void } = {}) {
  const { entries } = await readCardForBackup(card);
  return runBackup(card, to, entries, { boxName: 'Box', catalogId: 'karte-1', pause: 1, ...o });
}
/** What each file of a backup holds against the title its catalog gives it: only wrong pairs and gaps. */
async function wrong(dir: Dir): Promise<string[]> {
  const cat = (await loadCatalog(dir))!;
  const m = (await readBackupManifest(dir))!;
  const out: string[] = [];
  for (const [n, f] of Object.entries(cat.folders)) {
    for (const t of f.tracks) {
      const there = m.files.some((x) => x.path === `${n}/${t.file}`);
      const text = there ? new TextDecoder().decode(await (await dir.dir(n)).read(t.file)) : undefined;
      if (text !== t.title) out.push(`${n}/${t.file}: ${text ?? 'fehlt'} statt ${t.title}`);
    }
    for (const x of m.files) if (x.path.startsWith(`${n}/`) && !f.tracks.some((t) => `${n}/${t.file}` === x.path)) out.push(`${x.path}: nicht in der Liste`);
  }
  return out;
}

describe('second backup on the same day (W2, W3)', () => {
  it('gets a folder of its own; when it fails the good one stays usable', async () => {
    const card = memDir(tree(CARD), 'SD');
    const parent = memDir({}, 'Dokumente');
    const first = await place(parent, card);
    const good = await run(card, first);
    const second = await place(parent, card);
    expect(second.name).toBe(`${NAME} (2)`);
    const bad = new WrapDir(card);
    const { entries } = await readCardForBackup(card);
    bad.dir = async (n) => {
      const d = await card.dir(n);
      if (n !== '02') return d;
      return new Proxy(d, { get: (t, k) => (k === 'source' ? async () => { throw new Error('Ein-/Ausgabefehler'); } : (Reflect.get(t, k) as () => unknown)?.bind?.(t)) });
    };
    await expect(runBackup(bad, second, entries, { boxName: 'Box', catalogId: 'karte-1', pause: 1 })).rejects.toThrow('02/001.mp3');
    expect(await readBackupManifest(first.dir)).toEqual(good);
    expect((await findBackups(parent)).find((b) => b.name === NAME)!.manifest.complete).toBe(true);
    // The next try goes on in the second folder.
    expect(await place(parent, card)).toMatchObject({ name: `${NAME} (2)`, resumed: true });
  });

  it('keeps what was deleted from the card since in the first backup', async () => {
    const card = memDir(tree(CARD), 'SD');
    const parent = memDir({}, 'Dokumente');
    const first = await place(parent, card);
    await run(card, first);
    await card.remove('02', { recursive: true });
    const m = await run(card, await place(parent, card));
    expect(m.files.some((f) => f.path.startsWith('02/'))).toBe(false);
    expect((await readBackupManifest(first.dir))!.files.filter((f) => f.path.startsWith('02/'))).toHaveLength(2);
  });

  it('makes no empty folder when the drive is too small', async () => {
    const parent = memDir({}, 'D');
    await expect(prepareBackupPlace({ ...p, folderInfo: async (d) => ({ mountPath: `/drive/${d.name}`, freeBytes: 1 }) }, parent, memDir(tree(CARD), 'SD'), { boxName: 'Box', catalogId: 'k', bytes: 100, now: DAY })).rejects.toThrow();
    expect(await parent.list()).toEqual([]);
  });
});

describe('backups an earlier version left marked as unfinished', () => {
  async function old(change: (m: BackupManifest) => void) {
    const card = memDir(tree(CARD), 'SD');
    const parent = memDir({}, 'Dokumente');
    const first = await place(parent, card);
    await run(card, first);
    const m = (await readBackupManifest(first.dir))!;
    m.complete = false;
    change(m);
    await first.dir.write(BACKUP_MANIFEST, enc(serializeBackupManifest(m)));
    return { card, parent, dir: first.dir, m };
  }

  it('takes one whose files are all noted, and never writes over it', async () => {
    const { card, parent, dir, m } = await old(() => undefined);
    const r = await checkUnfinished(dir, m);
    expect(r.missing).toBeUndefined();
    expect(planRestore(r, await scanSd(memDir({})))).toMatchObject({ ok: true, files: m.planned.files });
    expect(await place(parent, card)).toMatchObject({ name: `${NAME} (2)`, resumed: false });
  });

  it('takes one whose second run was killed early: the files are there, only not noted', async () => {
    const { card, parent, dir, m } = await old((x) => void x.files.splice(1));
    const r = await checkUnfinished(dir, m);
    expect(r.missing).toBeUndefined();
    expect(r.files).toHaveLength(m.planned.files);
    const target = memDir({}, 'NEU');
    await copyEntries(dir, target, restoreOrder(r.files), { expected: r.files });
    const text = async (d: Dir, path: string) => new TextDecoder().decode(path.includes('/') ? await (await d.dir(path.slice(0, 2))).read(path.slice(3)) : await d.read(path));
    for (const f of r.files) expect(await text(target, f.path)).toBe(await text(card, f.path));
    expect(await place(parent, card)).toMatchObject({ resumed: false });
  });

  it('says how many files are missing in one that really stopped', async () => {
    const { dir, m } = await old((x) => void x.files.splice(3));
    await dir.remove('02', { recursive: true });
    await dir.remove(CATALOG_FILE);
    const r = await checkUnfinished(dir, m);
    expect(r).toMatchObject({ complete: true, missing: 3 });
    expect(planRestore(r, await scanSd(memDir({})))).toMatchObject({ ok: true, files: 3 });
  });
});

describe('the card changes while it is backed up (D7)', () => {
  /** Runs `change` once, as soon as `after` is in the backup. */
  async function during(after: string, change: (card: Dir) => Promise<void>, folders: Record<string, string[]> = CARD, busy?: () => boolean) {
    const card = memDir(tree(folders), 'SD');
    let done = false;
    const inner = memDir({}, 'Sicherung');
    const dir = new WrapDir(inner);
    const { entries } = await readCardForBackup(card);
    const m = await runBackup(card, { parent: inner, dir, name: '', resumed: false }, entries, {
      boxName: 'Box', catalogId: 'karte-1', pause: 1, busy,
      onProgress: () => {
        if (done || !dir.log.includes(after)) return;
        done = true;
        void change(card);
      },
    });
    expect(done).toBe(true);
    expect(m.complete).toBe(true);
    expect((await readBackupManifest(inner))!.files).toEqual(m.files);
    // The backup is what the card is now, file for file.
    const now = await readCardForBackup(card);
    expect(m.files.map((f) => `${f.path}:${f.size}`)).toEqual(now.entries.map((e) => `${e.dir ? `${e.dir}/` : ''}${e.name}:${e.size}`));
    expect(await wrong(inner)).toEqual([]);
    return m;
  }

  it('brings a folder sorted anew after it was copied, all files of one size', async () => {
    await during('01/003.mp3', async (card) => {
      const d = await card.dir('01');
      for (const [a, b] of [['001.mp3', 'x1'], ['002.mp3', 'x2'], ['003.mp3', '001.mp3'], ['x1', '002.mp3'], ['x2', '003.mp3']]) await d.rename(a, b);
      await saveCatalog(card, catalogOf({ ...CARD, '01': ['CCC', 'AAA', 'BBB'] }));
    });
  });

  it('brings a title added meanwhile', async () => {
    await during('01/003.mp3', async (card) => {
      await (await card.dir('01')).write('004.mp3', enc('NEUER'));
      await saveCatalog(card, catalogOf({ ...CARD, '01': [...CARD['01'], 'NEUER'] }));
    });
  });

  it('goes on when a file it was about to copy is gone', async () => {
    const m = await during('01/001.mp3', async (card) => {
      await card.remove('02', { recursive: true });
      await saveCatalog(card, catalogOf({ '01': CARD['01'] }));
    });
    expect(m.files.some((f) => f.path.startsWith('02/'))).toBe(false);
  });

  it('waits until a change under way is through', async () => {
    let busy = false;
    await during('02/002.mp3', async (card) => {
      busy = true;
      await (await card.dir('02')).write('003.mp3', enc('FFF'));
      await new Promise((r) => setTimeout(r, 40));
      await saveCatalog(card, catalogOf({ ...CARD, '02': ['DDD', 'EEE', 'FFF'] }));
      busy = false;
    }, CARD, () => busy);
  });

  it('does not say it is finished when the card is gone, swapped or half changed at the end', async () => {
    for (const [change, text] of [
      [async (c: Dir) => { for (const e of await c.list()) await c.remove(e.name, { recursive: true }); }, /SD-Karte/],
      [async (c: Dir) => { c.list = async () => { throw new Error('os error 5'); }; }, /lässt sich nicht mehr lesen/],
      [async (c: Dir) => { await c.write(CATALOG_FILE, enc(serializeCatalog({ ...catalogOf(CARD), id: 'karte-2' }))); }, /andere SD-Karte/],
      [async (c: Dir) => { await c.dir('_tonuino-studio-temp-01', { create: true }); }, /unterbrochen/],
    ] as const) {
      const card = memDir(tree(CARD), 'SD');
      const inner = memDir({}, 'Sicherung');
      const dir = new WrapDir(inner);
      const { entries } = await readCardForBackup(card);
      let done = false;
      await expect(runBackup(card, { parent: inner, dir, name: '', resumed: false }, entries, {
        boxName: 'Box', catalogId: 'karte-1', pause: 1,
        onProgress: () => { if (!done && dir.log.includes('02/002.mp3')) { done = true; void change(card); } },
      })).rejects.toThrow(text);
      expect((await readBackupManifest(inner))!.complete).toBe(false);
    }
  });

  it('copies a file anew after a stop when the card changed in between', async () => {
    const card = memDir(tree(CARD), 'SD');
    const inner = memDir({}, 'Sicherung');
    const dir = new WrapDir(inner);
    const to = { parent: inner, dir, name: '', resumed: false };
    const ctl = new AbortController();
    await expect(run(card, to, { signal: ctl.signal, onProgress: () => { if (dir.log.includes('01/003.mp3')) ctl.abort(); } })).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((r) => setTimeout(r, 5));
    await (await card.dir('01')).write('001.mp3', enc('XXX'));
    await saveCatalog(card, catalogOf({ ...CARD, '01': ['XXX', 'BBB', 'CCC'] }));
    await run(card, { ...to, resumed: true });
    expect(await wrong(inner)).toEqual([]);
  });
});
